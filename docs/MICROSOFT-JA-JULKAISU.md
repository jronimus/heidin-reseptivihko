# Microsoft-kirjautuminen ja PWA-julkaisu

## Microsoft Entra -sovellusrekisteröinti

1. Luo Microsoft Entra -hallintakeskuksessa uusi sovellusrekisteröinti ja valitse tuetuksi tilityypiksi henkilökohtaiset Microsoft-tilit.
2. Rekisteröi **Single-page application (SPA)** -alustalle kehitysosoite `http://localhost:1420/` ja lopullinen GitHub Pages -osoite.
3. Lisää **Mobile and desktop applications** -alustalle työpöytäsovelluksen palautusosoite `http://localhost`. Windows-sovellus kuuntelee kirjautumisen ajan satunnaista paikallista porttia; Microsoft jättää localhost-osoitteen portin huomiotta osoitetta täsmätessään.
4. Lisää Microsoft Graphin delegoidut oikeudet `User.Read` ja `Files.ReadWrite`. Älä luo client secretiä: selain- ja työpöytäsovellus ovat julkisia asiakkaita ja käyttävät Authorization Code + PKCE -virtaa.
5. Kopioi Application (client) ID tiedostosta `.env.example` tehtyyn paikalliseen `.env.local`-tiedostoon. Älä lisää `.env.local`-tiedostoa versionhallintaan.
6. GitHubissa lisää repository variable `MICROSOFT_CLIENT_ID` ja `MICROSOFT_REDIRECT_URI`. Ota Pages-lähteeksi GitHub Actions.

Selainversio pyytää tokenin ensin hiljaisesti MSAL-välimuistista. Windows-sovellus avaa kirjautumisen oletusselaimeen ja vastaanottaa vastauksen vain oman koneen loopback-osoitteessa. Uloskirjautuminen tyhjentää paikallisen istunnon. Reseptit eivät kulje GitHubin kautta: repossa ovat vain sovelluksen staattiset tiedostot.

## Julkaisu

Työnkulku `.github/workflows/pages.yml` testaa ja rakentaa PWA:n sekä julkaisee `dist`-hakemiston GitHub Pagesiin. Tämä työkansio ei ollut toteutushetkellä Git-repositorio, joten ensimmäinen repository, etärepositorio ja Pages-asetus on luotava omalla GitHub-tilillä ennen kuin automaattijulkaisu voi käynnistyä.
