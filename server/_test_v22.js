// v2.2 端到端功能测试
const WebSocket = require('C:/远程控制/server/node_modules/ws');
const ws = new WebSocket('ws://127.0.0.1:8899');
let pass = 0, fail = 0, pending = [];
const t0 = setTimeout(() => { console.log('TIMEOUT'); console.log('pending:', pending.join(', ')); process.exit(2); }, 60000);

function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS ' + name + (extra ? ' | ' + extra : '')); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' | ' + extra : '')); }
}

ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', serial: 'TEST-PHONE-001', name: 'v22test', seq: 0 })));
ws.on('message', (d) => {
  const m = JSON.parse(d);
  if (m.type === 'auth' && m.ok) {
    // 依次测试
    ws.send(JSON.stringify({ type: 'status', seq: 1 }));
  } else if (m.type === 'status') {
    check('status v2.2', m.version === '2.2', 'version=' + m.version);
    ws.send(JSON.stringify({ type: 'monitor.stats', seq: 2 }));
  } else if (m.type === 'monitor.stats') {
    check('monitor.stats', m.ok && m.cpuLoad !== undefined, 'cpu=' + m.cpuLoad + ' top=' + (m.topProcs || []).length);
    ws.send(JSON.stringify({ type: 'app.launch', name: 'notepad', seq: 3 }));
  } else if (m.type === 'app.launch') {
    // 未配置白名单时应返回未启用错误 (预期失败也是正确行为)
    check('app.launch gate', m.ok === false && /RC_APP_WHITELIST/.test(m.error || ''), m.error || 'launched');
    // 剪贴板
    ws.send(JSON.stringify({ type: 'clip.set', text: 'Chametrol v2.2 clipboard test ' + Date.now(), seq: 4 }));
  } else if (m.type === 'clip.set') {
    check('clip.set', m.ok === true, 'len=' + m.length);
    // 文件上传
    const chunk = Buffer.from('Chametrol upload test content\n'.repeat(100));
    ws.send(JSON.stringify({ type: 'file.upload', uploadId: 'u1', name: 'test.txt', total: chunk.length, data: chunk.toString('base64'), done: true, seq: 5 }));
  } else if (m.type === 'file.upload') {
    check('file.upload', m.ok && m.path, 'bytes=' + m.bytes);
    global.upPath = m.path;
    // 下载回来
    ws.send(JSON.stringify({ type: 'file.download', path: m.path, seq: 6 }));
  } else if (m.type === 'file.download' && m.seq === 6) {
    const content = Buffer.from(m.dataBase64, 'base64').toString('utf8');
    check('file.download', m.ok && content.startsWith('Chametrol upload test'), 'bytes=' + m.bytes);
    // 下载越界路径 (应被拒) — C:/Windows 不在 RC_FILE_ROOTS 内
    ws.send(JSON.stringify({ type: 'file.download', path: 'C:/Windows/win.ini', seq: 7 }));
  } else if (m.type === 'file.download' && m.seq === 7) {
    check('file.download sandbox', !!m.error, m.error || 'ALLOWED (bad)');
    clearTimeout(t0);
    console.log('===== ' + pass + ' PASS / ' + fail + ' FAIL =====');
    process.exit(fail > 0 ? 1 : 0);
  }
});
ws.on('error', (e) => { console.log('ERR ' + e.message); process.exit(1); });
