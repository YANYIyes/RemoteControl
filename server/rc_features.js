// Chametrol - 扩展功能模块: 系统信息 / 文件浏览 / 实时屏幕截图
// 由 control_server.js 挂接 (require + 注册 handleFeatures)
'use strict';
const { spawn, exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const { sysinfoScript } = require('./rc_upgrade.js');
const ROOT = __dirname;

// ---------- 通用: 跑命令 ----------
function run(cmd) {
  return new Promise((resolve) => {
    exec(cmd, { encoding: 'utf8', windowsHide: true }, (err, stdout, stderr) => {
      resolve({ code: err ? 1 : 0, stdout: (stdout || ''), stderr: (stderr || '') });
    });
  });
}

// ---------- 系统信息 ----------
async function systemInfo() {
  // v2.1: 优先 sysinfo_fast.ps1（WMI 轻量），字段不完整则回退 sysinfo.ps1
  const tryScript = async (sc) => {
    if (!fs.existsSync(sc)) return null;
    const r = await run('powershell -NoProfile -ExecutionPolicy Bypass -File "' + sc + '"');
    if (r.code !== 0) return null;
    try {
      const start = r.stdout.indexOf('{');
      const j = JSON.parse(r.stdout.slice(start).trim());
      // fast 版若缺关键字段（hostName/cpuName/totalMem）视为不完整
      if (!j.hostName || !j.cpuName || !j.totalMem) return null;
      return j;
    } catch (e) { return null; }
  };
  let j = await tryScript(sysinfoScript());
  if (!j) j = await tryScript(path.join(ROOT, 'sysinfo.ps1'));
  if (!j) return { error: '获取系统信息失败' };
  try {
    return {
      ok: true,
      osName: j.osName, hostName: j.hostName, cpuName: j.cpuName,
      cpuLoad: j.cpuLoad, totalMem: j.totalMem, freeMem: j.freeMem,
      upDays: j.upDays, upHours: j.upHours, upMins: j.upMins,
      upTime: { days: j.upDays, hours: j.upHours, mins: j.upMins },
      disks: (j.disks || []).map(d => ({ Drive: d.Drive, Total: d.Total, Free: d.Free }))
    };
  } catch (e) { return { error: '解析系统信息失败' }; }
}

// ---------- 文件浏览 ----------
// [2026-12-30 安全修复 P0] 目录访问边界：仅允许 RC_FILE_ROOTS 环境变量列出的根目录（默认 C:/ 全盘读取已禁止）
// 规则: 解析真实路径(realpath)后必须位于某个根内，拒绝目录穿越/符号链接逃逸
const FILE_ROOTS = (process.env.RC_FILE_ROOTS || 'C:/Users/Administrator/Desktop;C:/Users/Administrator/Documents;C:/远程控制')
  .split(';').map(s => s.trim()).filter(Boolean);
function resolveAllowedRoots() {
  return FILE_ROOTS.map(r => { try { return fs.realpathSync(path.resolve(r)).toLowerCase(); } catch (e) { return null; } }).filter(Boolean);
}
function isPathAllowed(resolved) {
  let real;
  try { real = fs.realpathSync(resolved).toLowerCase(); } catch (e) { return false; }
  return resolveAllowedRoots().some(root => real === root || real.startsWith(root + path.sep));
}
function denyIfNotAllowed(resolved) {
  if (!isPathAllowed(resolved)) {
    return { error: '路径不在允许的访问范围内 (' + FILE_ROOTS.join('; ') + ')' };
  }
  return null;
}
async function fileList(dirPath) {
  const p = dirPath || FILE_ROOTS[0] || 'C:/' ;
  let resolved;
  try {
    resolved = path.resolve(p);
    const denied = denyIfNotAllowed(resolved);
    if (denied) return denied;
    const st = fs.statSync(resolved);
    if (!st.isDirectory()) return { error: '不是目录: ' + resolved };
  } catch (e) { return { error: '无法访问: ' + p }; }
  try {
    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    const items = entries.map(d => {
      let size = 0;
      try { if (d.isFile()) size = fs.statSync(path.join(resolved, d.name)).size; } catch (e) {}
      return {
        name: d.name,
        isDir: d.isDirectory(),
        size: d.isFile() ? size : 0,
        type: d.isFile() ? 'file' : (d.isDirectory() ? 'dir' : 'other')
      };
    });
    // 目录在前, 按名称排序
    items.sort((a, b) => (b.isDir - a.isDir) || a.name.localeCompare(b.name, 'zh-CN'));
    return { ok: true, path: resolved, items };
  } catch (e) { return { error: '读取目录失败: ' + e.message }; }
}

// ---------- 文件内容预览 (v2.1) ----------
// 仅支持文本/图片只读预览，单文件上限 512KB，最多读 128KB 文本
const PREVIEW_MAX_BYTES = 512 * 1024;
const PREVIEW_TEXT_BYTES = 128 * 1024;
function filePreview(filePath) {
  if (!filePath) return { error: '缺少路径' };
  let resolved;
  try { resolved = path.resolve(filePath); } catch (e) { return { error: '非法路径' }; }
  const denied = denyIfNotAllowed(resolved);
  if (denied) return denied;
  let st;
  try { st = fs.statSync(resolved); } catch (e) { return { error: '无法访问: ' + resolved }; }
  if (!st.isFile()) return { error: '不是文件: ' + resolved };
  if (st.size > PREVIEW_MAX_BYTES) {
    return { error: '文件过大 (' + st.size + ' 字节)，仅支持 ' + PREVIEW_MAX_BYTES + ' 字节以内预览' };
  }
  const ext = path.extname(resolved).toLowerCase();
  const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'];
  try {
    const buf = fs.readFileSync(resolved);
    if (imageExts.includes(ext)) {
      const mime = ext === '.png' ? 'image/png' : (ext === '.gif' ? 'image/gif'
        : (ext === '.webp' ? 'image/webp' : (ext === '.bmp' ? 'image/bmp' : 'image/jpeg')));
      return { ok: true, path: resolved, size: st.size, kind: 'image', mime, dataBase64: buf.toString('base64') };
    }
    // 文本：截断到 128KB，丢弃无效 UTF-8
    const text = buf.slice(0, PREVIEW_TEXT_BYTES).toString('utf8').replace(/\uFFFD/g, '');
    return {
      ok: true, path: resolved, size: st.size, kind: 'text', mime: 'text/plain',
      text, truncated: st.size > PREVIEW_TEXT_BYTES
    };
  } catch (e) {
    return { error: '读取失败: ' + e.message };
  }
}

// ---------- 实时屏幕截图 ----------
// 常驻截图进程(懒启动), stdin 空行触发, stdout 收 base64
let shotProc = null;
let shotQueue = [];       // 等待接收的帧(chain 防止并发)
let busy = false;
const viewers = new Map(); // serial -> { ws, timer }

function ensureShotProc(log) {
  if (shotProc && shotProc.exitCode === null) return shotProc;
  // v2.x: 用 DXGI 高速截图 (screenshot_fast.py: 硬件捕获+并行编码+帧去重), 替代慢的 PowerShell GDI
  const script = fs.existsSync(path.join(ROOT, 'screenshot_fast.py')) ? path.join(ROOT, 'screenshot_fast.py') : path.join(ROOT, 'screenshot.ps1');
  const procPath = script.endsWith('.py');
  // v2.1: LocalSystem 服务会话里 PATH 的 python 可能是 WindowsApps 别名（启动失败），优先用真实 exe
  let pythonBin = 'python';
  if (procPath) {
    const cands = ['C:/Python312/python.exe', 'C:/Python311/python.exe', 'C:/Python310/python.exe'];
    for (const c of cands) { if (fs.existsSync(c)) { pythonBin = c; break; } }
  }
  shotProc = spawn(procPath ? pythonBin : 'powershell', procPath
      ? ['-u', script]
      : ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'inherit']
  });
  shotProc.stdin.on('error', () => {});
  // v2.1: 关键修复 —— 必须监听 error，否则 spawn 失败（ENOENT 等）会变成未捕获异常，
  //       直接打挂整个 control_server 进程（LocalSystem 服务会话里 python 别名不可用就会命中）
  shotProc.on('error', (e) => {
    if (log) log('截图进程启动失败: ' + e.message, 'ERROR');
    shotProc = null;
    viewers.forEach((v, s) => { clearInterval(v.timer); viewers.delete(s); });
  });
  shotProc.on('close', (code) => {
    if (log) log('截图进程退出: ' + code, 'WARN');
    shotProc = null;
    // 所有观看者终止
    viewers.forEach((v, s) => { clearInterval(v.timer); viewers.delete(s); });
  });
  return shotProc;
}

