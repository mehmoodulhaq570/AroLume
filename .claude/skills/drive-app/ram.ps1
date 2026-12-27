# Private memory (MB) of every arolume process and all its children.
# usage: pwsh -File ram.ps1 [-Name arolume]
param([string]$Name = "arolume")
$all = Get-CimInstance Win32_Process
$roots = $all | Where-Object { $_.Name -eq "$Name.exe" }
if (-not $roots) { Write-Output "no $Name.exe running"; exit 1 }
$ids = [System.Collections.Generic.HashSet[uint32]]::new()
$queue = [System.Collections.Generic.Queue[uint32]]::new()
$roots | ForEach-Object { $queue.Enqueue($_.ProcessId) }
while ($queue.Count) {
  $id = $queue.Dequeue()
  if ($ids.Add($id)) { $all | Where-Object { $_.ParentProcessId -eq $id } | ForEach-Object { $queue.Enqueue($_.ProcessId) } }
}
$rows = $all | Where-Object { $ids.Contains($_.ProcessId) } | Group-Object Name | ForEach-Object {
  [pscustomobject]@{ Process = $_.Name; Count = $_.Count; MB = [math]::Round((($_.Group | Measure-Object PrivatePageCount -Sum).Sum) / 1MB) }
} | Sort-Object MB -Descending
$rows | Format-Table -AutoSize
"Total: {0} MB" -f ($rows | Measure-Object MB -Sum).Sum
