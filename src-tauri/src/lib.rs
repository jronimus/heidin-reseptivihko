use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::Utc;
use rand::{distr::Alphanumeric, Rng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;
use url::Url;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

const DATABASE_FILE: &str = "reseptivihko.json";
const MICROSOFT_SESSION_FILE: &str = "microsoft-session.json";
const MICROSOFT_SCOPES: &str = "openid profile offline_access User.Read Files.ReadWrite";
const MICROSOFT_AUTHORITY: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct MicrosoftAccount {
    name: String,
    username: String,
    home_account_id: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct MicrosoftAuthState {
    configured: bool,
    account: Option<MicrosoftAccount>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct MicrosoftSession {
    account: MicrosoftAccount,
    access_token: String,
    refresh_token: String,
    expires_at: i64,
}

#[derive(Debug, Deserialize)]
struct MicrosoftTokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: i64,
}

#[derive(Debug, Deserialize)]
struct MicrosoftErrorResponse {
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MicrosoftGraphResponse {
    status: u16,
    content_type: String,
    body_base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphProfile {
    id: String,
    display_name: Option<String>,
    user_principal_name: Option<String>,
    mail: Option<String>,
}

fn app_directory(app: &AppHandle) -> Result<PathBuf, String> {
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("Sovelluksen datahakemistoa ei löytynyt: {error}"))?;
    fs::create_dir_all(&path).map_err(|error| format!("Datahakemistoa ei voitu luoda: {error}"))?;
    Ok(path)
}

fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_directory(app)?.join(DATABASE_FILE))
}

fn microsoft_session_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_directory(app)?.join(MICROSOFT_SESSION_FILE))
}

fn validate_client_id(client_id: &str) -> Result<(), String> {
    let valid = client_id.len() == 36
        && client_id
            .chars()
            .all(|value| value.is_ascii_hexdigit() || value == '-');
    if valid {
        Ok(())
    } else {
        Err("Microsoft-kirjautumisen Client ID ei ole kelvollinen.".to_string())
    }
}

fn load_microsoft_session(app: &AppHandle) -> Result<Option<MicrosoftSession>, String> {
    let path = microsoft_session_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    let text = fs::read_to_string(path)
        .map_err(|error| format!("Microsoft-istuntoa ei voitu lukea: {error}"))?;
    serde_json::from_str(&text)
        .map(Some)
        .map_err(|_| "Tallennettu Microsoft-istunto on vioittunut. Kirjaudu uudelleen.".to_string())
}

fn save_microsoft_session(app: &AppHandle, session: &MicrosoftSession) -> Result<(), String> {
    let path = microsoft_session_path(app)?;
    let temporary = path.with_extension("json.tmp");
    let bytes = serde_json::to_vec(session)
        .map_err(|error| format!("Microsoft-istuntoa ei voitu tallentaa: {error}"))?;
    fs::write(&temporary, bytes)
        .map_err(|error| format!("Microsoft-istuntoa ei voitu tallentaa: {error}"))?;
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|error| format!("Vanhaa Microsoft-istuntoa ei voitu korvata: {error}"))?;
    }
    fs::rename(temporary, path)
        .map_err(|error| format!("Microsoft-istunnon tallennusta ei voitu viimeistellä: {error}"))
}

fn remove_microsoft_session(app: &AppHandle) -> Result<(), String> {
    let path = microsoft_session_path(app)?;
    if path.exists() {
        fs::remove_file(path)
            .map_err(|error| format!("Microsoft-istuntoa ei voitu poistaa: {error}"))?;
    }
    Ok(())
}

fn random_url_safe(length: usize) -> String {
    rand::rng()
        .sample_iter(&Alphanumeric)
        .take(length)
        .map(char::from)
        .collect()
}

fn build_authorization_url(
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    code_challenge: &str,
) -> Result<Url, String> {
    let mut url = Url::parse(&format!("{MICROSOFT_AUTHORITY}/authorize"))
        .map_err(|error| format!("Microsoft-kirjautumisosoitetta ei voitu muodostaa: {error}"))?;
    url.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("response_type", "code")
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_mode", "query")
        .append_pair("scope", MICROSOFT_SCOPES)
        .append_pair("state", state)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("prompt", "select_account");
    Ok(url)
}

