# The published way from one version to the next, walked as a person does: the old program finds the new release by itself, checks its
# signature, and is told to install it. Nothing is driven from inside: published programs do not allow that.
#   On a clean Windows of GitHub:  pwsh e2e/scripts/live-update.ps1 -From 3.0.2 -To 3.0.3 -Package msi
#   -Package quiet is the setup without a window (it asks for no language), -ByHand is somebody who switched the checks off,
#   -Rehearse walks up to the update and expects none: for trying this file before a release.
#   Anywhere, with an unpacked portable copy that has never run (it only announces, and nothing is installed):  ... -Portable <KUZGUN.exe>
param([Parameter(Mandatory)][string]$From, [Parameter(Mandatory)][string]$To, [ValidateSet('setup', 'quiet', 'msi')][string]$Package = 'setup', [switch]$ByHand, [switch]$Rehearse, [string]$Portable)
$ErrorActionPreference = 'Stop'
# What went wrong stands beside the run, for whoever has no account to read its log.
trap { if ($env:GITHUB_ACTIONS -eq 'true') { Write-Host "::error::line $($_.InvocationInfo.ScriptLineNumber): $($_.Exception.Message)" }; break }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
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
  Write-Host "$(if ($env:GITHUB_ACTIONS -eq 'true') { '::warning::' })on the screen: $((@('Button', 'CheckBox', 'Edit', 'TabItem', 'Text') | ForEach-Object { try { Find-All $Id $_ | ForEach-Object { $_.Current.Name } } catch {} } | Select-Object -Unique) -join ' | ')"
  throw "no $Type named $Name"
}
function Invoke-Button([int]$Id, [string]$Name, [int]$Seconds = 30) {
  $button = Wait-For $Id 'Button' $Name $Seconds; $way = $null
  if ($button.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$way)) { $way.Invoke() }
  # A button that opens something below itself is offered as that.
  else { $button.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern).Expand() }
}
# The mark of a waiting update is the tip of the menu button; Windows hands it on as help text beside the name.
function Test-Marked([int]$Id) {
  $menu = @(Find-All $Id 'Button' | Where-Object { $_.Current.Name -match '^(Diğer araçlar|More tools)' })
  Write-Host "menu button: $(($menu | ForEach-Object { "$($_.Current.Name) / $($_.Current.HelpText)" }) -join ' | ')"
  [bool]@($menu | Where-Object { "$($_.Current.Name) $($_.Current.HelpText)" -match '(Yeni güncelleme|New update)' }).Count
}
function Set-Box($Box, [string]$Text) { $Box.SetFocus(); $Box.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($Text) }
function Unlock-Vault([int]$Id) {
  Set-Box (Wait-For $Id 'Edit' '.' 60) $Password
  Invoke-Button $Id '^(Kasayı aç|Unlock the vault)$'
}
function Stop-Program($Process) { [void]$Process.CloseMainWindow(); if (-not $Process.WaitForExit(15000)) { Stop-Process -Id $Process.Id }; Start-Sleep 3 }
function Test-Shown([int]$Id, [string]$Type, [string]$Name) { try { [bool]@(Find-All $Id $Type | Where-Object { $_.Current.Name -match $Name }).Count } catch { $false } }
function Get-Switch([int]$Id, [string]$Name) { (Wait-For $Id 'Button' $Name).GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern) }
# Real keys go to whatever is in front, so a lost Enter is pressed again until the place has opened.
function Open-Address([int]$Id, [string]$Address, [string]$Type, [string]$Name) {
  for ($try = 0; $try -lt 4; $try++) {
    try {
      $bar = @('Edit', 'ComboBox' | ForEach-Object { Find-All $Id $_ } | Where-Object { $_.Current.AutomationId -eq 'address-bar' })
      Set-Box $bar[0] $Address
      Start-Sleep -Milliseconds 800
      $bar[0].SetFocus()
      [Windows.Forms.SendKeys]::SendWait('{ENTER}')
    } catch { Write-Host "address: $($_.Exception.Message)" }
    for ($i = 0; $i -lt 15; $i++) { Start-Sleep 1; if (Test-Shown $Id $Type $Name) { return } }
  }
  [void](Wait-For $Id $Type $Name 5)
}
# What Windows was asked to show, as it keeps it for its notification centre.
function Test-Notified([string]$Text) {
  $folder = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Notifications'
  foreach ($file in Get-ChildItem $folder -Filter 'wpndatabase.db*' -ErrorAction SilentlyContinue) {
    try {
      $stream = [IO.File]::Open($file.FullName, 'Open', 'Read', 'ReadWrite,Delete'); $copy = New-Object IO.MemoryStream; $stream.CopyTo($copy); $stream.Dispose()
      if ([Text.Encoding]::UTF8.GetString($copy.ToArray()).Contains($Text)) { return $true }
    } catch { Write-Host "notifications: $($_.Exception.Message)" }
  }
  $false
}

