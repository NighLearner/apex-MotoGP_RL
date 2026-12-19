// How smoothly does the other player's car move in the REPLAY when messages were slow during the race? Two real copies of
// the game in one room, each in its own hidden Chrome on this Mac, both driving themselves round Monza. After the race
// each copy's replay is read sample by sample (20 a second), as drawn during the race (raw: before the replay was rebuilt
// from the reports) and rebuilt (fix: trueCar in replay.js), and the other car in it is compared with where that car
// really was (its own game's replay of its own car, matched by the room's clock).
// The delay is made inside the game (?lag, ?jit, ?loss: see main.js): every message is late by LAG ms each way.
//   LAG=150 JIT=20 LOSS=0 SECS=40 node tools/mp/replay-lag-check.mjs        (LAG = one way, so the ping between the players is twice that)
//   STALL=600  every 6 s the connection stands still for 0.6 s, as Wi-Fi does
//   LATEOLD=1  a late car stops dead at 0.4 s, as it did before (to measure the two against each other)
//   RELAY=1  the reports go through the room, not straight between the players      BASE=http://localhost:5391/
// Prints one line of numbers: for raw and fix, how far off the other car is and how much it shakes from one sample to the
// next against the real car. Local servers only: it makes a room.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', SECS = +(process.env.SECS || 40), LAG = +(process.env.LAG || 0), JIT = +(process.env.JIT || 0), LOSS = +(process.env.LOSS || 0);
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
process.on('exit', () => { for (const k of kids) k.kill(); });
async function open(port, tag, extra = '') {
  const prof = `${tmpdir()}/browser-gp-rlag-${tag}`; rmSync(prof, { recursive: true, force: true });
  kids.push(spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=640,360', 'about:blank'], { stdio: 'ignore' }));
  await sleep(2500);
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map(), errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 160)); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(tag + ': ' + expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
  const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error(tag + ': timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
  await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cmd('Page.navigate', { url: BASE + `?mute&nostats&notutor&nodaily&circuit=monza&pr=0.5&lag=${LAG}&jit=${JIT}&loss=${LOSS}&stall=${process.env.STALL || 0}${process.env.LATEOLD ? '&lateold' : ''}` + (process.env.RELAY ? '&relay' : '') + extra });
  await until(`window.__apx && (window.__apx.state === 'title' || window.__apx.state === 'multi')`, 240, 'the game to load');
  return { ev, until, errors, tag };
}
const A = await open(9661, 'a');
await A.ev(`document.getElementById('mpCreate').click(); 1`); await A.until(`__apx.mp && __apx.mp.room`, 30, 'a room');
const B = await open(9662, 'b', '&room=' + await A.ev(`__apx.mp.room`));
await A.until(`__apx.mp.players.length === 2`, 30, 'the second player'); await sleep(3000 + 6 * LAG);
await A.ev(`document.getElementById('mpStart').click(); 1`);
const both = f => Promise.all([f(A), f(B)]);
await both(P => P.until(`__apx.state === 'drive' && !__apx.warm`, 90, 'the lights'));
await A.ev(`__apx.S.tc.place(140, 0, 0, 0); __apx.auto(true); 1`); await B.ev(`__apx.S.tc.place(60, 0, 0, 0); __apx.auto(true); 1`); await sleep(3000);
const from = Math.max(...(await both(P => P.ev(`__apx.tapeCompare().then(t => t.at[t.n - 1])`))));
await sleep(SECS * 1000);
const [a, b] = await both(P => P.ev(`__apx.tapeCompare()`));
// where car `key` really was at room-clock time t: its own game's replay of itself
const own = t => t.cars.find(c => c.key === t.me), truthOf = (t, when) => { const c = own(t), at = t.at; let i = 1; while (i < t.n - 1 && at[i] < when) i++; if (when < at[0] || when > at[t.n - 1] || !at[i - 1]) return null; const u = (when - at[i - 1]) / (at[i] - at[i - 1] || 1), p = c.fix[i - 1], q = c.fix[i]; return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]; };
const res = {}, q = (l, p) => { const s = [...l].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(3) : null; };
for (const kind of ['raw', 'fix']) {
  const off = [], shake = []; let over = 0, n = 0;
  for (const [mine, theirs] of [[a, b], [b, a]]) {
    const car = mine.cars.find(c => c.key === theirs.me); let prev = null;
    for (let i = 0; i < mine.n; i++) {
      const when = mine.at[i]; if (!when || when < from) { prev = null; continue; }
      const t = truthOf(theirs, when); if (!t) { prev = null; continue; }
      const p = car[kind][i], e = [p[0] - t[0], p[1] - t[1]]; off.push(Math.hypot(e[0], e[1])); n++;
      if (prev) { const s = Math.hypot(e[0] - prev[0], e[1] - prev[1]); shake.push(s); if (s > 0.3) over++; }
      prev = e;
    }
  }
  // how smooth the drawn path itself is: how far each sample is from the middle of its two neighbours (a car at 20
  // samples a second turning or braking hard is a few cm off it; a jerk is much more), for this car and the real one
  const bend = L => { const o = []; for (let i = 1; i < L.length - 1; i++) if (L[i - 1] && L[i + 1]) o.push(Math.hypot(L[i][0] - (L[i - 1][0] + L[i + 1][0]) / 2, L[i][1] - (L[i - 1][1] + L[i + 1][1]) / 2)); return o; };
  const path = [], real = [];
  for (const [mine, theirs] of [[a, b], [b, a]]) { const car = mine.cars.find(c => c.key === theirs.me), keep = i => mine.at[i] >= from; path.push(...bend(car[kind].map((p, i) => keep(i) ? p : null))); real.push(...bend(own(theirs).fix.map((p, i) => theirs.at[i] >= from ? p : null))); }
  const jerk = path.filter(x => x > 0.1).length;
  res[kind + 'Path'] = { p95: q(path, 0.95), worst: q(path, 0.999), jerksOver10cmPerMinute: Math.round(jerk / (path.length / 20 / 60)) }; res.realPath = { p95: q(real, 0.95), worst: q(real, 0.999), jerksOver10cmPerMinute: Math.round(real.filter(x => x > 0.1).length / (real.length / 20 / 60)) };
  res[kind] = { samples: n, offMetres: { middle: q(off, 0.5), p95: q(off, 0.95), worst: q(off, 0.999) }, shakePerSample: { p95: q(shake, 0.95), worst: q(shake, 0.999) }, shakesOver30cmPerMinute: Math.round(over / (n / 20 / 60)) };
}
console.log(JSON.stringify({ oneWayMs: LAG, jitterMs: JIT, lossPercent: LOSS, stallMs: +(process.env.STALL || 0), through: process.env.RELAY ? 'room' : 'direct', seconds: SECS, ...res, errors: [...A.errors, ...B.errors].slice(0, 2) }));
process.exit(0);