fn callback_result(request_target: &str, expected_state: &str) -> Result<String, String> {
    let url = Url::parse(&format!("http://localhost{request_target}"))
        .map_err(|_| "Microsoftin palautusosoitetta ei voitu lukea.".to_string())?;
    let values = url
        .query_pairs()
        .collect::<std::collections::HashMap<_, _>>();
    if values.get("state").map(|value| value.as_ref()) != Some(expected_state) {
        return Err(
            "Microsoft-kirjautumisen turvatarkistus epäonnistui. Kokeile uudelleen.".to_string(),
        );
    }
    if let Some(error) = values
        .get("error_description")
        .or_else(|| values.get("error"))
    {
        return Err(format!("Microsoft-kirjautuminen epäonnistui: {error}"));
    }
    values
        .get("code")
        .map(|value| value.to_string())
        .ok_or_else(|| "Microsoft ei palauttanut kirjautumiskoodia.".to_string())
}

fn respond_to_browser(stream: &mut TcpStream, success: bool) {
    let (title, message) = if success {
        (
            "Kirjautuminen onnistui",
            "Voit sulkea tämän välilehden ja palata Heidin Reseptivihkoon.",
        )
    } else {
        (
            "Kirjautuminen epäonnistui",
            "Voit sulkea tämän välilehden ja kokeilla sovelluksessa uudelleen.",
        )
    };
    let body = format!(
        "<!doctype html><html lang=\"fi\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>{title}</title><style>body{{font-family:system-ui;background:#f6efe8;color:#332a27;display:grid;place-items:center;min-height:100vh;margin:0}}main{{max-width:520px;background:#fffaf6;border:1px solid #e6d9d0;border-radius:22px;padding:38px;text-align:center;box-shadow:0 20px 60px #4a332622}}h1{{font-size:28px}}p{{line-height:1.6;color:#75665f}}</style><main><h1>{title}</h1><p>{message}</p></main></html>"
    );
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(), body
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn wait_for_callback(listener: TcpListener, expected_state: String) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|error| {
        format!("Kirjautumisen paikallista vastaanottoa ei voitu käynnistää: {error}")
    })?;
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(300) {
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buffer = [0_u8; 8192];
                let read = stream
                    .read(&mut buffer)
                    .map_err(|error| format!("Microsoftin vastausta ei voitu lukea: {error}"))?;
                let request = String::from_utf8_lossy(&buffer[..read]);
                let target = request
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .ok_or_else(|| "Microsoftin vastaus oli virheellinen.".to_string())?;
                let result = callback_result(target, &expected_state);
                respond_to_browser(&mut stream, result.is_ok());
                return result;
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(150));
            }
            Err(error) => {
                return Err(format!(
                    "Microsoftin vastausta ei voitu vastaanottaa: {error}"
                ));
            }
        }
    }
    Err("Microsoft-kirjautuminen aikakatkaistiin. Kokeile uudelleen.".to_string())
}

async fn token_error(response: reqwest::Response) -> String {
    let status = response.status();
    match response.json::<MicrosoftErrorResponse>().await {
        Ok(body) => body
            .error_description
            .or(body.error)
            .unwrap_or_else(|| format!("Microsoft palautti virheen {status}.")),
        Err(_) => format!("Microsoft palautti virheen {status}."),
    }
}

async fn request_profile(
    client: &reqwest::Client,
    access_token: &str,
) -> Result<MicrosoftAccount, String> {
    let response = client
        .get("https://graph.microsoft.com/v1.0/me?$select=id,displayName,userPrincipalName,mail")
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|error| format!("Microsoft-profiilia ei voitu hakea: {error}"))?;
    if !response.status().is_success() {
        return Err(token_error(response).await);
    }
    let profile = response
        .json::<GraphProfile>()
        .await
        .map_err(|error| format!("Microsoft-profiilia ei voitu lukea: {error}"))?;
    let username = profile
        .mail
        .or(profile.user_principal_name)
        .unwrap_or_else(|| profile.id.clone());
    Ok(MicrosoftAccount {
        name: profile.display_name.unwrap_or_else(|| username.clone()),
        username,
        home_account_id: profile.id,
    })
}

