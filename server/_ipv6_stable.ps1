# 查本机公网 IPv6, 挑出"长时效(稳定)"的那个
# 稳定 = 全局地址(Global) 且 基于 DHCP/Stateful/Manual(非临时隐私地址)
# 临时地址(Temporary)会变, 跳过
$ErrorActionPreference = 'Continue'

Write-Output "=== 本机所有 全局(非fe80) IPv6 地址 ==="
$addrs = Get-NetIPAddress -AddressFamily IPv6 | Where-Object { -not $_.IPAddress.StartsWith('fe80:') -and -not $_.IPAddress.StartsWith('::') }
foreach ($a in $addrs) {
    Write-Output ("IP: " + $a.IPAddress + "  PrefixOrigin=" + $a.PrefixOrigin + "  SuffixOrigin=" + $a.SuffixOrigin + "  State=" + $a.AddressState + "  Alias=" + $a.InterfaceAlias + "  SkipAsSource=" + $a.SkipAsSource)
}

Write-Output ""
Write-Output "=== 判定: 稳定(长时效)的地址 = 非Temporary, 通常 PrefixOrigin in (Dhcp, Manual), 且有效时间长 ==="
foreach ($a in $addrs) {
    # SuffixOrigin != Temporary 说明不是会变的隐私地址
    if ($a.SuffixOrigin -ne 'Temporary' -and $a.PrefixOrigin -in @('Dhcp','Manual','RouterAdvertisement')) {
        Write-Output ("[STABLE] " + $a.IPAddress + " (" + $a.PrefixOrigin + "/" + $a.SuffixOrigin + ") " + $a.InterfaceAlias)
    }
}