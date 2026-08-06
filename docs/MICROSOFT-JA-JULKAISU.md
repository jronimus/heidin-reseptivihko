# Microsoft-kirjautuminen ja PWA-julkaisu

## Microsoft Entra -sovellusrekisteröinti

1. Luo Microsoft Entra -hallintakeskuksessa uusi sovellusrekisteröinti ja valitse tuetuksi tilityypiksi henkilökohtaiset Microsoft-tilit. Rekisteröi **Single-page application (SPA)** -alustalle kehitysosoite `http://localhost:1420/` ja lopullinen GitHub Pages -osoite.
2. Lisää Microsoft Graphin delegoitu oikeus `Files.ReadWrite`. Älä luo client secretiä: selain- ja työpöytäsovellus ovat julkisia asiakkaita ja MSAL käyttää Authorization Code + PKCE -virtaa.
3. Kopioi Application (client) ID tiedostosta `.env.example` tehtyyn paikalliseen `.env.local`-tiedostoon. Älä lisää `.env.local`-tiedostoa versionhallintaan.
4. GitHubissa lisää repository variable `MICROSOFT_CLIENT_ID` ja `MICROSOFT_REDIRECT_URI`. Ota Pages-lähteeksi GitHub Actions.

Sovellus pyytää tokenin ensin hiljaisesti välimuistista ja avaa kirjautumisikkunan vain tarvittaessa. Uloskirjautuminen tyhjentää MSAL-istunnon. Reseptit eivät kulje GitHubin kautta: repossa ovat vain sovelluksen staattiset tiedostot.

## Julkaisu

Työnkulku `.github/workflows/pages.yml` testaa ja rakentaa PWA:n sekä julkaisee `dist`-hakemiston GitHub Pagesiin. Tämä työkansio ei ollut toteutushetkellä Git-repositorio, joten ensimmäinen repository, etärepositorio ja Pages-asetus on luotava omalla GitHub-tilillä ennen kuin automaattijulkaisu voi käynnistyä.
