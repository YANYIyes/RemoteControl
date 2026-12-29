// 电源封堵验证：shutdown / reboot / 定时关机 / status.power
const WebSocket = require('ws');
const PORT = process.env.RC_PORT || 8899;
const ws = new WebSocket('ws://127.0.0.1:' + PORT);
let seq = 0;
function req(type, extra) {
  const s = ++seq;
  return new Promise((resolve, reject) => {
    const onMsg = (d) => {
      let m; try { m = JSON.parse(d.toString()); } catch (e) { return; }
      if (m.seq === s) { ws.removeListener('message', onMsg); resolve(m); }
    };
    ws.on('message', onMsg);
    ws.send(JSON.stringify(Object.assign({ type, seq: s }, extra || {})));
    setTimeout(() => { ws.removeListener('message', onMsg); reject(new Error('timeout ' + type)); }, 15000);
  });
}
function check(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : ''));
  return cond;
}
(async () => {
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  const authP = new Promise((resolve) => {
    const onMsg = (d) => { const m = JSON.parse(d.toString()); if (m.type === 'auth') { ws.removeListener('message', onMsg); resolve(m); } };
    ws.on('message', onMsg);
  });
  ws.send(JSON.stringify({ type: 'hello', serial: 'TEST-PHONE-001', deviceName: 't', deviceModel: 't' }));
  const auth = await authP;
  let pass = 0, total = 0;
  const T = (n, c, e) => { total++; if (check(n, c, e)) pass++; };

  T('鉴权通过', auth && auth.ok === true);

  const st = await req('status');
  T('status.power = false', st && st.power === false, JSON.stringify(st).slice(0, 200));
  T('features 含 power.disabled', Array.isArray(st.features) && st.features.includes('power.disabled'));

  const sd = await req('shutdown');
  T('shutdown 被拒', sd && sd.ok === false && sd.disabled === true, JSON.stringify(sd));

  const rb = await req('reboot');
  T('reboot 被拒', rb && rb.ok === false && rb.disabled === true, JSON.stringify(rb));

  const as = await req('push.addSchedule', { time: '23:59' });
  T('addSchedule 被拒', as && as.ok === false && as.disabled === true, JSON.stringify(as));

  const ls = await req('push.listSchedules');
  T('listSchedules 为空', ls && Array.isArray(ls.schedules) && ls.schedules.length === 0, JSON.stringify(ls));

  console.log('===== ' + pass + '/' + total + ' PASS =====');
  ws.close();
  process.exit(pass === total ? 0 : 1);
})().catch(e => { console.error('ERR', e.message); process.exit(2); });
