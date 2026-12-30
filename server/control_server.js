/**
 * Chametrol Server v2.1 (Chametrol 服务端)
 * -------------------------------------------------
 * 功能：
 *   - 通过 WebSocket 接收 Android APK 的连接
 *   - 设备鉴权：来源访问 = 设备序列号指纹 + 服务端白名单
 *   - 设备初次授权：终端确认（可 --approve/--reject 自动授权）
 *   - 操作：关机 / 重启 / 列出进程 / 杀进程 / 系统信息 / 文件浏览 / 屏幕截图
 *   - 主动推送：CPU 告警 / 进程消失告警 / 定时关机提醒（v2.0 新增，无 QQ 依赖）
 *   - 定时关机调度：App 下发 HH:MM(每天) 或 ISO(一次性)，服务端到点执行
 *
 * 安全边界：APK 不内置任何凭据；不在白名单的设备一律拒绝。
 * 部署：本机运行 node control_server.js
 */
const WebSocket = require('ws');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const { SERVER_VERSION, POWER_ENABLED, sysinfoScript } = require('./rc_upgrade.js');
const { handleFeatures, cleanupViewer } = require('./rc_features.js');
const push = require('./rc_push.js');
const v22 = require('./rc_v22.js');
const crypto = require('crypto');

// ---------- 配置 ----------
const ROOT = __dirname;
const PORT = Number(process.env.RC_PORT || 8899);
const HOST = process.env.RC_HOST || '0.0.0.0';
const TLS_CERT = process.env.RC_TLS_CERT || '';
const TLS_KEY = process.env.RC_TLS_KEY || '';
const WHITELIST_FILE = path.join(ROOT, 'whitelist.json');
const LOG_FILE = path.join(ROOT, 'control.log');
const MAX_LOG_BYTES = 2 * 1024 * 1024; // 2MB 轮转

// [v2.2 安全] 连接与消息限制
const MAX_CONNECTIONS = Number(process.env.RC_MAX_CONN || 10);
const WS_MAX_PAYLOAD = 64 * 1024 * 1024; // 64MB (容纳分块上传 base64)
const MSG_MAX_TEXT = 64 * 1024 * 1024;   // 单条消息文本上限
const HELLO_TIMEOUT_MS = 15000;          // 15s 内未完成 hello 则断开
const CHALLENGE_TTL_MS = 60 * 1000;      // 挑战有效期 60s
const pendingChallenges = new Map();     // serial -> { challenge, expires }

