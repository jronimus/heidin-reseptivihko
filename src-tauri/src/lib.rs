use chrono::Utc;
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

const DATABASE_FILE: &str = "reseptivihko.json";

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
    fs::write(destination, bytes)
        .map_err(|error| format!("Tiedostoa ei voitu tallentaa: {error}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            load_database,
            save_database,
            read_binary_file,
            export_backup,
            restore_backup,
            export_json,
            save_binary_file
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
}