// 触发并返回一帧 (串行化)
function captureFrame(log) {
  return new Promise((resolve) => {
    const p = ensureShotProc(log);
    let out = '';
    const onData = (d) => {
      out += d.toString();
      const nl = out.indexOf('\n');
      if (nl >= 0) {
        const line = out.slice(0, nl).trim();
        p.stdout.removeListener('data', onData);
        if (!line) { resolve(null); return; }
        try { resolve(Buffer.from(line, 'base64')); }
        catch (e) { resolve(null); }
      }
    };
    p.stdout.on('data', onData);
    try { p.stdin.write('\n'); } catch (e) { resolve(null); }
    // 5s 超时
    setTimeout(() => { p.stdout.removeListener('data', onData); resolve(null); }, 5000);
  });
}

// 开始一个设备的实时观看: 每 intervalMs 抓一帧发给 ws
function startScreenView(ws, serial, intervalMs, log) {
  stopScreenView(serial);
  // v2.x: 支持高频 (最小 ~11ms ≈ 90fps), DXGI截图+帧去重(静止不发) 对带宽友好
  intervalMs = Math.max(11, Math.min(1000, intervalMs || 50));
  async function tick() {
    if (!ws || ws.readyState !== 1) { stopScreenView(serial); return; }
    const frame = await captureFrame(log);
    if (frame && ws.readyState === 1) {
      // 文本帧: 首0x53; 实际用二进制帧前4字节=长度? 直接用 binary + header
      // header: [0x53,0x43,0x52,0x4E] "SCRN" 4字节魔数 (可选用于标识)
      const header = Buffer.from([0x53, 0x43, 0x52, 0x4E, 0x01]);
      try { ws.send(Buffer.concat([header, frame])); } catch (e) {}
    }
  }
  // 立即抓一帧, 然后按间隔
  tick();
  const timer = setInterval(tick, intervalMs);
  viewers.set(serial, { ws, timer, intervalMs });
  return intervalMs;
}
function stopScreenView(serial) {
  const v = viewers.get(serial);
  if (v) { clearInterval(v.timer); viewers.delete(serial); }
}

