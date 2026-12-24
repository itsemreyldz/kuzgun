param([Parameter(Mandatory)][int]$RootId,[int]$IntervalMs=1000,[string]$Child="msedgewebview2.exe")
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class TreeCounters {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct Entry {
        public uint Size, Usage, Id; public UIntPtr Heap; public uint Module, Threads, Parent;
        public int Priority; public uint Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string Name;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Memory {
        public uint Size, Faults;
        public UIntPtr PeakWS, WS, Pool1, Pool2, Pool3, Pool4, Pagefile, PeakPagefile, Private, PrivateWS, SharedCommit;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct IO { public ulong R, W, Other, ReadBytes, WriteBytes, OtherBytes; }
    [DllImport("kernel32",SetLastError=true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags,uint pid);
    [DllImport("kernel32",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool Process32FirstW(IntPtr snap,ref Entry entry);
    [DllImport("kernel32",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool Process32NextW(IntPtr snap,ref Entry entry);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("psapi",SetLastError=true)] static extern bool GetProcessMemoryInfo(IntPtr process,ref Memory info,uint size);
    [DllImport("kernel32",SetLastError=true)] static extern bool GetProcessIoCounters(IntPtr process,out IO io);
    public static object[] Sample(int root, string childName) {
        var entries = new List<Entry>();
        var snap = CreateToolhelp32Snapshot(2,0);
        if(snap == new IntPtr(-1)) throw new Win32Exception();
        try {
            var e = new Entry(); e.Size=(uint)Marshal.SizeOf(typeof(Entry));
            if(!Process32FirstW(snap, ref e)) throw new Win32Exception();
            do { entries.Add(e); } while(Process32NextW(snap,ref e));
        } finally { CloseHandle(snap); }
        // Windows may recycle a parent PID while its old children are still alive.
        var born = new Dictionary<uint,DateTime>();
        using(var owner=Process.GetProcessById(root)) born[(uint)root]=owner.StartTime.ToUniversalTime();
        int previous;
        do {
            previous=born.Count;
            foreach(var e in entries) {
                if(!born.ContainsKey(e.Parent) || born.ContainsKey(e.Id)) continue;
                if(!String.Equals(e.Name,childName,StringComparison.OrdinalIgnoreCase)) continue;
                using(var child=Process.GetProcessById((int)e.Id)) {
                    var start=child.StartTime.ToUniversalTime();
                    if(start>=born[e.Parent]) born.Add(e.Id,start);
                }
            }
        } while(previous!=born.Count);
        var rows = new List<object>();
        foreach(var e in entries) if(born.ContainsKey(e.Id)) {
            using(var p=Process.GetProcessById((int)e.Id)) {
                if(p.StartTime.ToUniversalTime()!=born[e.Id]) throw new InvalidOperationException("PID changed during sampling");
                var m = new Memory(); m.Size=(uint)Marshal.SizeOf(typeof(Memory)); IO io;
                if(!GetProcessMemoryInfo(p.Handle,ref m,m.Size) || !GetProcessIoCounters(p.Handle,out io)) throw new Win32Exception();
                rows.Add(new {id=e.Id,parent=e.Parent,startMs=(born[e.Id]-born[(uint)root]).TotalMilliseconds,name=e.Name,threads=e.Threads,ws=m.WS.ToUInt64(),privateWS=m.PrivateWS.ToUInt64(),commit=m.Private.ToUInt64(),cpuMs=p.TotalProcessorTime.TotalMilliseconds,read=io.ReadBytes,write=io.WriteBytes});
            }
        }
        if(rows.Count==0) throw new ArgumentException("Root process exited");
        return rows.ToArray();
    }
}
'@
$clock=[Diagnostics.Stopwatch]::StartNew()
$a=[TreeCounters]::Sample($RootId,$Child)
Start-Sleep -Milliseconds $IntervalMs
$b=[TreeCounters]::Sample($RootId,$Child)
[pscustomobject]@{elapsedMs=$clock.Elapsed.TotalMilliseconds;logicalCpu=[Environment]::ProcessorCount;before=$a;after=$b}|ConvertTo-Json -Depth 4 -Compress
