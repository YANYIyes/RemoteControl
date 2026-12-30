# -*- coding: utf-8 -*-
# 查询 niyaya 账户信息(不改动, 只查), 用于确认登录显示名改动点
import subprocess, sys
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

ps = r'''
$u = Get-CimInstance Win32_UserAccount | Where-Object { $_.Name -eq 'niyaya' }
$u | Select Name, FullName, SID, Disabled, LocalAccount | Format-List | Out-String
Write-Output "---注册表 ProfileList---"
$reg = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList"
$sid = $u.SID
if ($sid) {
    $p = Get-ItemProperty "$reg\$sid" -ErrorAction SilentlyContinue
    $p | Select ProfileImagePath, ProfileGuid, State | Format-List | Out-String
}
'''
out = subprocess.run(["powershell", "-NoProfile", "-Command", ps],
                     capture_output=True, text=True, encoding="utf-8", errors="replace")
print(out.stdout)
if out.stderr:
    print("STDERR:", out.stderr)