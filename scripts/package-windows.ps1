$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
npm run check
npm run desktop:build

$releaseRoot = Join-Path $projectRoot "release"
$portableRoot = Join-Path $releaseRoot "portable"
$installerRoot = Join-Path $releaseRoot "asennus"
New-Item -ItemType Directory -Force -Path $portableRoot, $installerRoot | Out-Null

$exe = Join-Path $projectRoot "src-tauri\target\release\heidin-reseptivihko.exe"
if (-not (Test-Path -LiteralPath $exe)) { throw "Portable exe -tiedostoa ei löytynyt." }
Copy-Item -LiteralPath $exe -Destination (Join-Path $portableRoot "Heidin-Reseptivihko.exe") -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "KAYTTOOHJE.txt") -Destination $portableRoot -Force

$version = (Get-Content -Raw -LiteralPath (Join-Path $projectRoot "package.json") | ConvertFrom-Json).version
$installer = Get-Item -LiteralPath (Join-Path $projectRoot "src-tauri\target\release\bundle\nsis\Heidin Reseptivihko_${version}_x64-setup.exe") -ErrorAction SilentlyContinue
if (-not $installer) { throw "Nykyisen version Windows-asennuspakettia ei löytynyt." }
$installer | Copy-Item -Destination $installerRoot -Force
Write-Host "Valmiit Windows-tiedostot ovat kansiossa: $releaseRoot"
