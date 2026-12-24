# The published way from one version to the next, walked as a person does: the old program finds the new release by itself, checks its
# signature, and is told to install it. Nothing is driven from inside: published programs do not allow that.
#   On a clean Windows of GitHub:  pwsh e2e/scripts/live-update.ps1 -From 2.0.1 -To 3.0.0
#   Anywhere, with an unpacked portable copy that has never run (it only announces, and nothing is installed):  ... -Portable <KUZGUN.exe>
param([Parameter(Mandatory)][string]$From, [Parameter(Mandatory)][string]$To, [string]$Portable)
$ErrorActionPreference = 'Stop'
# What went wrong stands beside the run, for whoever has no account to read its log.
trap { if ($env:GITHUB_ACTIONS -eq 'true') { Write-Host "::error::line $($_.InvocationInfo.ScriptLineNumber): $($_.Exception.Message)" }; break }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace Kz -Name Dialog -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr window, uint message, System.IntPtr first, System.IntPtr second);'
$Element = [Windows.Automation.AutomationElement]
$Password = 'Kz-' + [guid]::NewGuid().ToString('N').Substring(0, 14) + '!T7'
$data = Join-Path $env:APPDATA 'com.kuzgun.browser'
$keys = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'

function Confirm-That([bool]$Condition, [string]$What) { if (-not $Condition) { throw "failed: $What" }; Write-Host "ok  $What" }
function Get-Installed { @(Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -eq 'KUZGUN' }) }
function Find-All([int]$Id, [string]$Type) {
  $mine = New-Object Windows.Automation.PropertyCondition($Element::ProcessIdProperty, $Id)
  $kind = New-Object Windows.Automation.PropertyCondition($Element::ControlTypeProperty, [Windows.Automation.ControlType]::$Type)
  foreach ($window in $Element::RootElement.FindAll('Children', $mine)) { foreach ($e in $window.FindAll('Descendants', $kind)) { $e } }
}
function Wait-For([int]$Id, [string]$Type, [string]$Name, [int]$Seconds = 30) {
  $end = (Get-Date).AddSeconds($Seconds)
  do {
    try { $found = @(Find-All $Id $Type | Where-Object { $_.Current.IsEnabled -and $_.Current.Name -match $Name }) } catch { $found = @() }
    if ($found.Count) { return $found[0] }
    Start-Sleep -Milliseconds 400
  } while ((Get-Date) -lt $end)
  Write-Host "on the screen: $((@('Button', 'Edit', 'Text') | ForEach-Object { try { Find-All $Id $_ | ForEach-Object { $_.Current.Name } } catch {} } | Select-Object -Unique) -join ' | ')"
  throw "no $Type named $Name"
}
function Invoke-Button([int]$Id, [string]$Name, [int]$Seconds = 30) { (Wait-For $Id 'Button' $Name $Seconds).GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() }
function Set-Box($Box, [string]$Text) { $Box.SetFocus(); $Box.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($Text) }
function Unlock-Vault([int]$Id) {
  Set-Box (Wait-For $Id 'Edit' '.' 60) $Password
  Invoke-Button $Id '^(Kasayı aç|Unlock the vault)$'
}
function Stop-Program($Process) { [void]$Process.CloseMainWindow(); if (-not $Process.WaitForExit(15000)) { Stop-Process -Id $Process.Id }; Start-Sleep 3 }

if ($Portable) {
  $exe = (Resolve-Path $Portable).Path
  Confirm-That ((Test-Path (Join-Path (Split-Path $exe) 'portable.flag')) -and -not (Test-Path (Join-Path (Split-Path $exe) 'KuzgunData\vault\*'))) 'a portable copy without a vault'
} else {
  # It installs the real KUZGUN: never on a computer that somebody uses.
  if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Without -Portable this runs on a GitHub machine only.' }
  Confirm-That ((Get-Installed).Count -eq 0 -and -not (Test-Path $data)) 'there is no KUZGUN on this computer'
  $base = "https://github.com/itsemreyldz/kuzgun/releases/download/v$From"
  $setup = Join-Path $env:RUNNER_TEMP "KUZGUN_${From}_x64-setup.exe"
  Invoke-WebRequest "$base/KUZGUN_${From}_x64-setup.exe" -OutFile $setup
  $sums = [Text.Encoding]::UTF8.GetString((Invoke-WebRequest "$base/SHA256SUMS.txt").Content)
  Confirm-That ($sums -match "$((Get-FileHash $setup).Hash.ToLower())\s+\*?KUZGUN_$([regex]::Escape($From))_x64-setup\.exe") "the published $From has the digest its release names"
  # With its windows, as a person installs it: the language chosen here is remembered, and the update does not ask again.
  $p = Start-Process $setup '/P', '/AllUsers' -PassThru
  for ($i = 0; $i -lt 60 -and -not $p.HasExited; $i++) {
    Start-Sleep 1; $p.Refresh()
    if ($p.MainWindowTitle -match 'Installer Language|Kurulum Dili') { [void][Kz.Dialog]::PostMessage($p.MainWindowHandle, 0x111, [IntPtr]1, [IntPtr]0) }
  }
  [void]$p.WaitForExit(120000)
  Confirm-That ($p.ExitCode -eq 0 -and (Get-Installed).DisplayVersion -eq $From) "$From is installed"
  $exe = (Get-ChildItem "$env:ProgramFiles\KUZGUN", "${env:ProgramFiles(x86)}\KUZGUN", "$env:LOCALAPPDATA\KUZGUN" -Filter 'kuzgun*.exe' -ErrorAction SilentlyContinue)[0].FullName
}

