$ErrorActionPreference = 'SilentlyContinue'
# [2026-12-30 安全修复 P2] 命令行脱敏: 默认不再返回完整 CommandLine，
# 只保留首段可执行名，避免 API Key / Token / 连接串等敏感参数泄露。
# 输出: JSON 数组 [{ProcessId, Name, CMD(脱敏)}]
$rows = @()
Get-CimInstance Win32_Process | ForEach-Object {
  $cmd = ''
  if ($_.CommandLine) {
    $first = ($_.CommandLine -split ' ')[0]
    if ($_.CommandLine.Length -gt 120) { $cmd = $first + ' ...(truncated)' } else { $cmd = $first }
  }
  $rows += @{ ProcessId = [int]$_.ProcessId; Name = [string]$_.Name; CMD = [string]$cmd }
}
ConvertTo-Json -InputObject $rows -Compress -Depth 3
