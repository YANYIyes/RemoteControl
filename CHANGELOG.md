# Chametrol — Changelog

## v2.1 (2026-12-28)

### 改名（Renamed）
- 项目名称：**RemoteControl → Chametrol**
- Android 包名：`com.remotecontrol.app` → `com.chametrol.app`（`namespace` / `applicationId`）
- 应用名：`远程控制` → `Chametrol`；应用类 `RemoteControlApp` → `ChametrolApp`
- 主题名：`Theme.RemoteControl*` → `Theme.Chametrol*`
- 签名密钥文件：`remote-control.keystore` → `chametrol.keystore`
- 服务名（部署脚本）：`RemoteControlSrv` → `ChametrolSrv`
- 实测服务端 / APK 文件：`Chametrol-v2.1-release.apk`
- 共享首选项：`rc_settings` → `chametrol_settings`

### 电源操作彻底封堵 (2026-12-29)
- 管理员要求「电源相关都封了」：**不再有任何可执行 shutdown/reboot 的路径**
- 删除 `RC_ENABLE_POWER` 开关（`rc_upgrade.js` 里 `POWER_ENABLED = false` 常量）
- `rc_push.js`：`tickSchedules` 到点只发通知、绝不 spawn；`addSchedule` 直接回 `disabled`；删除原设定逻辑与 `spawn` 导入
- `control_server.js`：连注释掉的 `spawn('shutdown'...)` 也删除，`doShutdown`/`doReboot` 只回 disabled
- Android：关机/重启/定时关机按钮 `enabled=false` + 标题「电源操作（已停用）」，点击仅 Toast；删除 `confirmSystem`/`showScheduleDialog`/`pickScheduleTime`

### 服务端 v2.1
- `status` 指令返回 `version` / `features` / `power` 能力位（供 App 判断）
- **电源安全**：定时关机调度默认**不再执行** `shutdown`（2026-12-29 起完全无开关）
- 系统信息采集优先用轻量 `sysinfo_fast.ps1`，失败自动回退 `sysinfo.ps1`
- 新增 `file.preview`：只读预览文本（≤128KB，截断标记）与图片（≤512KB，Base64）
- 可选 TLS：设置 `RC_TLS_CERT` + `RC_TLS_KEY` 后用 `wss://` 直连；`RC_HOST` 可绑定地址
- 模块化：新增 `rc_upgrade.js`（版本号/能力/脚本选择）

### Android v2.1
- 文件浏览器：点击文件可**只读预览**（文本弹窗 / 图片缩放查看）
- 屏幕观看：新增**帧率选择**（1/3/5/10 fps）、已收帧数统计
- `WsClient` 新增 `filePreview(path)`
- 版本号：`versionCode 3 → 4`，`versionName 2.0 → 2.1`

### 构建
- Gradle 8.14.3 / AGP 8.11.0 / Kotlin 2.2.0（本机缓存版本）；release 构建经 `apksigner verify` 通过

## v2.0 (2026-08-21)
- 主动推送（CPU/进程监控/定时关机提醒）、主题配色、设置页、后台常驻
- 2026-09-30 管理员停用 `shutdown` / `reboot`（防 8/25 服务全断复发）

## v1.2 (2026-08-18)
- 首个开源版本：设备指纹鉴权 + 白名单、进程管理、系统信息、文件浏览、实时屏幕
