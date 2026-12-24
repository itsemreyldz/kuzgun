# Gives the main window of one KUZGUN copy an inner size in CSS pixels. Only the process named by its id is touched.
param([Parameter(Mandatory)][int]$ProcessId, [Parameter(Mandatory)][int]$Width, [Parameter(Mandatory)][int]$Height)
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class Size {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint flags);
}
"@
[void][Size]::SetProcessDPIAware()
$h = (Get-Process -Id $ProcessId).MainWindowHandle
if ($h -eq [IntPtr]::Zero) { throw 'no window' }
$scale = [Size]::GetDpiForWindow($h) / 96
$o = New-Object Size+RECT; $i = New-Object Size+RECT
[void][Size]::GetWindowRect($h, [ref]$o); [void][Size]::GetClientRect($h, [ref]$i)
$w = [int]($Width * $scale) + ($o.R - $o.L) - ($i.R - $i.L)
$t = [int]($Height * $scale) + ($o.B - $o.T) - ($i.B - $i.T)
[void][Size]::SetWindowPos($h, [IntPtr]::Zero, 0, 0, $w, $t, 0x0016)   # no move, no z-order, no activation
