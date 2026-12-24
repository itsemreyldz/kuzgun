# Share of the graphics card one KUZGUN copy and its engine use, in percent, averaged over a few readings.
# Read through CIM, whose names are the same in every language of Windows.
param([Parameter(Mandatory)][string]$Ids, [int]$Readings = 3)
$wanted = $Ids.Split(',')
$total = 0
for ($i = 0; $i -lt $Readings; $i++) {
  $rows = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -ErrorAction Stop
  foreach ($r in $rows) { if ($r.Name -match '^pid_(\d+)_.*engtype_3D' -and $wanted -contains $Matches[1]) { $total += $r.UtilizationPercentage } }
}
[math]::Round($total / $Readings, 1)
