# The message box of one KUZGUN process: its text, and with -Press the button with this id (4 = Retry, 2 = Cancel) is pressed.
param([Parameter(Mandatory)][int]$ProcessId, [int]$Press = 0)
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class Box { delegate bool E(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(E e, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetDlgItemText(IntPtr h, int id, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static IntPtr Of(uint pid) { IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); var c = new StringBuilder(32); GetClassName(h, c, 32);
      if (p == pid && c.ToString() == "#32770") { found = h; return false; } return true; }, IntPtr.Zero); return found; }
  public static string Text(IntPtr h) { var s = new StringBuilder(1000); GetDlgItemText(h, 0xFFFF, s, 1000); return s.ToString(); } }
"@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$box = [Box]::Of($ProcessId)
if ($box -ne [IntPtr]::Zero) { [Box]::Text($box); if ($Press) { [void][Box]::PostMessage($box, 0x0111, [IntPtr]$Press, [IntPtr]::Zero) } }
