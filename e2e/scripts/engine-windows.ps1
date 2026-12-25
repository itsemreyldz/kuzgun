# Visible top-level windows of one KUZGUN copy and of the engine processes under it.
param([int]$ProcessId)
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class P { [StructLayout(LayoutKind.Sequential)] public struct R { public int L,T,Ri,B; } delegate bool E(IntPtr h, IntPtr l);
[DllImport("user32.dll")] static extern bool EnumWindows(E e, IntPtr l); [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, E e, IntPtr l); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r); [DllImport("user32.dll")] static extern int GetClassName(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
public static List<string> All(HashSet<uint> ids) { var o = new List<string>(); EnumWindows((h,l)=>{ uint p; GetWindowThreadProcessId(h, out p); if(!ids.Contains(p)||!IsWindowVisible(h)) return true; R r; GetWindowRect(h,out r); var c=new StringBuilder(99); GetClassName(h,c,99); var t=new StringBuilder(99); GetWindowText(h,t,99); o.Add(p+" "+c+" ["+t+"] "+r.L+","+r.T+" "+(r.Ri-r.L)+"x"+(r.B-r.T)+(h==GetForegroundWindow()?" front":"")); return true; }, IntPtr.Zero); return o; } }
"@
$all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId; $ids = New-Object 'System.Collections.Generic.HashSet[uint32]'; [void]$ids.Add($ProcessId)
do { $n = $ids.Count; foreach ($p in $all) { if ($ids.Contains($p.ParentProcessId)) { [void]$ids.Add($p.ProcessId) } } } while ($ids.Count -gt $n)
[P]::All($ids)