if ($Portable) {
  $exe = (Resolve-Path $Portable).Path
  Confirm-That ((Test-Path (Join-Path (Split-Path $exe) 'portable.flag')) -and -not (Test-Path (Join-Path (Split-Path $exe) 'KuzgunData\vault\*'))) 'a portable copy without a vault'
} else {
  # It installs the real KUZGUN: never on a computer that somebody uses.
  if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Without -Portable this runs on a GitHub machine only.' }
  Confirm-That ((Get-Installed).Count -eq 0 -and -not (Test-Path $data)) 'there is no KUZGUN on this computer'
  $base = "https://github.com/itsemreyldz/kuzgun/releases/download/v$From"
  $file = if ($Package -eq 'msi') { "KUZGUN_${From}_x64_tr-TR.msi" } else { "KUZGUN_${From}_x64-setup.exe" }
  $setup = Join-Path $env:RUNNER_TEMP $file
  Invoke-WebRequest "$base/$file" -OutFile $setup
  $sums = [Text.Encoding]::UTF8.GetString((Invoke-WebRequest "$base/SHA256SUMS.txt").Content)
  Confirm-That ($sums -match "$((Get-FileHash $setup).Hash.ToLower())\s+\*?$([regex]::Escape($file))") "the published $file has the digest its release names"
  if ($Package -eq 'msi') { $p = Start-Process msiexec -ArgumentList '/i', "`"$setup`"", '/qn', '/norestart' -PassThru }
  elseif ($Package -eq 'quiet') { $p = Start-Process $setup '/S', '/AllUsers' -PassThru }
  else {
    # With its windows, as a person installs it: the language chosen here is remembered.
    $p = Start-Process $setup '/P', '/AllUsers' -PassThru
    for ($i = 0; $i -lt 60 -and -not $p.HasExited; $i++) {
      Start-Sleep 1; $p.Refresh()
      if ($p.MainWindowTitle -match 'Installer Language|Kurulum Dili') { [void][Kz.Dialog]::PostMessage($p.MainWindowHandle, 0x111, [IntPtr]1, [IntPtr]0) }
    }
  }
  [void]$p.WaitForExit(180000)
  Confirm-That ($p.ExitCode -eq 0 -and (Get-Installed).DisplayVersion -eq $From) "$From is installed"
  $exe = (Get-ChildItem "$env:ProgramFiles\KUZGUN", "${env:ProgramFiles(x86)}\KUZGUN", "$env:LOCALAPPDATA\KUZGUN" -Filter 'kuzgun*.exe' -ErrorAction SilentlyContinue)[0].FullName
}

$program = Start-Process $exe -PassThru
Invoke-Button $program.Id '^(Başla|Start|Get started)$' 60
$kept = $false
for ($step = 0; $step -lt 6; $step++) {
  # The next step needs a moment to be drawn before it can be told apart from the last one.
  Start-Sleep 2
  if (Test-Shown $program.Id 'CheckBox' '(kaybedersem|lose my password)') { break }
  # One choice of the user, to be found again after the update: the last tabs come back by themselves.
  if (-not $kept -and (Test-Shown $program.Id 'Button' '^(Son sekmeleri geri aç|Reopen|Restore)')) { (Get-Switch $program.Id '^(Son sekmeleri geri aç|Reopen|Restore)').Toggle(); $kept = $true }
  # Since 3.0.2: how KUZGUN opens is asked for, and nothing is chosen beforehand. The password is what the update has to keep.
  $way = @(Find-All $program.Id 'RadioButton' | Where-Object { $_.Current.Name -match '^(Korumalı|Protected)' })
  if ($way.Count) { $way[0].GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select(); Start-Sleep 1 }
  Invoke-Button $program.Id '^(Devam|Continue|Next)$'
}
[void](Wait-For $program.Id 'Edit' '.')
foreach ($box in @(Find-All $program.Id 'Edit')) { Set-Box $box $Password }
(Wait-For $program.Id 'CheckBox' '(kaybedersem|lose my password)').GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Toggle()
Invoke-Button $program.Id '^(Kasayı oluştur|Create the vault)$'
Start-Sleep 6
if (Test-Shown $program.Id 'Button' '^(KUZGUN.u başlat|Start KUZGUN)') { Invoke-Button $program.Id '^(KUZGUN.u başlat|Start KUZGUN)' }
[void](Wait-For $program.Id 'Button' '^(Yeni sekme|New tab)' 30)
Open-Address $program.Id 'https://example.com/' 'TabItem' 'Example Domain'
if (-not $kept) {
  # Since 3.0.2 this choice is in the settings.
  Open-Address $program.Id 'kuzgun://settings' 'Button' '^(Sekmeler ve düzen|Tabs and layout)'
  Invoke-Button $program.Id '^(Sekmeler ve düzen|Tabs and layout)'
  $again = Get-Switch $program.Id '^(Son sekmeleri geri aç|Reopen|Restore)'
  if ($again.Current.ToggleState -ne 'On') { $again.Toggle() }
  Open-Address $program.Id 'https://example.com/' 'TabItem' 'Example Domain'
}
if ($ByHand) {
  Open-Address $program.Id 'kuzgun://settings' 'Button' '^(Yazılım güncelleme|Software update)'
  Invoke-Button $program.Id '^(Yazılım güncelleme|Software update)'
  $auto = Get-Switch $program.Id '^(Kendiliğinden denetle|Check automatically)'
  if ($auto.Current.ToggleState -eq 'On') { $auto.Toggle() }
}
Start-Sleep 4
Stop-Program $program
Confirm-That $true "$From made a vault"

# The program looks for updates by itself twenty seconds after it starts, once a vault is open.
$program = Start-Process $exe -PassThru
Unlock-Vault $program.Id
[void](Wait-For $program.Id 'Button' '^(Yeni sekme|New tab)' 60)
$ready = '^(Güncelleme hazır\.|KUZGUN Lykia için yeni bir güncelleme var\.|The update is ready\.|There is a new update for KUZGUN Lykia\.|A new update .*KUZGUN Lykia.*)$'
if ($ByHand -or $Rehearse) {
  Start-Sleep 75
  Confirm-That (-not (Test-Shown $program.Id 'Text' $ready)) 'nothing is said about an update by itself'
  Open-Address $program.Id 'kuzgun://settings' 'Button' '^(Yazılım güncelleme|Software update)'
  Invoke-Button $program.Id '^(Yazılım güncelleme|Software update)'
  if ($ByHand) { Confirm-That ((Get-Switch $program.Id '^(Kendiliğinden denetle|Check automatically)').Current.ToggleState -eq 'Off') 'the checks are still switched off' }
  Invoke-Button $program.Id '^(Şimdi denetle|Check now)$'
  if ($Rehearse) {
    [void](Wait-For $program.Id 'Text' '^(KUZGUN Lykia güncel\.|KUZGUN Lykia is up to date\.)$' 60)
    Confirm-That $true "$From says it is up to date"
    Write-Host "::notice::rehearsal of $Package done; notifications can be read: $(Test-Path (Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Notifications\wpndatabase.db'))"
    Stop-Program $program
    return
  }
}
$began = Get-Date
$title = Wait-For $program.Id 'Text' $ready 240
Confirm-That $true "$From $(if ($ByHand) { 'answers when asked' } else { 'says by itself' }): $($title.Current.Name)"
if ($Portable) {
  [void](Wait-For $program.Id 'Button' '^(İndirme sayfasını aç|Open the download page)$')
  Confirm-That $true 'the portable copy offers the download page and installs nothing'
  Stop-Program $program
  return
}
if (-not $ByHand) {
  [void](Wait-For $program.Id 'Button' '^(Yeniden başlat ve güncelle|Restart and update)$' 240)
  Confirm-That (Test-Marked $program.Id) 'the menu button carries the mark'
  $told = (Test-Notified 'Yeni güncelleme hazır') -or (Test-Notified 'A new update is ready')
  Write-Host "::notice::${Package}: Windows notification found in its own list: $told"
  Invoke-Button $program.Id '^(Daha sonra|Later)$'
  Start-Sleep 2
  Confirm-That (-not (Test-Shown $program.Id 'Text' $ready)) 'later: the card goes'
  Confirm-That (Test-Marked $program.Id) 'later: the mark stays'
  Open-Address $program.Id 'kuzgun://settings' 'Button' '^(Yazılım güncelleme|Software update)'
  Invoke-Button $program.Id '^(Yazılım güncelleme|Software update)'
}
[void](Wait-For $program.Id 'Button' '^(Yeniden başlat ve güncelle|Restart and update)$' 240)
Invoke-Button $program.Id '^(Ayrıntıları göster|Show details)$'
Start-Sleep 1
Confirm-That (Test-Shown $program.Id 'Text' "^$([regex]::Escape($To))$") "the details name $To"
Confirm-That (Test-Shown $program.Id 'Text' '^(Bilgi ve kurulum dosyası doğrulandı|Information and installer verified)$') 'the details say that the signature holds'
Invoke-Button $program.Id '^(Yeniden başlat ve güncelle|Restart and update)$'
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
[void](Wait-For $new.Id 'Button' '^(Yeni sekme|New tab)' 60)
Confirm-That $true "$To opened the vault that $From made, with the same password"
[void](Wait-For $new.Id 'TabItem' 'Example Domain' 40)
Confirm-That $true 'the page that was open came back by itself, as chosen before the update'
Start-Sleep 60
Confirm-That (-not (Test-Shown $new.Id 'Text' $ready)) "$To does not offer itself again"
Open-Address $new.Id 'kuzgun://settings' 'Button' '^(Yazılım güncelleme|Software update)'
Invoke-Button $new.Id '^(Yazılım güncelleme|Software update)'
Confirm-That ((Get-Switch $new.Id '^(Kendiliğinden denetle|Check automatically)').Current.ToggleState -eq $(if ($ByHand) { 'Off' } else { 'On' })) 'the choice about automatic checks is the same as before'
Invoke-Button $new.Id '^(Şimdi denetle|Check now)$'
[void](Wait-For $new.Id 'Text' '^(KUZGUN Lykia güncel\.|KUZGUN Lykia is up to date\.)$' 60)
Confirm-That $true "$To says it is up to date"
Write-Host "::notice::$Package$(if ($ByHand) { ' by hand' }): $From became $To on a clean Windows"
Stop-Program $new
