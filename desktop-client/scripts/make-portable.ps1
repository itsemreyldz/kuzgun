# Builds the portable KUZGUN package: kuzgun-desktop.exe + portable.flag.
# In portable mode every byte (vault, filters, WebView profile) lives in
# .\KuzgunData next to the executable, so nothing is left on the host PC.
#
#   npm run build            # produces target\release\kuzgun-desktop.exe
#   npm run portable         # produces dist\KUZGUN-portable-<version>.zip
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$exe  = Join-Path $root 'target\release\kuzgun-desktop.exe'
if (-not (Test-Path $exe)) { throw "Release binary not found: $exe. Run 'npm run build' first." }

$version = (Get-Content (Join-Path $root 'desktop-client\src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json).version
$stage   = Join-Path $root "desktop-client\dist\KUZGUN-portable-$version"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force $stage | Out-Null

Copy-Item $exe (Join-Path $stage 'KUZGUN.exe')
Set-Content -Path (Join-Path $stage 'portable.flag') -Value 'KUZGUN portable mode' -Encoding ascii
Copy-Item (Join-Path $root 'desktop-client\src-tauri\EULA_TR_EN.txt') $stage
Copy-Item (Join-Path $root 'LICENSE') $stage
Copy-Item (Join-Path $root 'THIRD-PARTY-NOTICES.txt') $stage
# So nobody takes this program for the setup.
Copy-Item (Join-Path $root 'desktop-client\src-tauri\installer\TASINABILIR-PORTABLE.txt') $stage

$zip = "$stage.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path "$stage\*" -DestinationPath $zip
Write-Host "Portable package: $zip"
