// 复现 screen.start 崩溃：连服务端→鉴权→screen.start→等 6 秒→打印收到的帧数
const WebSocket = require('ws');
const PORT = process.env.RC_PORT || 18899;
const ws = new WebSocket('ws://127.0.0.1:' + PORT);
let frames = 0;
ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', serial: 'TEST-PHONE-001' })));
ws.on('message', (d, isBinary) => {
  if (isBinary) { frames++; if (frames <= 3) console.log('BIN frame', d.length); return; }
  const m = JSON.parse(d.toString());
  console.log('TEXT', JSON.stringify(m).slice(0, 200));
  if (m.type === 'auth' && m.ok) ws.send(JSON.stringify({ type: 'screen.start', fps: 3, seq: 1 }));
});
ws.on('close', () => console.log('CLOSED, frames=', frames));
ws.on('error', (e) => console.log('ERR', e.message));
setTimeout(() => { console.log('done frames=', frames); ws.close(); process.exit(0); }, 8000);
