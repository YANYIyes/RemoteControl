// Chametrol v2.1 端到端功能测试（只读，使用测试端口 18899）
const WebSocket = require('ws');
const PORT = process.env.RC_PORT || 18899;
const WS_URL = 'ws://127.0.0.1:' + PORT;
const serial = 'TEST-PHONE-001';

function send(ws, obj) { ws.send(JSON.stringify(obj)); }
let seq = 0;
function req(ws, type, extra) {
  const s = ++seq;
  return new Promise((resolve, reject) => {
    const onMsg = (d) => {
      let m; try { m = JSON.parse(d.toString()); } catch (e) { return; }
      if (m.seq === s) { ws.removeListener('message', onMsg); resolve(m); }
    };
    ws.on('message', onMsg);
    const msg = Object.assign({ type, seq: s }, extra || {});
    // 顶层 param 也展开（协议是扁平的）
    send(ws, msg);
    setTimeout(() => { ws.removeListener('message', onMsg); reject(new Error('timeout ' + type)); }, 30000);
  });
}

const results = [];
function check(name, cond, extra) {
  results.push({ name, ok: !!cond, extra: extra || '' });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : ''));
}

async function main() {
  const ws = new WebSocket(WS_URL);
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });

  // hello
  const authP = new Promise((resolve) => {
    const onMsg = (d) => {
      const m = JSON.parse(d.toString());
      if (m.type === 'auth') { ws.removeListener('message', onMsg); resolve(m); }
    };
    ws.on('message', onMsg);
  });
  send(ws, { type: 'hello', serial, deviceName: 'Chametrol Test', deviceModel: 'Test' });
  const auth = await authP;
  check('hello 鉴权通过', auth && auth.ok === true, JSON.stringify(auth));

  const st = await req(ws, 'status');
  check('status 返回版本 2.1', st && st.ok === true && st.version === '2.1', JSON.stringify(st).slice(0, 300));
  check('status 带 features/power 能力位', Array.isArray(st.features) && typeof st.power === 'boolean');

  const si = await req(ws, 'system.info');
  check('system.info 返回系统信息', si && si.ok === true && !!si.osName, (si && (si.osName || si.error)) || '');

  const fl = await req(ws, 'file.list', { path: 'C:/' });
  check('file.list 列 C:/ 目录', fl && fl.ok === true && Array.isArray(fl.items) && fl.items.length > 0, 'items=' + (fl && fl.items ? fl.items.length : 0));

  const fp = await req(ws, 'file.preview', { path: 'C:/远程控制/README.md' });
  check('file.preview 预览 README.md', fp && fp.ok === true && fp.kind === 'text' && fp.text.indexOf('Chametrol') >= 0, 'len=' + (fp && fp.text ? fp.text.length : 0));

  // 电源操作必须被停用
  const sd = await req(ws, 'shutdown');
  check('shutdown 返回已停用', sd && sd.ok === false && sd.disabled === true, JSON.stringify(sd));

  const rb = await req(ws, 'reboot');
  check('reboot 返回已停用', rb && rb.ok === false && rb.disabled === true, JSON.stringify(rb));

  // 定时关机到点只通知不执行（v2.1 安全修复）
  const as = await req(ws, 'push.addSchedule', { time: '23:59' });
  check('push.addSchedule 可用', as && as.ok === true, JSON.stringify(as).slice(0, 200));
  const cs = await req(ws, 'push.cancelSchedule');
  check('push.cancelSchedule 可用', cs && cs.ok === true, JSON.stringify(cs).slice(0, 200));

  // screen.start / stop
  const ss = await req(ws, 'screen.start', { fps: 3 });
  check('screen.start 可用', ss && ss.ok === true, JSON.stringify(ss));
  await new Promise(r => setTimeout(r, 800));
  const sstop = await req(ws, 'screen.stop');
  check('screen.stop 可用', sstop && sstop.ok === true, JSON.stringify(sstop));

  const pass = results.filter(r => r.ok).length;
  console.log('\n===== ' + pass + '/' + results.length + ' PASS =====');
  ws.close();
  process.exit(pass === results.length ? 0 : 1);
}

main().catch(e => { console.error('ERR', e.message); process.exit(2); });
