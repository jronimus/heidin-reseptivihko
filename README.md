# Heidin Reseptivihko

Heidin Reseptivihko on täysin paikallinen Windows-työpöytäsovellus henkilökohtaisen reseptikokoelman säilyttämiseen. Sovellus on tehty Tauri 2:lla, Reactilla ja TypeScriptillä. Se ei tarvitse internetyhteyttä, käyttäjätiliä tai palvelinta.

## Valmis Windows-versio

Valmiit tiedostot luodaan `release`-kansioon:

- `release/portable/Heidin-Reseptivihko.exe` — siirrettävä versio, joka avataan tuplaklikkaamalla
- `release/asennus/` — tavallinen Windows-asennusohjelma
- `release/portable/KAYTTOOHJE.txt` — erittäin lyhyt käyttöohje

Windows 10/11 sisältää tavallisesti sovelluksen tarvitseman Microsoft Edge WebView2 -komponentin. Jos portable-versio ei käynnisty vanhalla tietokoneella, käytä mukana olevaa asennusohjelmaa.

## Ominaisuudet

- reseptien lisääminen, lukeminen, muokkaaminen ja poistaminen
- automaattisesti tallentuva uuden reseptin luonnos
- palautettava roskakori
- rakenteiset ainekset ja valmistusvaiheet
- annosmäärän mukaan skaalautuvat numeeriset ainesmäärät
- kuvat, pääkuva ja pienennetyt esikatselukuvat
- kategoriat, tunnisteet ja suosikit
- reaaliaikainen haku, suodattimet, lajittelu sekä kortti- ja listanäkymä
- useiden `.docx`-tiedostojen Word-tuonti tarkistusnäkymineen
- tulostus ja PDF-tallennus Windowsin tulostusikkunan kautta
- yksi pakattu `.arkisto`-varmuuskopio sekä ihmisluettava JSON-vienti
- täysin suomenkielinen ja offline-tilassa toimiva käyttöliittymä

## Tietojen säilytys

Tauri-versio tallentaa tietokannan käyttäjän paikalliseen sovellusdatahakemistoon tiedostona `reseptivihko.json`. Kirjoitus tehdään väliaikaisen tiedoston kautta, ja edellinen versio säilytetään tiedostona `reseptivihko.json.edellinen`. Kuvat tallennetaan pakattuina tietokannan sisään, joten varmuuskopio sisältää automaattisesti kaiken.

Sovellus ei lähetä verkkopyyntöjä. Fontit ja Lucide-kuvakkeet paketoidaan sovelluksen mukaan.

## Kehittäminen

Edellytykset: Node.js, npm, Rust ja Tauri 2:n Windows-vaatimukset (Microsoft C++ Build Tools ja WebView2).

```powershell
npm install
npm run desktop:dev
```

Selainkäyttöliittymän tarkistus:

```powershell
npm run check
```

Rust-testit:

```powershell
cargo test --manifest-path src-tauri/Cargo.toml
```

## Windows-paketointi

```powershell
npm run package:windows
```

Komento ajaa testit ja tuotantokäännöksen, rakentaa Tauri-sovelluksen sekä kopioi portable-exen ja NSIS-asennuspaketin `release`-kansioon.

## Projektirakenne

- `src/components` — yhteiset käyttöliittymäkomponentit
- `src/views` — etusivu, lukutila, editori, Word-tuonti, roskakori ja asetukset
- `src/context` — sovelluksen tila ja tallennuksen orkestrointi
- `src/lib` — tallennus, Word-jäsentäminen, kuvat ja reseptien muunnokset
- `src-tauri/src` — paikallinen tiedostotallennus, varmuuskopiot ja tiedostojen lukeminen
- `assets` — muokattava kuvakkeen SVG-lähde
- `scripts` — Windows-paketoinnin apukomento

## Varmuuskopioformaatti

`.arkisto` on ZIP-tiedosto, joka sisältää `manifest.json`-kuvauksen ja `database.json`-tietokannan. Palautuksessa rakenne tarkistetaan ennen nykyisen tietokannan korvaamista. Käyttöliittymä pyytää aina erillisen vahvistuksen.