$program = Start-Process $exe -PassThru
Invoke-Button $program.Id '^(Başla|Start|Get started)$' 60
foreach ($step in 1..2) { Start-Sleep 1; Invoke-Button $program.Id '^(Devam|Continue|Next)$' }
[void](Wait-For $program.Id 'Edit' '.')
foreach ($box in @(Find-All $program.Id 'Edit')) { Set-Box $box $Password }
(Wait-For $program.Id 'CheckBox' '(kaybedersem|lose my password)').GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Toggle()
Invoke-Button $program.Id '^(Kasayı oluştur|Create the vault)$'
Start-Sleep 8
Stop-Program $program
Confirm-That $true "$From made a vault"

# The program looks for updates by itself twenty seconds after it starts, once a vault is open.
$program = Start-Process $exe -PassThru
Unlock-Vault $program.Id
$title = Wait-For $program.Id 'Text' "\(v$([regex]::Escape($To))\)" 240
Confirm-That $true "$From announces by itself: $($title.Current.Name)"
if ($Portable) {
  [void](Wait-For $program.Id 'Button' '^(İndirme sayfasını aç|Open the download page)$')
  Confirm-That $true 'the portable copy offers the download page and installs nothing'
  Stop-Program $program
  return
}
Invoke-Button $program.Id '^(Şimdi Güncelle ve Yeniden Başlat|Update now and restart)$'
Confirm-That ($program.WaitForExit(120000)) "$From ends for the installer"
$end = (Get-Date).AddMinutes(4)
while (((Get-Installed).Count -ne 1 -or (Get-Installed)[0].DisplayVersion -ne $To) -and (Get-Date) -lt $end) { Start-Sleep 2 }
if (@(Get-Installed).Count -ne 1 -or (Get-Installed)[0].DisplayVersion -ne $To) {
  $seen = @(Get-Installed | ForEach-Object { "$($_.DisplayVersion) at $($_.InstallLocation) key $($_.PSPath -replace '.*::')" })
  $seen += Get-Process | Where-Object { $_.Name -match 'kuzgun|nsis|setup|consent' -or $_.MainWindowTitle } | ForEach-Object { "process $($_.Name) '$($_.MainWindowTitle)' $($_.Path)" }
  foreach ($q in Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Name -match 'kuzgun|setup' }) { $seen += "window of $($q.Name): " + (@('Button', 'Text', 'RadioButton') | ForEach-Object { Find-All $q.Id $_ | ForEach-Object { $_.Current.Name } } | Select-Object -Unique | Select-Object -First 25 | Join-String -Separator ' / ') }
  $seen += Get-ChildItem "$env:ProgramFiles\KUZGUN", "$env:LOCALAPPDATA\KUZGUN" -Filter *.exe -ErrorAction SilentlyContinue | ForEach-Object { "$($_.FullName) $($_.VersionInfo.ProductVersion) $($_.LastWriteTime)" }
  $seen | ForEach-Object { Write-Host "::warning::$_" }
}
Confirm-That (@(Get-Installed).Count -eq 1 -and (Get-Installed).DisplayVersion -eq $To) "Windows lists one KUZGUN, $To"
$new = $null
while (-not $new -and (Get-Date) -lt $end) { Start-Sleep 1; $new = Get-Process 'kuzgun*' -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1 }
Confirm-That ([bool]$new) 'the new version opened by itself after the installation'
Confirm-That ((Get-Item $new.Path).VersionInfo.ProductVersion -eq $To) "the program that runs is $To"
Unlock-Vault $new.Id
[void](Wait-For $new.Id 'Button' '^(Yeni sekme|New tab)$' 60)
Confirm-That $true "$To opened the vault that $From made, with the same password"
Stop-Program $new