// 外部关闭连接时清理
function cleanupViewer(ws) {
  viewers.forEach((v, s) => { if (v.ws === ws) { clearInterval(v.timer); viewers.delete(s); } });
}

// ---------- 主入口: 处理扩展指令 ----------
async function handleFeatures(msg, ws, serial, reply, log) {
  const type = msg.type;
  switch (type) {
    case 'system.info': {
      const info = await systemInfo();
      reply(Object.assign({ type: 'system.info', ok: !info.error }, info));
      return true;
    }
    case 'file.list': {
      const r = await fileList(msg.path);
      reply(Object.assign({ type: 'file.list' }, r));
      return true;
    }
    case 'file.preview': {
      const r = filePreview(msg.path);
      reply(Object.assign({ type: 'file.preview' }, r));
      return true;
    }
    case 'screen.start': {
      const iv = startScreenView(ws, serial, msg.fps ? Math.round(1000 / msg.fps) : 200, log);
      log('屏幕实时观看启动: ' + serial + ' (fps≈' + Math.round(1000 / iv) + ')', 'INFO');
      reply({ type: 'screen.start', ok: true, fps: Math.round(1000 / iv) });
      return true;
    }
    case 'screen.stop': {
      stopScreenView(serial);
      reply({ type: 'screen.stop', ok: true });
      return true;
    }
    default:
      return false;
  }
}

module.exports = { handleFeatures, cleanupViewer };
