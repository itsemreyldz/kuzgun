# Uses the real pointer on one window for about two seconds, then puts it back. Refuses while somebody is using the computer.
#   lists the controls that appear under the pointer; -Press name: presses the one that matches
param([Parameter(Mandatory)][long]$Window, [string]$Press, [int]$IdleSeconds = 20)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class Hand {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
  [StructLayout(LayoutKind.Sequential)] struct I { public uint n; public uint t; }
  [DllImport("user32")] public static extern bool GetCursorPos(out P p);
  [DllImport("user32")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32")] public static extern void mouse_event(uint f, int x, int y, uint d, IntPtr e);
  [DllImport("user32")] static extern bool GetLastInputInfo(ref I i);
  [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  public static void Sharp() { SetProcessDpiAwarenessContext((IntPtr)(-4)); }
  public static double Idle() { var i = new I { n = 8 }; GetLastInputInfo(ref i); return ((uint)Environment.TickCount - i.t) / 1000.0; }
}
'@
[Hand]::Sharp()
if ([Hand]::Idle() -lt $IdleSeconds) { [Console]::Error.WriteLine('somebody is using the computer'); exit 3 }
$was = New-Object Hand+P; [void][Hand]::GetCursorPos([ref]$was)
$r = New-Object Hand+R; [void][Hand]::GetWindowRect([IntPtr]$Window, [ref]$r)
try {
  $x = [int](($r.L + $r.Ri) / 2); $y = [int]($r.T + ($r.B - $r.T) * 0.4)
  [void][Hand]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 80; [Hand]::mouse_event(1, 2, 1, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 700
  $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
  # The controls fade in under the pointer, and the engine names them a moment after it is first asked.
  for ($i = 0; $i -lt 8; $i++) {
    $all = @($root.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.BoundingRectangle.Width -gt 0 -and $_.Current.BoundingRectangle.Width -lt 20000 } | ForEach-Object { $b = $_.Current.BoundingRectangle; @{ type = $_.Current.ControlType.ProgrammaticName -replace 'ControlType.', ''; name = $_.Current.Name; x = [int]($b.X + $b.Width / 2); y = [int]($b.Y + $b.Height / 2); w = [int]$b.Width; h = [int]$b.Height } } | Where-Object { $_.name })
    if (-not $Press -or @($all | Where-Object { $_.name -match $Press }).Count) { break }
    [Hand]::mouse_event(1, $(if ($i % 2) { 3 } else { -3 }), 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 250
  }
  if ($Press) {
    $one = $all | Where-Object { $_.name -match $Press } | Select-Object -First 1
    if (-not $one) { [Console]::Error.WriteLine("nothing named $Press here: $(($all | ForEach-Object { $_.name }) -join ', ')"); exit 4 }
    if ($one) { [void][Hand]::SetCursorPos($one.x, $one.y); Start-Sleep -Milliseconds 150; [Hand]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 60; [Hand]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 200 }
  }
} finally { [void][Hand]::SetCursorPos($was.X, $was.Y) }
ConvertTo-Json -Compress -InputObject $all
