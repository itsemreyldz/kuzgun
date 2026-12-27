# Speaks to one window by its handle, without touching the real mouse or keyboard:
#   -Hover x,y  -Click x,y (in the window)   -Nudge dx,dy (moves it, as a drag that ended)   -Shot file.png (its picture)
param([Parameter(Mandatory)][long]$Window, [string]$Hover, [string]$Click, [string]$Nudge, [string]$Shot)
$pair = { param($text) $text.Split(",") | ForEach-Object { [int]$_ } }
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Runtime.InteropServices; using System.Threading;
public static class Speak {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
  [DllImport("user32")] static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  public static void Sharp() { SetProcessDpiAwarenessContext((IntPtr)(-4)); }
  [DllImport("user32")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32")] static extern void NotifyWinEvent(uint e, IntPtr h, int o, int c);
  static IntPtr At(int x, int y) { return (IntPtr)((y << 16) | (x & 0xffff)); }
  public static void Hover(IntPtr h, int x, int y) { PostMessageW(h, 0x200, IntPtr.Zero, At(x, y)); PostMessageW(h, 0x200, IntPtr.Zero, At(x + 1, y)); }
  public static void Click(IntPtr h, int x, int y) { Hover(h, x, y); Thread.Sleep(120); PostMessageW(h, 0x201, (IntPtr)1, At(x, y)); Thread.Sleep(60); PostMessageW(h, 0x202, IntPtr.Zero, At(x, y)); }
  // The real pointer stays where it is: the window is moved, then the end of the move is announced as Windows does it.
  public static void Nudge(IntPtr h, int dx, int dy) {
    R r; GetWindowRect(h, out r); SetWindowPos(h, IntPtr.Zero, r.L + dx, r.T + dy, 0, 0, 0x15); NotifyWinEvent(0x000B, h, 0, 0);
  }
  public static void Shot(IntPtr h, string file) {
    R r; GetWindowRect(h, out r); using (var b = new Bitmap(r.Ri - r.L, r.B - r.T)) { using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); } b.Save(file); }
  }
}
'@
[Speak]::Sharp()
$h = [IntPtr]$Window
if ($Hover) { $p = & $pair $Hover; [Speak]::Hover($h, $p[0], $p[1]); Start-Sleep -Milliseconds 500 }
if ($Click) { $p = & $pair $Click; [Speak]::Click($h, $p[0], $p[1]) }
if ($Nudge) { $p = & $pair $Nudge; [Speak]::Nudge($h, $p[0], $p[1]) }
if ($Shot) { [Speak]::Shot($h, $Shot) }
