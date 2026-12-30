// Chametrol v2.2 - 扩展功能模块
// 功能: monitor.stats / net.speedtest / app.launch / clip.set / file.upload / file.download
// 由 control_server.js 的 handleMessage 调用
'use strict';
const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');
const os = require('os');

const ROOT = __dirname;

// ---------- 配置 ----------
// 可启动的应用白名单 (RC_APP_WHITELIST, 分号分隔的 名称=路径 对; 空则禁用 app.launch)
const APP_WHITELIST_RAW = process.env.RC_APP_WHITELIST || '';
const UPLOAD_DIR = path.join(ROOT, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) { try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (e) {} }

const UPLOAD_MAX_BYTES = 50 * 1024 * 1024;   // 50MB
const DOWNLOAD_MAX_BYTES = 200 * 1024 * 1024; // 200MB
const SPEEDTEST_SECONDS = Number(process.env.RC_SPEEDTEST_SECONDS || 5);

// ---------- 监控统计 ----------
async function monitorStats() {
  return new Promise((resolve) => {
    const script = path.join(ROOT, 'monitor_stats.ps1');
    if (!fs.existsSync(script)) return resolve({ error: 'monitor_stats.ps1 不存在' });
    exec(`powershell -NoProfile -ExecutionPolicy Bypass -File "${script}"`,
      { encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err && !stdout) return resolve({ error: '采集失败: ' + err.message });
        try {
          const start = stdout.indexOf('{');
          const j = JSON.parse(stdout.slice(start).trim());
          resolve(j);
        } catch (e) { resolve({ error: '解析失败: ' + e.message }); }
      });
  });
}

// ---------- 网络测速 (下载 + 上传) ----------
async function speedTest() {
  // 用 Node 自带 http(s) 下载测速; 上传用 httpbin 风格 echo
  const http = require('http');
  const https = require('https');

  function timedDownload(url, maxMs) {
    return new Promise((resolve) => {
      const mod = url.startsWith('https') ? https : http;
      const started = Date.now();
      let bytes = 0;
      let done = false;
      const finish = (r) => { if (!done) { done = true; resolve(r); } };
      const req = mod.get(url, { timeout: maxMs }, (res) => {
        res.on('data', (c) => { bytes += c.length; });
        res.on('end', () => {
          const secs = (Date.now() - started) / 1000;
          finish({ bytes, secs, mbps: +(bytes * 8 / 1e6 / Math.max(secs, 0.001)).toFixed(2) });
        });
        res.on('error', () => finish({ bytes, secs: (Date.now()-started)/1000, mbps: 0, error: '下载中断' }));
      });
      req.on('timeout', () => { req.destroy(); const secs=(Date.now()-started)/1000; finish({ bytes, secs, mbps: +(bytes*8/1e6/Math.max(secs,0.001)).toFixed(2), partial: true }); });
      req.on('error', () => finish({ bytes: 0, secs: 0, mbps: 0, error: '连接失败' }));
      // 硬性兑底: maxMs+3s 后强制返回 (Node https timeout 只在 socket 空闲时触发)
      setTimeout(() => { try { req.destroy(); } catch(e){} finish({ bytes, secs: (Date.now()-started)/1000, mbps: +(bytes*8/1e6/Math.max((Date.now()-started)/1000,0.001)).toFixed(2), partial: true }); }, maxMs + 3000);
    });
  }

  function timedUpload(maxMs) {
    return new Promise((resolve) => {
      const started = Date.now();
      const chunk = Buffer.alloc(256 * 1024, 0x61);
      let sent = 0;
      let done = false;
      const finish = (r) => { if (!done) { done = true; try { req.destroy(); } catch(e){} resolve(r); } };
      const opts = {
        hostname: 'httpbin.org', port: 443, path: '/post', method: 'POST',
        timeout: maxMs, headers: { 'Content-Length': String(chunk.length * 64) }
      };
      let req;
      try {
        req = https.request(opts, (res) => {
          res.resume();
          res.on('end', () => {
            const secs = (Date.now() - started) / 1000;
            finish({ bytes: sent, secs, mbps: +(sent * 8 / 1e6 / Math.max(secs, 0.001)).toFixed(2) });
          });
        });
      } catch (e) { return finish({ bytes: 0, secs: 0, mbps: 0, error: '连接失败' }); }
      req.on('error', () => finish({ bytes: sent, secs: (Date.now()-started)/1000, mbps: 0, error: '上传失败/不可达' }));
      const iv = setInterval(() => {
        if (done) { clearInterval(iv); return; }
        if (sent >= chunk.length * 64 || Date.now() - started > maxMs) {
          clearInterval(iv); try { req.end(); } catch(e){}
          // end 后 2s 内未响应则强制结束
          setTimeout(() => finish({ bytes: sent, secs: (Date.now()-started)/1000, mbps: +(sent*8/1e6/Math.max((Date.now()-started)/1000,0.001)).toFixed(2), partial: true }), 2000);
          return;
        }
        try { req.write(chunk); sent += chunk.length; } catch (e) { clearInterval(iv); }
      }, 30);
    });
  }

  const down = await timedDownload('https://speed.cloudflare.com/__down?bytes=25000000', SPEEDTEST_SECONDS * 1000);
  const up = await timedUpload(SPEEDTEST_SECONDS * 1000);
  return {
    ok: true,
    download: down, upload: up,
    note: '速度基于 Cloudflare 测速节点'
  };
}