async fn refresh_microsoft_session(
    app: &AppHandle,
    client_id: &str,
    mut session: MicrosoftSession,
) -> Result<MicrosoftSession, String> {
    let client = reqwest::Client::new();
    let response = client
        .post(format!("{MICROSOFT_AUTHORITY}/token"))
        .form(&[
            ("client_id", client_id),
            ("grant_type", "refresh_token"),
            ("refresh_token", session.refresh_token.as_str()),
            ("scope", MICROSOFT_SCOPES),
        ])
        .send()
        .await
        .map_err(|error| format!("Microsoft-istuntoa ei voitu päivittää: {error}"))?;
    if !response.status().is_success() {
        let message = token_error(response).await;
        let _ = remove_microsoft_session(app);
        return Err(format!(
            "Microsoft-istunto on vanhentunut. Kirjaudu uudelleen. {message}"
        ));
    }
    let token = response
        .json::<MicrosoftTokenResponse>()
        .await
        .map_err(|error| format!("Microsoftin vastausta ei voitu lukea: {error}"))?;
    session.access_token = token.access_token;
    if let Some(refresh_token) = token.refresh_token {
        session.refresh_token = refresh_token;
    }
    session.expires_at = Utc::now().timestamp() + token.expires_in;
    save_microsoft_session(app, &session)?;
    Ok(session)
}

#[tauri::command]
async fn microsoft_auth_state(
    app: AppHandle,
    client_id: String,
) -> Result<MicrosoftAuthState, String> {
    validate_client_id(&client_id)?;
    let Some(mut session) = load_microsoft_session(&app)? else {
        return Ok(MicrosoftAuthState {
            configured: true,
            account: None,
        });
    };
    if session.expires_at <= Utc::now().timestamp() + 60 {
        session = refresh_microsoft_session(&app, &client_id, session).await?;
    }
    Ok(MicrosoftAuthState {
        configured: true,
        account: Some(session.account),
    })
}

#[tauri::command]
async fn microsoft_sign_in(
    app: AppHandle,
    client_id: String,
) -> Result<MicrosoftAuthState, String> {
    validate_client_id(&client_id)?;
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|error| {
        format!("Kirjautumisen paikallista vastaanottoa ei voitu avata: {error}")
    })?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("Kirjautumisen paikallisosoitetta ei saatu: {error}"))?
        .port();
    let redirect_uri = format!("http://localhost:{port}");
    let verifier = random_url_safe(64);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let state = random_url_safe(48);
    let authorize_url = build_authorization_url(&client_id, &redirect_uri, &state, &challenge)?;

    app.opener()
        .open_url(authorize_url.as_str(), None::<&str>)
        .map_err(|error| format!("Microsoft-kirjautumissivua ei voitu avata: {error}"))?;

    let code = tauri::async_runtime::spawn_blocking(move || wait_for_callback(listener, state))
        .await
        .map_err(|error| format!("Microsoft-kirjautumisen odotus epäonnistui: {error}"))??;
    let client = reqwest::Client::new();
    let response = client
        .post(format!("{MICROSOFT_AUTHORITY}/token"))
        .form(&[
            ("client_id", client_id.as_str()),
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("code_verifier", verifier.as_str()),
            ("scope", MICROSOFT_SCOPES),
        ])
        .send()
        .await
        .map_err(|error| format!("Microsoft-kirjautumista ei voitu viimeistellä: {error}"))?;
    if !response.status().is_success() {
        return Err(token_error(response).await);
    }
    let token = response
        .json::<MicrosoftTokenResponse>()
        .await
        .map_err(|error| format!("Microsoftin vastausta ei voitu lukea: {error}"))?;
    let refresh_token = token.refresh_token.ok_or_else(|| {
        "Microsoft ei palauttanut pitkäkestoiseen kirjautumiseen tarvittavaa tunnistetta."
            .to_string()
    })?;
    let account = request_profile(&client, &token.access_token).await?;
    let session = MicrosoftSession {
        account: account.clone(),
        access_token: token.access_token,
        refresh_token,
        expires_at: Utc::now().timestamp() + token.expires_in,
    };
    save_microsoft_session(&app, &session)?;
    Ok(MicrosoftAuthState {
        configured: true,
        account: Some(account),
    })
}

