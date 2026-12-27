# What Windows shows of one KUZGUN copy: every visible top-level window of it and of the engine under it, with the
# application identity the taskbar groups by, and the taskbar's own buttons. Reads only; prints JSON.
param([Parameter(Mandatory)][int]$RootId, [switch]$Taskbar)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Ident {
  delegate bool Each(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct Key { public Guid f; public uint id; public Key(uint i) { f = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"); id = i; } }
  [StructLayout(LayoutKind.Explicit, Size = 24)] struct Var { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface Store { [PreserveSig] int GetCount(out uint c); [PreserveSig] int GetAt(uint i, out Key k); [PreserveSig] int GetValue(ref Key k, out Var v); [PreserveSig] int SetValue(ref Key k, ref Var v); [PreserveSig] int Commit(); }
  [DllImport("shell32")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, out Store s);
  [DllImport("ole32")] static extern int PropVariantClear(ref Var v);
  [DllImport("user32")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] static extern IntPtr GetWindow(IntPtr h, uint what);
  [DllImport("user32", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetLong(IntPtr h, int i);
  [DllImport("user32")] static extern IntPtr SendMessageTimeoutW(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out Rect r);
  static string Text(Store s, uint id) {
    var k = new Key(id); Var v; if (s.GetValue(ref k, out v) != 0) return null;
    string t = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : null; PropVariantClear(ref v); return t;
  }
  public static List<object> Of(HashSet<uint> pids) {
    var found = new List<object>();
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!pids.Contains(pid) || !IsWindowVisible(h)) return true;
      var name = new StringBuilder(128); GetClassNameW(h, name, 128); var title = new StringBuilder(200); GetWindowTextW(h, title, 200);
      long ex = GetLong(h, -20).ToInt64(); int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4);
      Rect r; GetWindowRect(h, out r); var owner = GetWindow(h, 4);
      bool tool = (ex & 0x80) != 0, app = (ex & 0x40000) != 0;
      bool offered = cloaked == 0 && r.R > r.L && r.B > r.T && (app || (!tool && owner == IntPtr.Zero));
      var iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"); Store s; string id = null, icon = null, again = null;
      if (SHGetPropertyStoreForWindow(h, ref iid, out s) == 0 && s != null) { id = Text(s, 5); icon = Text(s, 3); again = Text(s, 4); Marshal.ReleaseComObject(s); }
      IntPtr big; SendMessageTimeoutW(h, 0x7F, (IntPtr)1, IntPtr.Zero, 2, 500, out big);
      found.Add(new { hwnd = h.ToInt64(), pid, @class = name.ToString(), title = title.ToString(), owned = owner != IntPtr.Zero, tool, topmost = (ex & 8) != 0, x = r.L, y = r.T, width = r.R - r.L, height = r.B - r.T, offered, appId = id, relaunchIcon = icon, relaunchName = again, ownIcon = big != IntPtr.Zero });
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
$all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name
$pids = [System.Collections.Generic.HashSet[uint32]]::new(); [void]$pids.Add($RootId)
do { $before = $pids.Count; foreach ($p in $all) { if ($pids.Contains($p.ParentProcessId) -and $p.Name -eq 'msedgewebview2.exe') { [void]$pids.Add($p.ProcessId) } } } while ($pids.Count -ne $before)
$out = @{ windows = @([Ident]::Of($pids)) }
if ($Taskbar) {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  Add-Type 'using System;using System.Runtime.InteropServices;public class Tray{[DllImport("user32",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindowW(string c,string t);}'
  $bar = [Windows.Automation.AutomationElement]::FromHandle([Tray]::FindWindowW('Shell_TrayWnd', $null))
  $out.buttons = @($bar.FindAll('Descendants', (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ClassNameProperty, 'Taskbar.TaskListButtonAutomationPeer'))) |
    ForEach-Object { @{ id = $_.Current.AutomationId; name = $_.Current.Name } } | Where-Object { $_.id -match 'kuzgun|webview|msedge' -or $_.name -match 'kuzgun|webview' })
}
ConvertTo-Json -Compress -Depth 5 -InputObject $out
