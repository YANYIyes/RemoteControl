# Chametrol v2.2 - 监控采集 (UTF-8): CPU/Mem/DiskIO/NetIO/Battery/TopProcesses
# 输出单个 JSON，供 monitor.stats 高频轮询 (~1s)
$ErrorActionPreference = 'SilentlyContinue'

# --- CPU load ---
$cpuLoad = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
if (-not $cpuLoad) { $cpuLoad = 0 }

# --- Memory ---
$os = Get-CimInstance Win32_OperatingSystem
$totalMem = [long]$os.TotalVisibleMemorySize * 1KB
$freeMem  = [long]$os.FreePhysicalMemory * 1KB

# --- Uptime seconds ---
$bootRaw = $os.LastBootUpTime
if ($bootRaw -is [datetime]) { $boot = $bootRaw } else { $boot = [Management.ManagementDateTimeConverter]::ToDateTime([string]$bootRaw) }
$upSec = [int64]([DateTime]::Now - $boot).TotalSeconds

# --- Disk IO (all physical disks, 1 sample over 500ms) ---
$dio1 = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk | Where-Object { $_.Name -ne '_Total' }
Start-Sleep -Milliseconds 500
$dio2 = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk | Where-Object { $_.Name -ne '_Total' }
$diskRead  = 0; $diskWrite = 0
foreach ($d2 in $dio2) {
  $d1 = $dio1 | Where-Object { $_.Name -eq $d2.Name }
  if ($d1) {
    $diskRead  += [long](($d2.DiskReadBytesPersec  + $d1.DiskReadBytesPersec)  / 2)
    $diskWrite += [long](($d2.DiskWriteBytesPersec + $d1.DiskWriteBytesPersec) / 2)
  }
}

# --- Network IO (non-loopback interfaces) ---
$nio1 = Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface | Where-Object { $_.Name -notmatch 'Loopback|isatap|Teredo' }
Start-Sleep -Milliseconds 300
$nio2 = Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface | Where-Object { $_.Name -notmatch 'Loopback|isatap|Teredo' }
$netRx = 0; $netTx = 0
foreach ($n2 in $nio2) {
  $n1 = $nio1 | Where-Object { $_.Name -eq $n2.Name }
  if ($n1) {
    $netRx += [long](($n2.BytesReceivedPersec + $n1.BytesReceivedPersec) / 2)
    $netTx += [long](($n2.BytesSentPersec + $n1.BytesSentPersec) / 2)
  }
}

# --- Battery (laptops; null on desktops) ---
$battery = $null
$bat = Get-CimInstance Win32_Battery | Select-Object -First 1
if ($bat) {
  $status = Get-CimInstance BatteryStatus -Namespace root\wmi | Select-Object -First 1
  $battery = @{
    present        = $true
    chargePercent  = $bat.EstimatedChargeRemaining
    charging       = [bool]($status -and -not $status.Discharging)
    voltage        = if ($status) { $status.Voltage } else { $null }
    dischargeRate  = if ($status) { $status.DischargeRate } else { $null }
  }
}

# --- Top processes by CPU (top 10) ---
# WorkingSet: PerfFormattedData 无此字段，用 IDProcess 映射 Win32_Process
$wsMap = @{}
Get-CimInstance Win32_Process | ForEach-Object { $wsMap[[uint32]$_.ProcessId] = [int64]$_.WorkingSetSize }
$topProcs = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process |
  Where-Object { $_.Name -notin @('_Total','Idle') } |
  Sort-Object -Property PercentProcessorTime -Descending |
  Select-Object -First 10 |
  ForEach-Object { @{ name = [string]$_.Name; cpu = [double]$_.PercentProcessorTime; memBytes = [int64]($wsMap[[uint32]$_.IDProcess]) } }

# --- Aggregate disk space (for storage card) ---
$disks = Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
  @{ drive = $_.DeviceID; total = [long]$_.Size; free = [long]$_.FreeSpace }
}

$obj = [PSCustomObject]@{
  ok       = $true
  ts       = [long](Get-Date -UFormat %s) -replace '\..*',''
  cpuLoad  = [math]::Round([double]$cpuLoad, 1)
  memTotal = $totalMem
  memFree  = $freeMem
  upSec    = $upSec
  diskRead  = $diskRead
  diskWrite = $diskWrite
  netRx     = $netRx
  netTx     = $netTx
  battery   = $battery
  topProcs  = @($topProcs)
  disks     = @($disks)
}
ConvertTo-Json -InputObject $obj -Compress -Depth 4