#[tauri::command]
async fn microsoft_access_token(app: AppHandle, client_id: String) -> Result<String, String> {
    validate_client_id(&client_id)?;
    let mut session = load_microsoft_session(&app)?
        .ok_or_else(|| "Kirjaudu ensin Microsoft-tilillä.".to_string())?;
    if session.expires_at <= Utc::now().timestamp() + 60 {
        session = refresh_microsoft_session(&app, &client_id, session).await?;
    }
    Ok(session.access_token)
}

fn microsoft_graph_url(path_or_url: &str) -> Result<Url, String> {
    let url = if path_or_url.starts_with("https://") {
        Url::parse(path_or_url)
            .map_err(|error| format!("OneDrive-osoite ei ollut kelvollinen: {error}"))?
    } else if path_or_url.starts_with('/') {
        Url::parse(&format!("https://graph.microsoft.com/v1.0{path_or_url}"))
            .map_err(|error| format!("OneDrive-osoitetta ei voitu muodostaa: {error}"))?
    } else {
        return Err("OneDrive-osoite ei ollut kelvollinen.".to_string());
    };
    if url.scheme() != "https"
        || url.host_str() != Some("graph.microsoft.com")
        || !url.path().starts_with("/v1.0/")
    {
        return Err("Sovellus esti tuntemattoman OneDrive-osoitteen.".to_string());
    }
    Ok(url)
}

#[tauri::command]
async fn microsoft_graph_request(
    app: AppHandle,
    client_id: String,
    path_or_url: String,
    method: String,
    headers: HashMap<String, String>,
    body_base64: Option<String>,
) -> Result<MicrosoftGraphResponse, String> {
    let url = microsoft_graph_url(&path_or_url)?;
    let method = reqwest::Method::from_bytes(method.as_bytes())
        .map_err(|_| "OneDrive-pyynnön tyyppi ei ollut kelvollinen.".to_string())?;
    if !matches!(
        method,
        reqwest::Method::GET
            | reqwest::Method::POST
            | reqwest::Method::PUT
            | reqwest::Method::DELETE
    ) {
        return Err("OneDrive-pyynnön tyyppi ei ollut sallittu.".to_string());
    }
    let token = microsoft_access_token(app, client_id).await?;
    let client = reqwest::Client::new();
    let mut request = client.request(method, url).bearer_auth(token);
    for (name, value) in headers {
        if name.eq_ignore_ascii_case("content-type") || name.eq_ignore_ascii_case("if-match") {
            request = request.header(name, value);
        }
    }
    if let Some(encoded) = body_base64 {
        let body = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .map_err(|_| "OneDriveen lähetettävää sisältöä ei voitu lukea.".to_string())?;
        request = request.body(body);
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("OneDrive-yhteyttä ei voitu muodostaa: {error}"))?;
    let status = response.status().as_u16();
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_string();
    let body = response
        .bytes()
        .await
        .map_err(|error| format!("OneDriven vastausta ei voitu lukea: {error}"))?;
    Ok(MicrosoftGraphResponse {
        status,
        content_type,
        body_base64: base64::engine::general_purpose::STANDARD.encode(body),
    })
}

#[tauri::command]
fn microsoft_sign_out(app: AppHandle) -> Result<MicrosoftAuthState, String> {
    remove_microsoft_session(&app)?;
    Ok(MicrosoftAuthState {
        configured: true,
        account: None,
    })
}

fn validate_database(database: &Value) -> Result<(), String> {
    let object = database
        .as_object()
        .ok_or_else(|| "Tiedosto ei sisällä kelvollista reseptivihkoa.".to_string())?;
    if !object.contains_key("schemaVersion") || !object.get("recipes").is_some_and(Value::is_array)
    {
        return Err("Varmuuskopion tietorakenne ei ole kelvollinen.".to_string());
    }
    Ok(())
}

fn write_database(path: &Path, database: &Value) -> Result<(), String> {
    validate_database(database)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Tallennuskansiota ei voitu luoda: {error}"))?;
    }
    let temporary = path.with_extension("json.tmp");
    let previous = path.with_extension("json.edellinen");
    let bytes = serde_json::to_vec_pretty(database)
        .map_err(|error| format!("Tietoja ei voitu muuntaa tallennettavaan muotoon: {error}"))?;
    {
        let mut file = File::create(&temporary)
            .map_err(|error| format!("Väliaikaista tallennustiedostoa ei voitu luoda: {error}"))?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|error| format!("Tietoja ei voitu kirjoittaa levylle: {error}"))?;
    }
    if path.exists() {
        let _ = fs::copy(path, &previous);
        fs::remove_file(path)
            .map_err(|error| format!("Vanhaa tietokantaa ei voitu korvata: {error}"))?;
    }
    fs::rename(&temporary, path)
        .map_err(|error| format!("Tallennusta ei voitu viimeistellä: {error}"))?;
    Ok(())
}