// ---------- 工具 ----------
function ts() { return new Date().toISOString().replace('T', ' ').replace('Z', ''); }
function log(msg, level = 'INFO') {
  const line = `[${ts()}] [${level}] ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
    rotateLog();
  } catch (e) { /* 忽略日志写入错误 */ }
}
function rotateLog() {
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > MAX_LOG_BYTES) {
      fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    }
  } catch (e) {}
}

// ---------- 白名单 ----------
function readWlFile() {
  let s = fs.readFileSync(WHITELIST_FILE, 'utf8');
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  return s;
}
function loadWhitelist() {
  try {
    if (fs.existsSync(WHITELIST_FILE)) {
      const data = JSON.parse(readWlFile());
      if (data && typeof data === 'object' && data.devices) return data;
    }
  } catch (e) { log('白名单解析失败: ' + e.message, 'ERROR'); }
  return { devices: {}, defaultAllow: false };
}
function saveWhitelist(wl) {
  fs.writeFileSync(WHITELIST_FILE, JSON.stringify(wl, null, 2), 'utf8');
}
let wl = loadWhitelist();

function isAllowed(serial) {
  // 每次重读磁盘, 使外部修改即时生效
  try {
    const fresh = JSON.parse(readWlFile());
    const d = fresh.devices ? fresh.devices[serial] : undefined;
    return !!(d && d.allow === true);
  } catch (e) {
    const d = wl.devices[serial];
    return !!(d && d.allow === true);
  }
}
const pendingAuth = {}; // serial -> { info, timer }

// [v2.2] 设备公钥验证
function getWlEntry(serial) {
  try {
    const fresh = JSON.parse(readWlFile());
    return fresh.devices ? fresh.devices[serial] : undefined;
  } catch (e) { return wl.devices ? wl.devices[serial] : undefined; }
}
function verifySignature(publicKeyPem, challenge, sigHex) {
  try {
    const keyObj = crypto.createPublicKey(publicKeyPem);
    return crypto.verify(null, Buffer.from(challenge, 'utf8'), keyObj, Buffer.from(sigHex, 'hex'));
  } catch (e) {
    log('验签异常: ' + e.message, 'ERROR');
    return false;
  }
}

// ---------- 系统操作 ----------
function run(cmd) {
  return new Promise((resolve) => {
    exec(cmd, { encoding: 'utf8', windowsHide: true }, (err, stdout, stderr) => {
      resolve({ code: err ? 1 : 0, stdout: (stdout || '').trim(), stderr: (stderr || '').trim() });
    });
  });
}
async function listProcesses(search) {
  const r = await run('powershell -NoProfile -ExecutionPolicy Bypass -File "' + path.join(ROOT, 'listproc.ps1') + '"');
  if (r.code !== 0) return { error: r.stderr || '获取进程失败' };
  try {
    let arr = JSON.parse(r.stdout);
    if (!Array.isArray(arr)) arr = [arr];
    const list = arr.map(p => ({ pid: p.ProcessId, name: p.Name, cmd: p.CMD || '' }))
      .filter(p => p.pid != null);
    const result = search ? list.filter(p => (p.name + ' ' + p.cmd).toLowerCase().includes(search.toLowerCase())) : list;
    return { processes: result.slice(0, 500) };
  } catch (e) { return { error: '进程解析失败: ' + e.message }; }
}
// [2026-12-30 安全修复 P0] PID 严格校验 + execFile 无 shell，杜绝命令注入
const { execFile } = require('child_process');
async function killProcess(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0 || n > 4294967295 || String(n) !== String(pid).trim()) {
    return { error: '非法 PID: 必须是正整数' };
  }
  const r = await new Promise((resolve) => {
    execFile('taskkill', ['/PID', String(n), '/F'], { windowsHide: true }, (err, stdout, stderr) => {
      resolve({ code: err ? 1 : 0, stdout: (stdout || ''), stderr: (stderr || '') });
    });
  });
  if (r.code === 0) return { ok: true };
  return { error: '未能终止进程 PID=' + n + ' (可能不存在或无权限)' };
}
// [2026-12-30 范围修正] 电源封锁仅针对手机 App 端；服务端保留调度实现但默认 disabled，需 RC_ENABLE_POWER=1 才恢复
async function doShutdown(reason) {
  if (!POWER_ENABLED) {
    log('收到 shutdown 请求，但服务端电源功能默认停用 (RC_ENABLE_POWER!=1): ' + (reason || ''), 'WARN');
    return { ok: false, disabled: true, message: '关机功能默认停用 (服务端未启用电源功能)' };
  }
  log('执行 shutdown: ' + (reason || ''), 'WARN');
  exec('shutdown /s /t 10 /c "Chametrol: ' + String(reason || '关机').replace(/"/g, '') + '"', { windowsHide: true });
  return { ok: true, message: '10 秒后关机' };
}
// [DISABLED 2026-09-30 / 2026-12-29 彻底封堵] 重启功能已被管理员停用（8/25 服务全断的真凶）
async function doReboot(reason) {
  if (!POWER_ENABLED) {
    log('收到 reboot 请求，但服务端电源功能默认停用 (RC_ENABLE_POWER!=1): ' + (reason || ''), 'WARN');
    return { ok: false, disabled: true, message: '重启功能默认停用 (服务端未启用电源功能)' };
  }
  log('执行 reboot: ' + (reason || ''), 'WARN');
  exec('shutdown /r /t 10 /c "Chametrol: ' + String(reason || '重启').replace(/"/g, '') + '"', { windowsHide: true });
  return { ok: true, message: '10 秒后重启' };
}

// ---------- 授权 ----------
function notifyPendingAuth(serial, info) {
  console.log('');
  console.log('==============================================');
  console.log('  🆕 设备绑定请求');
  console.log('  序列号: ' + serial);
  console.log('  设备名: ' + (info.name || '未知'));
  console.log('  型号:   ' + (info.model || '未知'));
  console.log('  在终端输入: 允许' + serial + '  或  拒绝' + serial);
  console.log('  或用: node control_server.js --approve ' + serial);
  console.log('==============================================');
}
function approveDevice(serial, info) {
  wl.devices[serial] = { serial, name: info && info.name, model: info && info.model, allow: true, addedAt: ts() };
  saveWhitelist(wl);
  delete pendingAuth[serial];
  log('设备已绑定并允许: ' + serial);
}
function rejectDevice(serial) {
  if (wl.devices[serial]) { wl.devices[serial].allow = false; }
  saveWhitelist(wl);
  delete pendingAuth[serial];
  log('设备已拒绝: ' + serial);
}

// ---------- 终端命令线程 ----------
function startStdin() {
  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
  rl.on('line', (line) => {
    line = line.trim();
    if (!line) return;
    const mAllow = line.match(/^允许\s*([A-Za-z0-9\-_:]+)$/i) || line.match(/^allow\s+([A-Za-z0-9\-_:]+)$/i);
    const mReject = line.match(/^拒绝\s*([A-Za-z0-9\-_:]+)$/i) || line.match(/^reject\s+([A-Za-z0-9\-_:]+)$/i);
    if (mAllow) {
      const info = (pendingAuth[mAllow[1]] && pendingAuth[mAllow[1]].info) || {};
      approveDevice(mAllow[1], info);
      console.log('已允许设备: ' + mAllow[1]);
    } else if (mReject) {
      rejectDevice(mReject[1]);
      console.log('已拒绝设备: ' + mReject[1]);
    } else if (/^list$/i.test(line)) {
      console.log('已绑定设备:', Object.entries(wl.devices).map(([k, v]) => k + (v.allow ? '(允许)' : '(拒绝)')).join(', ') || '无');
    } else {
      console.log('可用命令: 允许<序列号> / 拒绝<序列号> / list');
    }
  });
}

// ---------- 心跳/在线 ----------
function deviceHeartbeat(serial) {
  if (wl.devices[serial]) { wl.devices[serial].lastSeen = ts(); saveWhitelist(wl); }
}

// ---------- 消息分发 ----------
async function handleMessage(ws, msgText, serial) {
  let msg;
  try { msg = JSON.parse(msgText); } catch (e) { return ws.send(JSON.stringify({ type: 'error', error: '非法JSON' })); }
  const reqSeq = msg.seq;
  const reply = (obj) => { try { if (reqSeq !== undefined && reqSeq !== null) obj.seq = reqSeq; ws.send(JSON.stringify(obj)); } catch(e){} };
  // [v2.2] 先尝试扩展功能, 未命中再走原有指令集
  if (await v22.handleExtended(msg, reply)) return;
  switch (msg.type) {
    case 'ping':
      deviceHeartbeat(serial);
      reply({ type: 'pong', time: ts() });
      break;
    case 'process.list':
      listProcesses(msg.search).then(r => reply({ type: 'process.list', ...r }));
      break;
    case 'process.kill':
      killProcess(msg.pid).then(r => reply({ type: 'process.kill', pid: msg.pid, ...r }));
      break;
    // [DISABLED 2026-09-30] 重启指令已停用：不再执行，仅回执“功能已停用”
    case 'reboot':
      doReboot('App reboot 请求').then(r => reply({ type: 'reboot', ...r, serial }));
      break;
    // [DISABLED 2026-09-30] 关机指令已停用：不再执行，仅回执“功能已停用”
    case 'shutdown':
      doShutdown('App shutdown 请求').then(r => reply({ type: 'shutdown', ...r, serial }));
      break;
    case 'status':
      reply({
        type: 'status', ok: true, server: 'Chametrol Server v' + SERVER_VERSION,
        version: SERVER_VERSION,
        features: ['process.list', 'process.kill', 'system.info', 'file.list',
                   'file.preview', 'screen.start', 'screen.stop', 'push.*',
                   'power.server_optional'].concat(POWER_ENABLED ? ['power.exec'] : ['power.disabled']),
        power: POWER_ENABLED, device: serial, time: ts()
      });
      break;
    // ---------- v2.0 推送/监控 指令 ----------
    case 'push.setConfig': {
      const ok = push.setConfig(serial, msg.config);
      reply({ type: 'push.setConfig', ok, config: push.getConfig(serial) });
      break;
    }
    case 'push.getConfig': {
      reply({ type: 'push.getConfig', ok: true, config: push.getConfig(serial) });
      break;
    }
    case 'push.addSchedule': {
      const r = push.addSchedule(serial, msg.time);
      reply({ type: 'push.addSchedule', ...r, schedules: push.listSchedules(serial) });
      break;
    }
    case 'push.listSchedules': {
      reply({ type: 'push.listSchedules', ok: true, schedules: push.listSchedules(serial) });
      break;
    }
    case 'push.cancelSchedule': {
      const r = push.cancelSchedule(serial);
      reply({ type: 'push.cancelSchedule', ...r, schedules: push.listSchedules(serial) });
      break;
    }
    case 'push.startSysInfo': {
      // v2.0: 系统信息实时推送 (每秒) —— App 打开系统信息页时调用
      const r = push.startSysInfoPush(serial);
      reply({ type: 'push.startSysInfo', ...r });
      break;
    }
    case 'push.stopSysInfo': {
      const r = push.stopSysInfoPush(serial);
      reply({ type: 'push.stopSysInfo', ...r });
      break;
    }
    default:
      // 扩展功能模块 (系统信息/文件浏览/屏幕截图)
      handleFeatures(msg, ws, serial, reply, log).then(handled => {
        if (!handled) reply({ type: 'error', error: '未知指令: ' + msg.type });
      });
  }
}

// ---------- 主程序授权入口 ----------
const aa = process.argv.slice(2);
if (aa[0] === '--approve' && aa[1]) { approveDevice(aa[1], {}); process.exit(0); }
if (aa[0] === '--reject' && aa[1]) { rejectDevice(aa[1]); process.exit(0); }

// ---------- 启动 ----------
log('Chametrol 服务端 v' + SERVER_VERSION + ' 启动，端口 ' + PORT + ' (power=' + (POWER_ENABLED ? 'enabled' : 'disabled') + ')');
log('白名单设备: ' + (Object.keys(wl.devices).length || 0) + ' 台', 'INFO');
startStdin();

let wss;
if (TLS_CERT && TLS_KEY && fs.existsSync(TLS_CERT) && fs.existsSync(TLS_KEY)) {
  const https = require('https');
  const httpsServer = https.createServer({
    cert: fs.readFileSync(TLS_CERT),
    key: fs.readFileSync(TLS_KEY)
  });
  wss = new WebSocket.Server({ server: httpsServer, maxPayload: WS_MAX_PAYLOAD });
  httpsServer.listen(PORT, HOST, () => log('WSS (TLS) 监听 ' + HOST + ':' + PORT));
} else {
  wss = new WebSocket.Server({ port: PORT, host: HOST, maxPayload: WS_MAX_PAYLOAD });
  wss.on('listening', () => log('WebSocket 监听 ' + HOST + ':' + PORT));
}
wss.on('connection', (ws, req) => {
  const remote = req.socket.remoteAddress + ':' + req.socket.remotePort;
  // [v2.2] 连接数限制
  if (wss.clients.size > MAX_CONNECTIONS) {
    log('连接被拒 (超过上限 ' + MAX_CONNECTIONS + '): ' + remote, 'WARN');
    try { ws.send(JSON.stringify({ type: 'error', error: '服务器连接数已达上限' })); } catch (e) {}
    setTimeout(() => { try { ws.close(); } catch (e) {} }, 100);
    return;
  }
  log('收到连接: ' + remote);

  let authed = false;
  let serial = null;

  // [v2.2] hello 超时: 15s 内未完成鉴权则断开
  const helloTimer = setTimeout(() => {
    if (!authed) {
      log('连接超时未鉴权, 断开: ' + remote, 'WARN');
      try { ws.close(); } catch (e) {}
    }
  }, HELLO_TIMEOUT_MS);

  ws.on('message', (data) => {
    let text = data.toString('utf8');
    let msg;
    try { msg = JSON.parse(text); } catch (e) { return ws.send(JSON.stringify({ type: 'error', error: '非法JSON' })); }

    // 握手鉴权
    if (!authed) {
      if (msg.type === 'hello') {
        serial = String(msg.serial || '').trim();
        if (!serial) return ws.send(JSON.stringify({ type: 'auth', ok: false, error: '缺少设备序列号' }));
        // [v2.2] 设备公钥验证 (可选升级): 白名单里存了 publicKey 的设备必须签名验证
        const wlEntry = getWlEntry(serial);
        const needChallenge = !!(wlEntry && wlEntry.publicKey);
        if (needChallenge && !msg.sig) {
          // 下发挑战, 等 signed hello
          const challenge = crypto.randomBytes(16).toString('hex');
          pendingChallenges.set(serial, { challenge, expires: Date.now() + CHALLENGE_TTL_MS });
          ws.send(JSON.stringify({ type: 'auth_challenge', challenge, method: 'ed25519' }));
          return;
        }
        if (needChallenge && msg.sig) {
          // 验签
          const ch = pendingChallenges.get(serial);
          pendingChallenges.delete(serial);
          if (!ch || Date.now() > ch.expires) {
            return ws.send(JSON.stringify({ type: 'auth', ok: false, error: '挑战已过期, 重连重试' }));
          }
          if (!verifySignature(wlEntry.publicKey, ch.challenge, msg.sig)) {
            log('签名验证失败: ' + serial + ' from ' + remote, 'WARN');
            return ws.send(JSON.stringify({ type: 'auth', ok: false, error: '签名验证失败' }));
          }
          log('设备签名验证通过: ' + serial);
        }
        if (isAllowed(serial)) {
          authed = true;
          deviceHeartbeat(serial);
          push.registerDevice(serial, ws);
          log('设备鉴权通过: ' + serial);
          try { clearTimeout(helloTimer); } catch (e) {}
          ws.send(JSON.stringify({ type: 'auth', ok: true, device: serial, version: SERVER_VERSION }));
        } else {
          const info = { name: msg.deviceName, model: msg.deviceModel, serial };
          if (!pendingAuth[serial]) {
            pendingAuth[serial] = { info };
            notifyPendingAuth(serial, info);
          }
          ws.send(JSON.stringify({ type: 'auth', ok: false, pending: true, error: '设备未绑定, 等待服务端授权' }));
          setTimeout(() => { if (!isAllowed(serial)) { try { ws.close(); } catch(e){} } }, 30000);
        }
      } else {
        ws.send(JSON.stringify({ type: 'error', error: '请先完成设备鉴权(hello)' }));
      }
      return;
    }

    // [v2.2] 消息大小限制
    if (text.length > MSG_MAX_TEXT) {
      return ws.send(JSON.stringify({ type: 'error', error: '消息过大' }));
    }

    handleMessage(ws, text, serial).catch(e => {
      log('handleMessage 异常: ' + e.message, 'ERROR');
      try { ws.send(JSON.stringify({ type: 'error', error: '服务器内部错误' })); } catch (e2) {}
    });
  });

  ws.on('error', (e) => log('连接错误: ' + e.message, 'WARN'));
  ws.on('close', () => {
    try { clearTimeout(helloTimer); } catch (e) {}
    cleanupViewer(ws);
    push.unregisterDevice(ws);
    log('连接关闭: ' + remote + (serial ? ' (设备 ' + serial + ')' : ''));
  });
});

// 启动推送巡检 (v2.0)
push.start(log);

// 优雅退出
process.on('SIGINT', () => { log('服务端停止'); push.stop(); process.exit(0); });