// ---------- 应用启动 ----------
async function launchApp(name) {
  if (!APP_WHITELIST_RAW.trim()) {
    return { ok: false, error: 'app.launch 未启用 (需设置 RC_APP_WHITELIST 环境变量)' };
  }
  const apps = {};
  APP_WHITELIST_RAW.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx > 0) apps[pair.slice(0, idx).trim().toLowerCase()] = pair.slice(idx + 1).trim();
  });
  const target = apps[String(name || '').toLowerCase()];
  if (!target) {
    return { ok: false, error: '应用不在白名单: ' + name, available: Object.keys(apps) };
  }
  if (!fs.existsSync(target)) {
    return { ok: false, error: '可执行文件不存在: ' + target };
  }
  return new Promise((resolve) => {
    const child = spawn(target, [], { detached: true, windowsHide: false, stdio: 'ignore' });
    child.on('error', (e) => resolve({ ok: false, error: '启动失败: ' + e.message }));
    child.unref();
    // 给 300ms 检查是否秒退
    setTimeout(() => {
      try {
        const alive = child.exitCode === null && child.pid;
        resolve({ ok: true, pid: child.pid, running: !!alive });
      } catch (e) { resolve({ ok: true, pid: child.pid }); }
    }, 300);
  });
}

// ---------- 剪贴板 (手机 → PC) ----------
async function setClipboard(text) {
  if (typeof text !== 'string') return { ok: false, error: 'clip.set 需要字符串 text' };
  if (text.length > 512 * 1024) return { ok: false, error: '剪贴板内容过大 (>512KB)' };
  const tmp = path.join(ROOT, '_clip_tmp.txt');
  try { fs.writeFileSync(tmp, text, 'utf8'); } catch (e) { return { ok: false, error: '写临时文件失败' }; }
  return new Promise((resolve) => {
    exec(`powershell -NoProfile -Command "Get-Content -Raw -Encoding UTF8 '${tmp.replace(/'/g, "''")}' | Set-Clipboard"`,
      { windowsHide: true, timeout: 10000 },
      (err) => {
        try { fs.unlinkSync(tmp); } catch (e) {}
        resolve(err ? { ok: false, error: '设置剪贴板失败: ' + err.message } : { ok: true, length: text.length });
      });
  });
}

