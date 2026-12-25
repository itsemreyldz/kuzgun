# Picture of every window one KUZGUN copy has on screen, as Windows draws them: the main window with the live
# pages in it, and the menus floating above it, each in its place. Read through PrintWindow window by window,
# so no other program's window is ever in the picture. PrintWindow has no transparency: the rounded corners of a menu come out
# black though the page shows through them on the screen, so their transparency is worked out again from how dark they came out. -Alone: only the window in front of the main one.
param([Parameter(Mandatory)][int]$ProcessId, [Parameter(Mandatory)][string]$Out, [switch]$Alone)
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Wins {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
  // Front to back, as Windows stacks them.
  public static List<IntPtr> Of(uint pid) {
    var all = new List<IntPtr>();
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); RECT r;
      if (p == pid && IsWindowVisible(h) && GetWindowRect(h, out r) && r.R - r.L > 40 && r.B - r.T > 20) all.Add(h); return true; }, IntPtr.Zero);
    return all;
  }
  // What was drawn is colour times cover: against the colour just inside the edge (further in, a chosen line has its own) that gives the cover back.
  public static void ClearCorners(System.Drawing.Bitmap b) {
    const int N = 14; if (b.Width < 3 * N || b.Height < 3 * N) return;
    for (int c = 0; c < 4; c++) {
      bool right = c % 2 == 1, low = c > 1;
      Func<int, int, System.Drawing.Point> at = (x, y) => new System.Drawing.Point(right ? b.Width - 1 - x : x, low ? b.Height - 1 - y : y);
      var o = at(0, 0); var outer = b.GetPixel(o.X, o.Y); if (outer.R + outer.G + outer.B > 24) continue;
      var i = at(N, 3); var inner = b.GetPixel(i.X, i.Y); double full = Math.Max(1, Math.Max((int)inner.R, Math.Max((int)inner.G, (int)inner.B)));
      for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) {
        double dx = N - x, dy = N - y; if (dx * dx + dy * dy < (N - 4) * (N - 4)) continue;
        var p = at(x, y); var q = b.GetPixel(p.X, p.Y); double a = Math.Min(1, Math.Max((int)q.R, Math.Max((int)q.G, (int)q.B)) / full);
        b.SetPixel(p.X, p.Y, a < 0.02 ? System.Drawing.Color.Transparent : System.Drawing.Color.FromArgb((int)(255 * a), (int)Math.Min(255, q.R / a), (int)Math.Min(255, q.G / a), (int)Math.Min(255, q.B / a)));
      }
    }
  }
}
"@
[Wins]::SetProcessDPIAware() | Out-Null
function Get-Frame($h) {
    $r = New-Object Wins+RECT
    if ([Wins]::DwmGetWindowAttribute($h, 9, [ref]$r, 16) -ne 0) { [void][Wins]::GetWindowRect($h, [ref]$r) }
    $r
}
function Get-Picture($h) {
    $r = New-Object Wins+RECT; [void][Wins]::GetWindowRect($h, [ref]$r); $f = Get-Frame $h
    $bmp = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T), ([System.Drawing.Imaging.PixelFormat]::Format32bppPArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp); $hdc = $g.GetHdc()
    $ok = [Wins]::PrintWindow($h, $hdc, 2)   # PW_RENDERFULLCONTENT
    $g.ReleaseHdc($hdc); $g.Dispose()
    if (-not $ok) { throw 'PrintWindow failed' }
    # Without the invisible resize border Windows counts as part of the window.
    $cut = New-Object System.Drawing.Rectangle ($f.L - $r.L), ($f.T - $r.T), ($f.R - $f.L), ($f.B - $f.T)
    @{ Picture = $bmp.Clone($cut, $bmp.PixelFormat); Frame = $f }
}
$windows = [Wins]::Of($ProcessId)
if ($windows.Count -eq 0) { throw 'no window' }
$main = $windows | Sort-Object { $f = Get-Frame $_; -(($f.R - $f.L) * ($f.B - $f.T)) } | Select-Object -First 1
if ($Alone) {
    $front = $windows | Where-Object { $_ -ne $main } | Select-Object -First 1
    if (-not $front) { throw 'no second window' }
    (Get-Picture $front).Picture.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); return
}
# A menu may be taller than the window it belongs to: the picture is as large as all of them together.
$pictures = @($windows | ForEach-Object { Get-Picture $_ })
$left = ($pictures | ForEach-Object { $_.Frame.L } | Measure-Object -Minimum).Minimum
$top = ($pictures | ForEach-Object { $_.Frame.T } | Measure-Object -Minimum).Minimum
$right = ($pictures | ForEach-Object { $_.Frame.R } | Measure-Object -Maximum).Maximum
$bottom = ($pictures | ForEach-Object { $_.Frame.B } | Measure-Object -Maximum).Maximum
$all = New-Object System.Drawing.Bitmap ([int]($right - $left)), ([int]($bottom - $top)), ([System.Drawing.Imaging.PixelFormat]::Format32bppPArgb)
$canvas = [System.Drawing.Graphics]::FromImage($all)
for ($i = $pictures.Count - 1; $i -ge 0; $i--) {
    if ($windows[$i] -ne $main) { [Wins]::ClearCorners($pictures[$i].Picture) }
    $canvas.DrawImage($pictures[$i].Picture, [int]($pictures[$i].Frame.L - $left), [int]($pictures[$i].Frame.T - $top))
}
$canvas.Dispose()
$all.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