#[tauri::command]
fn load_database(app: AppHandle) -> Result<Option<Value>, String> {
    let path = database_path(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    let text = fs::read_to_string(path)
        .map_err(|error| format!("Reseptivihkon tietoja ei voitu lukea: {error}"))?;
    let database: Value = serde_json::from_str(&text)
        .map_err(|error| format!("Reseptivihkon tiedosto on vioittunut: {error}"))?;
    validate_database(&database)?;
    Ok(Some(database))
}

#[tauri::command]
fn save_database(app: AppHandle, database: Value) -> Result<(), String> {
    write_database(&database_path(&app)?, &database)
}

#[tauri::command]
fn read_binary_file(path: String) -> Result<Vec<u8>, String> {
    let source = PathBuf::from(path);
    if source
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_lowercase)
        .as_deref()
        != Some("docx")
    {
        return Err("Vain .docx-tiedostoja voi tuoda.".to_string());
    }
    fs::read(source).map_err(|error| format!("Word-tiedostoa ei voitu lukea: {error}"))
}

#[tauri::command]
fn export_backup(destination: String, database: Value) -> Result<(), String> {
    validate_database(&database)?;
    let file = File::create(&destination)
        .map_err(|error| format!("Varmuuskopiotiedostoa ei voitu luoda: {error}"))?;
    let mut archive = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let manifest = json!({
        "format": "heidin-reseptivihko-arkisto",
        "version": 1,
        "createdAt": Utc::now().to_rfc3339(),
        "contains": ["reseptit", "kuvat", "kategoriat", "asetukset"]
    });
    archive
        .start_file("manifest.json", options)
        .map_err(|error| format!("Varmuuskopion kuvausta ei voitu luoda: {error}"))?;
    archive
        .write_all(
            serde_json::to_string_pretty(&manifest)
                .unwrap_or_default()
                .as_bytes(),
        )
        .map_err(|error| format!("Varmuuskopion kuvausta ei voitu kirjoittaa: {error}"))?;
    archive
        .start_file("database.json", options)
        .map_err(|error| format!("Varmuuskopion tietokantaosaa ei voitu luoda: {error}"))?;
    archive
        .write_all(
            serde_json::to_string_pretty(&database)
                .unwrap_or_default()
                .as_bytes(),
        )
        .map_err(|error| format!("Tietoja ei voitu kirjoittaa varmuuskopioon: {error}"))?;
    archive
        .finish()
        .map_err(|error| format!("Varmuuskopiota ei voitu viimeistellä: {error}"))?;
    Ok(())
}

fn database_from_backup(source: &Path) -> Result<Value, String> {
    let file =
        File::open(source).map_err(|error| format!("Varmuuskopiota ei voitu avata: {error}"))?;
    let mut archive = ZipArchive::new(file).map_err(|_| {
        "Valittu tiedosto ei ole kelvollinen reseptivihkon varmuuskopio.".to_string()
    })?;
    let mut entry = archive
        .by_name("database.json")
        .map_err(|_| "Varmuuskopiosta puuttuu reseptien tietokanta.".to_string())?;
    if entry.size() > 500 * 1024 * 1024 {
        return Err("Varmuuskopio on liian suuri avattavaksi turvallisesti.".to_string());
    }
    let mut text = String::new();
    entry
        .read_to_string(&mut text)
        .map_err(|error| format!("Varmuuskopion tietoja ei voitu lukea: {error}"))?;
    let database: Value = serde_json::from_str(&text)
        .map_err(|error| format!("Varmuuskopion tiedot ovat vioittuneet: {error}"))?;
    validate_database(&database)?;
    Ok(database)
}

#[tauri::command]
fn restore_backup(app: AppHandle, source: String) -> Result<Value, String> {
    let database = database_from_backup(Path::new(&source))?;
    write_database(&database_path(&app)?, &database)?;
    Ok(database)
}

