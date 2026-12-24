# Stands in for another program that has registered Alt+Space.
# -Probe: only says whether the keys are free, holding nothing. Otherwise holds them until a line arrives on stdin (or 60 s).
param([switch]$Probe)
Add-Type -Namespace Kz -Name Keys -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool RegisterHotKey(System.IntPtr h, int id, uint mods, uint vk);
[DllImport("user32.dll")] public static extern bool UnregisterHotKey(System.IntPtr h, int id);
'@
$free = [Kz.Keys]::RegisterHotKey([System.IntPtr]::Zero, 1, 0x4001, 0x20)
[System.Console]::Out.WriteLine("FREE=$free")
[System.Console]::Out.Flush()
if (-not $Probe) {
    $quit = (New-Object System.IO.StreamReader([System.Console]::OpenStandardInput())).ReadLineAsync()
    [void]$quit.Wait(60000)
}
if ($free) { [void][Kz.Keys]::UnregisterHotKey([System.IntPtr]::Zero, 1) }
