# Walks through KUZGUN's setup (NSIS or MSI) like a person would, and keeps a picture and the control list of every page.
# Only ever runs the test twin ("KUZGUN Kurulum Testi"), which has its own folder, registry entries and data.
#
#   powershell -File setup-walk.ps1 -Setup <twin setup.exe, uninstall.exe or .msi> -Out <folder> [-Language 1055]
#              [-Folder <install folder>] [-CancelAt <page number>] [-Press <page:text|page:text>]
# Taking an MSI off shows Windows' own question, not ours: do that with msiexec /x.
param(
  [Parameter(Mandatory)] [string]$Setup,
  [Parameter(Mandatory)] [string]$Out,
  [int]$Language = 1055,
  [string]$Folder = '',
  [int]$CancelAt = 0,
  [string]$Press = '',      # a control to press before going on, "page:text", several with |
  [string]$Answer = 'yes'   # what to say to a question the setup asks
)
$ErrorActionPreference = 'Stop'
$twin = 'KUZGUN Kurulum Testi'
$inTwin = (Split-Path $Setup -Leaf) -like "*Kurulum Testi*" -or (Split-Path (Split-Path $Setup) -Leaf) -like "*Kurulum Testi*"
if (-not $inTwin) { throw 'only the test twin may be walked through' }
New-Item -ItemType Directory -Force $Out | Out-Null
Add-Type -AssemblyName System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Kz {
  public delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Each e, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Box r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern IntPtr GetNextDlgTabItem(IntPtr d, IntPtr c, bool back);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out Box r, int n);
  [DllImport("user32.dll")] public static extern bool RedrawWindow(IntPtr h, IntPtr r, IntPtr g, uint f);
  public struct Box { public int L, T, R, B; }
  public static string Text(IntPtr h) { var s = new StringBuilder(2048); GetWindowText(h, s, 2048); return s.ToString(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static List<IntPtr> Dialogs(string part) { var a = new List<IntPtr>(); EnumWindows((h, l) => { if (IsWindowVisible(h) && (Class(h) == "#32770" || Class(h) == "MsiDialogCloseClass") && Text(h).Contains(part)) a.Add(h); return true; }, IntPtr.Zero); return a; }
  public static List<IntPtr> Children(IntPtr p) { var a = new List<IntPtr>(); EnumChildWindows(p, (h, l) => { if (IsWindowVisible(h)) a.Add(h); return true; }, IntPtr.Zero); return a; }
}
'@
[void][Kz]::SetProcessDpiAwarenessContext([IntPtr](-4))
$BM_CLICK = 0xF5; $WM_COMMAND = 0x111

function Save-Window($window, $name) {
  # A page that is still being drawn gives a picture without some of its choices.
  if ($msi) { Start-Sleep -Milliseconds 500 } else { [void][Kz]::RedrawWindow($window, 0, 0, 0x185); Start-Sleep -Milliseconds 500 }
  $box = New-Object Kz+Box; [void][Kz]::GetWindowRect($window, [ref]$box)
  if ($box.R -le $box.L) { return }   # gone meanwhile
  $picture = New-Object Drawing.Bitmap ($box.R - $box.L), ($box.B - $box.T)
  $pen = [Drawing.Graphics]::FromImage($picture); $dc = $pen.GetHdc()
  [void][Kz]::PrintWindow($window, $dc, 2); $pen.ReleaseHdc($dc); $pen.Dispose()
  # Without the invisible resize border around the window.
  $seen = New-Object Kz+Box; [void][Kz]::DwmGetWindowAttribute($window, 9, [ref]$seen, 16)
  $part = $picture.Clone((New-Object Drawing.Rectangle ($seen.L - $box.L), ($seen.T - $box.T), ($seen.R - $seen.L), ($seen.B - $seen.T)), $picture.PixelFormat)
  $part.Save((Join-Path $Out "$name.png")); $part.Dispose(); $picture.Dispose()
}
# Windows Installer drops click messages while its window is not in front; the mouse's own messages reach it.
function Press-Mouse($button) { [void][Kz]::PostMessage($button, 0x201, 1, 0x50005); Start-Sleep -Milliseconds 60; [void][Kz]::PostMessage($button, 0x202, 0, 0x50005) }
function Read-Page($window) {
  # What a screen reader is told, control by control, and whether a text is cut off is judged from the picture.
  $tree = [Windows.Automation.AutomationElement]::FromHandle($window)
  $all = $tree.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
  foreach ($e in $all) { $c = $e.Current; if (-not $c.IsOffscreen -and $c.ControlType.ProgrammaticName -ne 'ControlType.ScrollBar') { [pscustomobject]@{ kind = $c.ControlType.ProgrammaticName -replace 'ControlType.', ''; name = $c.Name; enabled = $c.IsEnabled; focus = $c.HasKeyboardFocus } } }
}

$key = "HKCU:\Software\KUZGUN\$twin"
New-Item $key -Force | Out-Null
Set-ItemProperty $key 'Installer Language' "$Language"
$options = @{}; if ($Folder) { $options.ArgumentList = "/D=$Folder" }
$msi = $Setup -like '*.msi'
if ($msi) { $setupRun = Start-Process msiexec -PassThru -ArgumentList '/i', "`"$Setup`"", '/l*v', "`"$(Join-Path $Out 'msi.log')`"" }
else { $setupRun = Start-Process $Setup -PassThru @options }
# Windows Installer numbers no controls: its way on is the default button of the page.
function Get-Next($window) {
  if (-not $msi) { return [Kz]::GetDlgItem($window, 1) }
  foreach ($c in [Kz]::Children($window)) { if ([Kz]::Class($c) -eq 'Button' -and ([Kz]::GetWindowLong($c, -16) -band 0xF) -eq 1) { return $c } }
  [IntPtr]::Zero
}
$page = 0; $before = ''; $report = @(); $idle = 0
while ($true) {
  Start-Sleep -Milliseconds 150
  $windows = [Kz]::Dialogs($twin)
  if (-not $windows.Count) { if ($page -and ++$idle -gt 20) { break }; if (-not $page -and ++$idle -gt 200) { throw 'no window' }; continue }
  $idle = 0
  $question = if ($msi) { $null } else { $windows | Where-Object { [Kz]::GetDlgItem($_, 6) -ne [IntPtr]::Zero -or ([Kz]::GetDlgItem($_, 1) -eq [IntPtr]::Zero) } | Where-Object { [Kz]::Class($_) -eq '#32770' } | Select-Object -First 1 }
  if ($question) {
    $page++; Save-Window $question ("{0:00}-question" -f $page)
    $report += [pscustomobject]@{ page = $page; kind = 'question'; controls = @(Read-Page $question) }
    $id = if ($Answer -eq 'yes') { 6 } else { 7 }
    $button = [Kz]::GetDlgItem($question, $id); if ($button -eq [IntPtr]::Zero) { $button = [Kz]::GetDlgItem($question, 2) }
    [void][Kz]::PostMessage($button, $BM_CLICK, 0, 0); Start-Sleep -Milliseconds 400; continue
  }
  $window = $windows[0]
  $next = Get-Next $window
  $now = (([Kz]::Children($window) | ForEach-Object { [Kz]::Text($_) }) -join '|')
  if ($now -eq $before) { continue }
  $wishes = @($Press -split '\|' | Where-Object { $_ -like "$($page + 1):*" })
  if (-not $wishes -and -not [Kz]::IsWindowEnabled($next)) { continue }   # still copying
  Start-Sleep -Milliseconds 350
  if (-not [Kz]::IsWindowVisible($window)) { continue }   # the page was already replaced
  $page++
  $controls = @(Read-Page $window)
  # "*:text" is pressed on whichever page has it, once.
  $wishes += @($Press -split '\|' | Where-Object { $_ -like '[*]:*' -and $controls.name -like "*$($_.Substring(2))*" } | ForEach-Object { "${page}:$($_.Substring(2))" })
  foreach ($wish in $wishes) {
    $target = [Kz]::Children($window) | Where-Object { [Kz]::Text($_) -like "*$($wish.Substring("${page}:".Length))*" -and [Kz]::Class($_) -eq 'Button' } | Select-Object -First 1
    if (-not $target) { throw "page $page has no '$wish'" }
    if ($msi) { Press-Mouse $target } else { [void][Kz]::PostMessage($target, $BM_CLICK, 0, 0) }
    Start-Sleep -Milliseconds 300
  }
  Save-Window $window ("{0:00}" -f $page)
  $next = Get-Next $window   # a box ticked above may have made another button the way on
  $box = New-Object Kz+Box; [void][Kz]::GetWindowRect($window, [ref]$box)
  $report += [pscustomobject]@{ page = $page; kind = 'page'; dpi = [Kz]::GetDpiForWindow($window); size = "$($box.R - $box.L)x$($box.B - $box.T)"; controls = $controls }
  $before = (([Kz]::Children($window) | ForEach-Object { [Kz]::Text($_) }) -join '|')
  if ($msi) { Press-Mouse $next; continue }
  # The dialog's own command: a click message is dropped while another window is in front.
  [void][Kz]::PostMessage($window, $WM_COMMAND, $(if ($page -eq $CancelAt) { 2 } else { 1 }), 0)
}
$code = if ($setupRun.HasExited -or $setupRun.WaitForExit(5000)) { $setupRun.ExitCode } else { 'running' }
$report | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $Out 'pages.json') -Encoding utf8
"$page pages, exit code $code"
