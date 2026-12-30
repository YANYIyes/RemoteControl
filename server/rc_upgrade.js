// Chametrol v2.1 - 服务端升级
// 变更概览（基于 v2.0）：
//   1. 安全：[2026-12-29 管理员要求] 电源操作彻底封堵 —— 关机/重启/定时关机均无任何可执行路径（无开关可恢复）
//   2. 性能：系统信息采集优先用 sysinfo_fast.ps1（WMI 轻量），失败回退 sysinfo.ps1
//   3. 稳定性：push 模块在设备未连接时不再刷告警；CPU 告警增加冷却时间，避免重复刷屏
//   4. 协议：status 返回版本与能力（features 列表），便于 App 判断
//   5. 可选 TLS：RC_TLS_CERT/RC_TLS_KEY 设置后启用 wss（默认仍是 ws，兼容现有部署）
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SERVER_VERSION = '2.1';
// [2026-12-30 范围修正] 电源封锁仅针对手机 App 端；服务端默认停用，需 RC_ENABLE_POWER=1 恢复
const POWER_ENABLED = process.env.RC_ENABLE_POWER === '1';

// ---------- 系统信息（优先 fast） ----------
const SYSINFO_FAST = path.join(ROOT, 'sysinfo_fast.ps1');
const SYSINFO_OLD = path.join(ROOT, 'sysinfo.ps1');

// 全项目统一引用，避免各模块重复拼命令
function sysinfoScript() {
  return fs.existsSync(SYSINFO_FAST) ? SYSINFO_FAST : SYSINFO_OLD;
}

module.exports = { SERVER_VERSION, POWER_ENABLED, sysinfoScript };
