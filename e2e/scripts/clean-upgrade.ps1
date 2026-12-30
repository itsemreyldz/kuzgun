# On a clean Windows of GitHub only: installs the published stable version, installs this build over it, opens both, removes it.
#   pwsh e2e/scripts/clean-upgrade.ps1 <new installer: .exe or .msi>
# The published file is the one website/release.json names; its SHA-256 must match before it is opened.
param([Parameter(Mandatory)][string]$New)
$ErrorActionPreference = 'Stop'
# It installs and removes the real KUZGUN: never on a computer that somebody uses.
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'This runs on a GitHub machine only.' }
$root = Resolve-Path "$PSScriptRoot/../.."
$msi = $New.EndsWith('.msi')
$data = Join-Path $env:APPDATA 'com.kuzgun.browser'
$keys = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'

function Get-Installed { @(Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -eq 'KUZGUN' }) }
function Confirm-That([bool]$Condition, [string]$What) { if (-not $Condition) { throw "failed: $What" }; Write-Host "ok  $What" }
function Invoke-Setup([string]$File, [string[]]$Arguments) {
  $p = Start-Process $File $Arguments -PassThru -Wait
  if ($p.ExitCode -notin 0, 3010) { throw "$File ended with $($p.ExitCode)" }
}
function Install-Package([string]$File) {
  if ($msi) { Invoke-Setup 'msiexec.exe' @('/i', "`"$File`"", '/qn', '/norestart') } else { Invoke-Setup $File @('/S', '/AllUsers') }
}
function Find-Program {
  $found = @("$env:ProgramFiles\KUZGUN", "${env:ProgramFiles(x86)}\KUZGUN", "$env:LOCALAPPDATA\KUZGUN") | ForEach-Object { Get-ChildItem $_ -Filter 'kuzgun*.exe' -ErrorAction SilentlyContinue }
  if (@($found).Count -ne 1) { throw "expected one program, found $(@($found).Count)" }
  $found.FullName
}
function Open-Program([string]$Exe) {
  $p = Start-Process $Exe -PassThru
  for ($i = 0; $i -lt 120 -and -not $p.HasExited; $i++) { Start-Sleep -Milliseconds 500; $p.Refresh(); if ($p.MainWindowHandle -ne 0) { break } }
  Confirm-That (-not $p.HasExited -and $p.MainWindowHandle -ne 0) 'its window opens'
  Start-Sleep 5
  Confirm-That (-not $p.HasExited) 'it is still open after five seconds'
  Stop-Process -Id $p.Id
  $p.WaitForExit()
  Start-Sleep 3
}

Confirm-That ((Get-Installed).Count -eq 0 -and -not (Test-Path $data)) 'there is no KUZGUN on this computer'
$pin = Get-Content "$root/website/release.json" -Raw | ConvertFrom-Json
$file = $pin.files | Where-Object kind -eq $(if ($msi) { 'msi' } else { 'setup' })
$old = Join-Path $env:RUNNER_TEMP $file.name
Invoke-WebRequest "https://github.com/itsemreyldz/kuzgun/releases/download/v$($pin.version)/$($file.name)" -OutFile $old
Confirm-That ((Get-FileHash $old).Hash -eq $file.sha256) "the published $($pin.version) has the digest the site names"

Install-Package $old
Confirm-That ((Get-Installed).DisplayVersion -like "$($pin.version)*") "$($pin.version) is installed"
Open-Program (Find-Program)
# What the user has: every file there now must be the same after the upgrade and after the removal.
New-Item -ItemType Directory -Force "$data/vault" | Out-Null
Set-Content "$data/vault/upgrade-check.bin" ([guid]::NewGuid().ToString()) -Encoding ascii
$kept = Get-ChildItem $data -Recurse -File | Get-FileHash
Confirm-That (@($kept).Count -gt 0) "$(@($kept).Count) files of the user are remembered"

$version = (Get-Content "$root/desktop-client/src-tauri/tauri.conf.json" -Raw | ConvertFrom-Json).version
Install-Package (Resolve-Path $New).Path
$entries = Get-Installed
Confirm-That ($entries.Count -eq 1) 'Windows lists one KUZGUN after the upgrade'
Confirm-That ($entries[0].DisplayVersion -like "$($version.Split('-')[0])*") "$version took its place"
$lost = @($kept | Where-Object { -not (Test-Path $_.Path) -or (Get-FileHash $_.Path).Hash -ne $_.Hash })
Confirm-That ($lost.Count -eq 0) 'the upgrade changed none of the files of the user'
# The picture on the desktop is the new program's, before anybody has opened it.
Start-Sleep 3
$links = @('Desktop', 'CommonDesktopDirectory', 'Programs', 'CommonPrograms' | ForEach-Object { Get-ChildItem ([Environment]::GetFolderPath($_)) -Filter 'KUZGUN.lnk' -Recurse -ErrorAction SilentlyContinue })
Confirm-That ($links.Count -eq 2) 'there is one shortcut on the desktop and one in the start menu'
foreach ($link in $links) { powershell -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot/shell-picture.ps1" $link.FullName (Find-Program); if ($LASTEXITCODE) { throw "failed: the picture of $($link.FullName)" } }
Open-Program (Find-Program)

if ($msi) { Invoke-Setup 'msiexec.exe' @('/x', $entries[0].PSChildName, '/qn', '/norestart') }
else { Invoke-Setup ($entries[0].UninstallString.Trim('"')) @('/S'); for ($i = 0; $i -lt 60 -and (Get-Installed).Count; $i++) { Start-Sleep 1 } }
Confirm-That ((Get-Installed).Count -eq 0) 'it is removed from the list of Windows'
Confirm-That (Test-Path "$data/vault/upgrade-check.bin") 'removing it silently leaves the vault folder'
