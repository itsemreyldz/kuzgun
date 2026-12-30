# Does Windows draw the picture that is in the program now, at every size a desktop, a list or the taskbar asks for?
#   shell-picture.ps1 <shortcut.lnk> <program.exe>
# Start it as a program of its own: a process goes on showing the pictures it has once read.
# The program's own picture is read from a copy at a path Windows has never seen, so nothing it keeps can answer for it.
param([Parameter(Mandatory)][string]$Shortcut, [Parameter(Mandatory)][string]$Program)
$ErrorActionPreference = 'Stop'
$drawing = if ($PSVersionTable.PSEdition -eq 'Core') { 'System.Drawing.Common', 'System.Drawing.Primitives', 'System.Private.Windows.GdiPlus', 'System.Runtime.InteropServices' } else { 'System.Drawing' }
Add-Type -AssemblyName System.Drawing
Add-Type -IgnoreWarnings -ReferencedAssemblies $drawing @"
using System; using System.Drawing; using System.Runtime.InteropServices;
public static class ShellPicture {
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IFactory { [PreserveSig] int GetImage(long size, int flags, out IntPtr bitmap); }
  [DllImport("shell32", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void SHCreateItemFromParsingName(string path, IntPtr context, [In] ref Guid id, [MarshalAs(UnmanagedType.Interface)] out IFactory item);
  [DllImport("gdi32")] static extern bool DeleteObject(IntPtr handle);
  static Bitmap Of(string path, int size) {
    var id = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"); IFactory item; IntPtr handle;
    SHCreateItemFromParsingName(path, IntPtr.Zero, ref id, out item);
    Marshal.ThrowExceptionForHR(item.GetImage(((long)size << 32) | (uint)size, 4, out handle));
    var picture = Image.FromHbitmap(handle); DeleteObject(handle); return picture;
  }
  // Points that differ clearly; the corner with the arrow of a shortcut is left out.
  public static int Differ(string a, string b, int size) {
    using (var x = Of(a, size)) using (var y = Of(b, size)) {
      if (x.Size != y.Size) return size * size; int count = 0;
      for (int j = 0; j < x.Height; j++) for (int i = 0; i < x.Width; i++) {
        if (i < x.Width / 2 && j >= x.Height / 2) continue;
        var p = x.GetPixel(i, j); var q = y.GetPixel(i, j);
        if (Math.Abs(p.R - q.R) + Math.Abs(p.G - q.G) + Math.Abs(p.B - q.B) > 48) count++;
      }
      return count;
    }
  }
}
"@
$fresh = Join-Path ([IO.Path]::GetTempPath()) "kuzgun-picture-$([guid]::NewGuid().ToString('N')).exe"
Copy-Item $Program $fresh
try { $wrong = @(16, 32, 48, 96, 256 | Where-Object { [ShellPicture]::Differ((Resolve-Path $Shortcut).Path, $fresh, $_) -gt 0 }) } finally { Remove-Item $fresh }
if ($wrong.Count) { throw "failed: Windows draws another picture for $(Split-Path $Shortcut -Leaf) at $($wrong -join ', ') px" }
Write-Host "ok  Windows draws the program's own picture for $(Split-Path $Shortcut -Leaf) at every size"
