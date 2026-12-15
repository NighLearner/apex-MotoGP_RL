// How well does each player see the other's car when messages are slow? Two real copies of the game in one room, each
// in its own hidden Chrome on this Mac (so they share one clock), both driving themselves round Monza. Every drawn
// frame, each copy's picture of the other car is compared with where that car really was at that moment.
// The delay is made inside the game (?lag, ?jit, ?loss: see main.js): every message is late by LAG ms each way.
//   LAG=150 JIT=20 LOSS=0 SECS=40 node tools/mp/lag-check.mjs        (LAG = one way, so the ping between the players is twice that)
//   STALL=600  every 6 s the connection stands still for 0.6 s, as Wi-Fi does
//   LATEOLD=1  a late car stops dead at 0.4 s, as it did before (to measure the two against each other)
//   RELAY=1  the reports go through the room, not straight between the players      BASE=http://localhost:5391/
// Prints one line of numbers. Local servers only: it makes a room.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', SECS = +(process.env.SECS || 40), LAG = +(process.env.LAG || 0), JIT = +(process.env.JIT || 0), LOSS = +(process.env.LOSS || 0);
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
process.on('exit', () => { for (const k of kids) k.kill(); });
async function open(port, tag, extra = '') {
  const prof = `${tmpdir()}/browser-gp-lag-${tag}`; rmSync(prof, { recursive: true, force: true });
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
const A = await open(9651, 'a');
await A.ev(`document.getElementById('mpCreate').click(); 1`); await A.until(`__apx.mp && __apx.mp.room`, 30, 'a room');
const B = await open(9652, 'b', '&room=' + await A.ev(`__apx.mp.room`));
await A.until(`__apx.mp.players.length === 2`, 30, 'the second player'); await sleep(3000 + 6 * LAG); // the clock messages
await A.ev(`document.getElementById('mpStart').click(); 1`);
const both = f => Promise.all([f(A), f(B)]);
await both(P => P.until(`__apx.state === 'drive' && !__apx.warm`, 90, 'the lights'));
// CONTACT=1 LAG=200 JIT=45 LOSS=5 node tools/mp/lag-check.mjs
if(process.env.CONTACT==='1'){
  const {checkContacts}=await import('./contact-lag.mjs');
  await checkContacts(A,B,both,sleep);
  process.exit(0);
}
// every drawn frame: this Mac's clock, own car (x, z, heading, speed), the other car as drawn (x, z), how old its newest report is (s)
const LOG = `(() => { const L = window.__log = []; const f = () => { const c = __apx.car, m = __apx.mp, r = [...m.remotes.values()][0], now = performance.timeOrigin + performance.now(); if (r && r.last) L.push([now, c.x, c.z, c.h, c.vx, r.car.x, r.car.z, (now + m.offset - r.last[13]) / 1000]); requestAnimationFrame(f); }; f(); return 1; })()`;
await A.ev(`__apx.S.tc.place(140, 0, 0, 0); __apx.auto(true); 1`); await B.ev(`__apx.S.tc.place(60, 0, 0, 0); __apx.auto(true); 1`); await sleep(2000);
await both(P => P.ev(LOG)); await sleep(SECS * 1000);
const [a, b] = await both(P => P.ev(`window.__log`));
const at = (log, t) => { let i = 1; while (i < log.length - 1 && log[i][0] < t) i++; const p = log[i - 1], q = log[i], u = Math.min(1.5, Math.max(-0.5, (t - p[0]) / (q[0] - p[0] || 1))); return p.map((v, k) => v + (q[k] - v) * u); };
const err = [], along = [], across = [], jump = [], age = []; let frames = 0, secs = 0;
for (const [mine, theirs] of [[a, b], [b, a]]) {
  let prev = null;
  for (const r of mine) {
    if (r[0] < theirs[0][0] || r[0] > theirs[theirs.length - 1][0]) { prev = null; continue; }
    const o = at(theirs, r[0]), dx = r[5] - o[1], dz = r[6] - o[2], fw = dx * Math.sin(o[3]) + dz * Math.cos(o[3]), side = dx * Math.cos(o[3]) - dz * Math.sin(o[3]);
    err.push(Math.hypot(dx, dz)); along.push(fw); across.push(Math.abs(side)); age.push(r[7]); frames++;
    if (prev && r[0] - prev.t < 60) { jump.push(Math.hypot(dx - prev.dx, dz - prev.dz)); secs += (r[0] - prev.t) / 1000; } // how far the picture moved against the real car between two frames
    prev = { t: r[0], dx, dz };
  }
}
const q = (l, p) => { const s = [...l].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2); }, mean = l => +(l.reduce((x, y) => x + y, 0) / l.length).toFixed(2);
const links = await both(P => P.ev(`[...__apx.mp.links.values()].map(L => ({ open: L.open, ping: Math.round(L.ping) }))[0] || null`));
console.log(JSON.stringify({
  oneWayMs: LAG, jitterMs: JIT, lossPercent: LOSS, stallMs: +(process.env.STALL || 0), lateCar: process.env.LATEOLD ? 'stops at 0.4 s' : 'carried on', through: process.env.RELAY ? 'room' : 'direct', pingMeasured: links.map(l => (l ? l.ping : null)), roomPing: await A.ev('Math.round(__apx.mp.ping)'),
  seconds: SECS, frames, fps: Math.round(a.length / SECS), topKmh: Math.round(Math.max(...a.map(r => r[4])) * 3.6),
  offMetres: { middle: q(err, 0.5), p95: q(err, 0.95), worst: q(err, 0.999) }, behindOrAheadMean: mean(along), sidewaysP95: q(across, 0.95),
  jumpPerFrame: { p95: q(jump, 0.95), worst: q(jump, 0.999) }, jumpsOver15cmPerMinute: Math.round(jump.filter(j => j > 0.15).length / (secs / 60)), jumpsOver50cmPerMinute: Math.round(jump.filter(j => j > 0.5).length / (secs / 60)),
  reportAgeSeconds: { middle: q(age, 0.5), p95: q(age, 0.95) }, frozenShare: +(age.filter(x => x >= 0.4).length / age.length).toFixed(3), errors: [...A.errors, ...B.errors].slice(0, 2),
}));
process.exit(0);
