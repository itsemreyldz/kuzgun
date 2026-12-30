# Uses the real pointer on one window for about two seconds, then puts it back. Refuses while somebody is using the computer.
#   lists the controls that appear under the pointer; -Press name: presses the one that matches
#   -Drag x,y: takes the window by its top, moves it that far in about half a second, as a hand does, and lets go; -Rest: holds still first
param([Parameter(Mandatory)][long]$Window, [string]$Press, [int]$IdleSeconds = 20, [int]$Patience = 0, [string]$Drag, [switch]$Rest)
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
  [DllImport("user32")] static extern int GetSystemMetrics(int n);
  // A movement of the mouse itself, as Windows waits for one before it lets a window be dragged.
  public static void Move(int x, int y) { mouse_event(0x8001, (int)(x * 65536L / GetSystemMetrics(0)) + 1, (int)(y * 65536L / GetSystemMetrics(1)) + 1, 0, IntPtr.Zero); }
  [StructLayout(LayoutKind.Sequential)] public struct G { public int Size, Flags; public IntPtr A, F, C, M, S, T; public R Caret; }
  [DllImport("user32")] static extern bool GetGUIThreadInfo(uint t, ref G g);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  /// Whether Windows is moving this window with the pointer.
  public static bool Held(IntPtr h) { var g = new G(); g.Size = Marshal.SizeOf(g); return GetGUIThreadInfo(GetWindowThreadProcessId(h, IntPtr.Zero), ref g) && (g.Flags & 2) != 0; }
  [DllImport("user32")] static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  /// What lies under the pointer: 2 is a part of the window that it can be dragged by.
  public static int Part(IntPtr h, int x, int y) { var at = GetAncestor(WindowFromPoint(new P { X = x, Y = y }), 2); return at != h ? -1 : (int)SendMessage(h, 0x84, IntPtr.Zero, (IntPtr)((y << 16) | (x & 0xffff))); }
  public static double Idle() { var i = new I { n = 8 }; GetLastInputInfo(ref i); return ((uint)Environment.TickCount - i.t) / 1000.0; }
}
'@
[Hand]::Sharp()
# A test may wait out the keys that the tests before it have pressed; a person who goes on is never interrupted.
for ($i = 0; $i -lt $Patience -and [Hand]::Idle() -lt $IdleSeconds; $i++) { Start-Sleep -Seconds 1 }
if ([Hand]::Idle() -lt $IdleSeconds) { [Console]::Error.WriteLine('somebody is using the computer'); exit 3 }
$was = New-Object Hand+P; [void][Hand]::GetCursorPos([ref]$was)
$r = New-Object Hand+R; [void][Hand]::GetWindowRect([IntPtr]$Window, [ref]$r)
try {
  $x = [int](($r.L + $r.Ri) / 2); $y = [int]($r.T + ($r.B - $r.T) * 0.4)
  [void][Hand]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 80; [Hand]::mouse_event(1, 2, 1, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 700
  if ($Drag) {
    $dx, $dy = $Drag -split ',' | ForEach-Object { [int]$_ }
    $y = [int]($r.T + ($r.B - $r.T) * 0.2); [Hand]::Move($x, $y); Start-Sleep -Milliseconds 120
    if ([Hand]::Part([IntPtr]$Window, $x, $y) -ne 2) { [Console]::Error.WriteLine('it cannot be taken here'); exit 5 }
    $path = @()
    [Hand]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 120
    try { for ($i = 1; $i -le 30; $i++) { [Hand]::Move([int]($x + $dx * $i / 30), [int]($y + $dy * $i / 30)); Start-Sleep -Milliseconds 10; [void][Hand]::GetWindowRect([IntPtr]$Window, [ref]$r); $path += @{ held = $true; taken = [Hand]::Held([IntPtr]$Window); hand = [int]($dx * $i / 30); x = $r.L; y = $r.T } }; if ($Rest) { Start-Sleep -Milliseconds 300 } }
    finally { [void][Hand]::GetWindowRect([IntPtr]$Window, [ref]$r); [Hand]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero) }
    $path += @(@{ ms = 0; x = $r.L; y = $r.T }); $clock = [Diagnostics.Stopwatch]::StartNew()
    while ($clock.ElapsedMilliseconds -lt 500) { [void][Hand]::GetWindowRect([IntPtr]$Window, [ref]$r); if ($r.L -ne $path[-1].x -or $r.T -ne $path[-1].y) { $path += @{ ms = [int]$clock.ElapsedMilliseconds; x = $r.L; y = $r.T } }; Start-Sleep -Milliseconds 4 }
    ConvertTo-Json -Compress -InputObject $path; return
  }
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
