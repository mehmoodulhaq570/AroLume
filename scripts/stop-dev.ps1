# Stops only the dev build of AroLume (and its vite server).
# The installed app in %LOCALAPPDATA%\AroLume is left running.
$dev = Get-Process arolume -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -and $_.Path -notlike "$env:LOCALAPPDATA\AroLume\*" }
$dev | ForEach-Object { Write-Output "Stopping dev AroLume $($_.Id) $($_.Path)"; Stop-Process -Id $_.Id -Force }

# Vite dev server on port 1420
$conn = Get-NetTCPConnection -LocalPort 1420 -State Listen -ErrorAction SilentlyContinue
$conn | ForEach-Object { Write-Output "Stopping vite $($_.OwningProcess)"; Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