#[tauri::command]
fn export_json(destination: String, database: Value) -> Result<(), String> {
    validate_database(&database)?;
    let text = serde_json::to_string_pretty(&database)
        .map_err(|error| format!("JSON-tiedostoa ei voitu muodostaa: {error}"))?;
    fs::write(destination, text)
        .map_err(|error| format!("JSON-tiedostoa ei voitu tallentaa: {error}"))
}

#[tauri::command]
fn save_binary_file(destination: String, bytes: Vec<u8>) -> Result<(), String> {
    if bytes.len() > 100 * 1024 * 1024 {
        return Err("Tallennettava tiedosto on liian suuri.".to_string());
    }
    fs::write(destination, bytes).map_err(|error| format!("Tiedostoa ei voitu tallentaa: {error}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            load_database,
            save_database,
            read_binary_file,
            export_backup,
            restore_backup,
            export_json,
            save_binary_file,
            microsoft_auth_state,
            microsoft_sign_in,
            microsoft_access_token,
            microsoft_graph_request,
            microsoft_sign_out
        ])
        .run(tauri::generate_context!())
        .expect("Sovelluksen käynnistys epäonnistui");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hyväksyy_kelvollisen_tietokannan() {
        let database = json!({ "schemaVersion": 1, "recipes": [], "categories": [] });
        assert!(validate_database(&database).is_ok());
    }

    #[test]
    fn hylkää_puutteellisen_tietokannan() {
        assert!(validate_database(&json!({ "recipes": "väärä" })).is_err());
    }

    #[test]
    fn varmuuskopio_säilyttää_kaikki_tiedot() {
        let database = json!({
            "schemaVersion": 1,
            "recipes": [{ "id": "resepti-1", "title": "Korvapuustit", "images": [{ "dataUrl": "data:image/jpeg;base64,AA==" }] }],
            "categories": [{ "id": "leivonnaiset", "name": "Leivonnaiset" }],
            "settings": { "includeImagesInPrint": true },
            "draft": null
        });
        let path = std::env::temp_dir().join(format!(
            "heidin-reseptivihko-test-{}.arkisto",
            std::process::id()
        ));
        export_backup(path.to_string_lossy().into_owned(), database.clone())
            .expect("Varmuuskopion luonnin pitää onnistua");
        let restored = database_from_backup(&path).expect("Varmuuskopion pitää palautua");
        assert_eq!(restored, database);
        let _ = fs::remove_file(path);
    }

    #[test]
    fn kirjautumisosoite_käyttää_pkce_suojausta_ja_paikallista_palautusta() {
        let url = build_authorization_url(
            "c936ea38-521d-4062-bad5-770254ebd1dd",
            "http://localhost:43123",
            "turvatila",
            "haaste",
        )
        .expect("osoite muodostuu");
        let query = url
            .query_pairs()
            .collect::<std::collections::HashMap<_, _>>();
        assert_eq!(
            query.get("redirect_uri").map(|value| value.as_ref()),
            Some("http://localhost:43123")
        );
        assert_eq!(
            query
                .get("code_challenge_method")
                .map(|value| value.as_ref()),
            Some("S256")
        );
        assert_eq!(
            query.get("state").map(|value| value.as_ref()),
            Some("turvatila")
        );
    }

    #[test]
    fn palautus_hylkaa_vaaran_turvatilan() {
        let result = callback_result("/?code=abc&state=vaara", "oikea");
        assert!(result.is_err());
    }

    #[test]
    fn palautus_lukee_kirjautumiskoodin() {
        let result = callback_result("/?code=abc123&state=oikea", "oikea");
        assert_eq!(result.as_deref(), Ok("abc123"));
    }

    #[test]
    fn graph_välitys_hyväksyy_vain_microsoft_graphin() {
        assert!(microsoft_graph_url("/me/drive/root").is_ok());
        assert!(microsoft_graph_url("https://graph.microsoft.com/v1.0/me/drive").is_ok());
        assert!(microsoft_graph_url("https://example.com/v1.0/me/drive").is_err());
        assert!(microsoft_graph_url("http://graph.microsoft.com/v1.0/me/drive").is_err());
    }
}
