# Gives the main window of one KUZGUN copy an inner size in CSS pixels. Only the process named by its id is touched.
param([Parameter(Mandatory)][int]$ProcessId, [Parameter(Mandatory)][int]$Width, [Parameter(Mandatory)][int]$Height)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class Size {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  // The largest one: Windows' own idea of a main window can be the menu that floats above it.
  public static IntPtr Largest(uint pid) {
    IntPtr best = IntPtr.Zero; long most = 0;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); RECT r;
      if (p == pid && IsWindowVisible(h) && GetWindowRect(h, out r)) { long a = (long)(r.R - r.L) * (r.B - r.T); if (a > most) { most = a; best = h; } } return true; }, IntPtr.Zero);
    return best;
  }
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int how);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint flags);
}
"@
[void][Size]::SetProcessDPIAware()
$h = [Size]::Largest($ProcessId)
if ($h -eq [IntPtr]::Zero) { throw 'no window' }
if ([Size]::IsZoomed($h)) { [void][Size]::ShowWindow($h, 4); Start-Sleep -Milliseconds 300 }   # back to its own size, without activation
$scale = [Size]::GetDpiForWindow($h) / 96
$o = New-Object Size+RECT; $i = New-Object Size+RECT
[void][Size]::GetWindowRect($h, [ref]$o); [void][Size]::GetClientRect($h, [ref]$i)
$w = [int]($Width * $scale) + ($o.R - $o.L) - ($i.R - $i.L)
$t = [int]($Height * $scale) + ($o.B - $o.T) - ($i.B - $i.T)
[void][Size]::SetWindowPos($h, [IntPtr]::Zero, 0, 0, $w, $t, 0x0016)   # no move, no z-order, no activation