// ---------- 文件上传 (手机 → PC) ----------
// base64 分块: 第一块带 {name, total}，后续只带 {data}
const uploadSessions = new Map(); // uploadId -> { file, bytes, total, chunks }
function uploadChunk(msg) {
  if (!msg.uploadId || typeof msg.uploadId !== 'string') return { error: '缺少 uploadId' };
  if (!msg.data || typeof msg.data !== 'string') return { error: '缺少 data (base64)' };
  let sess = uploadSessions.get(msg.uploadId);
  if (!sess) {
    // 新会话
    if (!msg.name || typeof msg.name !== 'string') return { error: '首块需带 name' };
    const safe = path.basename(msg.name).replace(/[\\/:*?"<>|]/g, '_');
    if (!safe || safe === '.' || safe === '..') return { error: '非法文件名' };
    const total = Number(msg.total || 0);
    if (!Number.isFinite(total) || total <= 0 || total > UPLOAD_MAX_BYTES) {
      return { error: '非法 total (1..50MB)' };
    }
    const file = path.join(UPLOAD_DIR, Date.now() + '_' + safe);
    sess = { file, bytes: 0, total, chunks: 0, name: safe };
    uploadSessions.set(msg.uploadId, sess);
  }
  let buf;
  try { buf = Buffer.from(msg.data, 'base64'); } catch (e) { return { error: 'base64 解码失败' }; }
  if (!buf || buf.length === 0) return { error: '空数据块' };
  sess.bytes += buf.length;
  sess.chunks++;
  if (sess.bytes > UPLOAD_MAX_BYTES) {
    try { fs.unlinkSync(sess.file); } catch (e) {}
    uploadSessions.delete(msg.uploadId);
    return { error: '超过 50MB 上限, 已中止' };
  }
  try { fs.appendFileSync(sess.file, buf); } catch (e) {
    uploadSessions.delete(msg.uploadId);
    return { error: '写入失败: ' + e.message };
  }
  if (msg.done || sess.bytes >= sess.total) {
    const result = { ok: true, path: sess.file, name: sess.name, bytes: sess.bytes, chunks: sess.chunks };
    uploadSessions.delete(msg.uploadId);
    return result;
  }
  return { ok: true, received: sess.bytes, total: sess.total, name: sess.name };
}

// ---------- 文件下载 (PC → 手机) ----------
function downloadFile(p) {
  if (!p || typeof p !== 'string') return { error: '缺少 path' };
  // [v2.2 安全] 下载同样受 RC_FILE_ROOTS 沙箱约束 (共享 rc_sandbox)
  const { isPathAllowed } = require('./rc_sandbox.js');
  let resolved;
  try { resolved = path.resolve(p); } catch (e) { return { error: '非法路径' }; }
  if (!isPathAllowed(resolved)) {
    return { error: '路径不在允许的访问范围内' };
  }
  let st;
  try { st = fs.statSync(resolved); } catch (e) { return { error: '无法访问: ' + resolved }; }
  if (!st.isFile()) return { error: '不是文件' };
  if (st.size > DOWNLOAD_MAX_BYTES) return { error: '文件过大 (' + st.size + ' > 200MB)' };
  try {
    const buf = fs.readFileSync(resolved);
    return { ok: true, name: path.basename(resolved), bytes: buf.length, dataBase64: buf.toString('base64') };
  } catch (e) { return { error: '读取失败: ' + e.message }; }
}

// 清理超时会话 (每 5 分钟)
setInterval(() => {
  // uploadSessions 无时间戳，简单按会话数清理: 超过 20 个活跃会话时清空最旧的一半
  if (uploadSessions.size > 20) {
    const keys = [...uploadSessions.keys()].slice(0, Math.floor(uploadSessions.size / 2));
    keys.forEach(k => uploadSessions.delete(k));
  }
}, 5 * 60 * 1000).unref();

// ---------- 主入口 ----------
async function handleExtended(msg, reply) {
  switch (msg.type) {
    case 'monitor.stats': {
      const r = await monitorStats();
      reply(Object.assign({ type: 'monitor.stats' }, r));
      return true;
    }
    case 'net.speedtest': {
      reply({ type: 'net.speedtest', ok: true, note: '测速中, 约 ' + (SPEEDTEST_SECONDS * 2) + ' 秒...' }); // 先回执
      const r = await speedTest();
      // 完整结果通过第二帧发送
      reply(Object.assign({ type: 'net.speedtest.result' }, r));
      return true;
    }
    case 'app.launch': {
      const r = await launchApp(msg.name);
      reply(Object.assign({ type: 'app.launch' }, r));
      return true;
    }
    case 'clip.set': {
      const r = await setClipboard(msg.text);
      reply(Object.assign({ type: 'clip.set' }, r));
      return true;
    }
    case 'file.upload': {
      const r = uploadChunk(msg);
      reply(Object.assign({ type: 'file.upload' }, r));
      return true;
    }
    case 'file.download': {
      const r = downloadFile(msg.path);
      reply(Object.assign({ type: 'file.download' }, r));
      return true;
    }
    default:
      return false;
  }
}

module.exports = { handleExtended };
