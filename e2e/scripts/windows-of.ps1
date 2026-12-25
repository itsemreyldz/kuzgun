# The top-level windows of one program and of the engine it started: who owns them, and whether Windows offers them in
# Alt+Tab and on the taskbar. Reads only; prints JSON without titles, since a title can name a page.
param([Parameter(Mandatory)][int]$RootId)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Tops {
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] static extern IntPtr GetWindow(IntPtr h, uint what);
  [DllImport("user32", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetLong(IntPtr h, int i);
  [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out Rect r);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  public static List<object> Of(HashSet<uint> pids) {
    var found = new List<object>();
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!pids.Contains(pid) || !IsWindowVisible(h)) return true;
      var name = new StringBuilder(128); GetClassNameW(h, name, 128);
      long ex = GetLong(h, -20).ToInt64(); int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4);
      Rect r; GetWindowRect(h, out r);
      var owner = GetWindow(h, 4); uint ownerPid = 0; if (owner != IntPtr.Zero) GetWindowThreadProcessId(owner, out ownerPid);
      bool tool = (ex & 0x80) != 0, app = (ex & 0x40000) != 0;
      // The rule Windows documents: an unowned window is offered unless it is a tool window; WS_EX_APPWINDOW forces it.
      bool offered = cloaked == 0 && r.R > r.L && r.B > r.T && (app || (!tool && owner == IntPtr.Zero));
      found.Add(new { hwnd = h.ToInt64(), pid, @class = name.ToString(), owner = owner.ToInt64(), ownerPid, tool, app, topmost = (ex & 8) != 0, noactivate = (ex & 0x8000000) != 0, cloaked = cloaked != 0, width = r.R - r.L, height = r.B - r.T, offered });
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
$all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name
$pids = [System.Collections.Generic.HashSet[uint32]]::new(); [void]$pids.Add($RootId)
do { $before = $pids.Count; foreach ($p in $all) { if ($pids.Contains($p.ParentProcessId) -and $p.Name -eq 'msedgewebview2.exe') { [void]$pids.Add($p.ProcessId) } } } while ($pids.Count -ne $before)
ConvertTo-Json -Compress -InputObject @([Tops]::Of($pids))
