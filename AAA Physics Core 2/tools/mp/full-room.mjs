// How smoothly the game runs in a full room. One real copy of the game hosts a room; scripted players fill the other
// seats and race in a pack around it (each is held a set distance ahead of or behind the real car, drifting so they
// pass each other, so the pack stays in the picture the whole time). The host may add AI cars too.
// Turns run one after another and alternate the number of cars, so a busy moment on this Mac does not land on one size.
//   node tools/mp/full-room.mjs [out.json]
//   BASE=http://localhost:5391/  TURNS='2,14,8,14+10,2,14,8'  (players, + AI cars)  SECS=20  CIRCUIT=monza
//   CPU=4      the processor slowed 4x (Chrome's throttle: the graphics chip is NOT slowed)
//   PHONE=1    the phone layout and controls (?phone), a phone-sized screen; still this Mac's graphics chip
//   LINKS=1    also open 13 pairs of data channels inside the page, each sending 30 messages a second, as 13 direct
//              links would (both ends are in this page, so this costs about twice what 13 real links cost)
// Frames are timed with requestAnimationFrame; hidden Chrome is not held to 60 a second, so the times are the work.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { buildTrack, fitRunoff, gridSlot } from '../../src/track.js';

const BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws') + 'mp', OUT = process.argv[2];
const SECS = +(process.env.SECS || 20), CIRCUIT = process.env.CIRCUIT || 'monza', CPU = +(process.env.CPU || 1), PHONE = process.env.PHONE === '1', LINKS = process.env.LINKS === '1';
const TURNS = (process.env.TURNS || '2,14,8,14+10,2,14,8').split(',').map(s => { const [p, b] = s.split('+'); return { players: +p, bots: +(b || 0), label: s }; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const c = JSON.parse(fs.readFileSync(new URL(`../../public/circuits/${CIRCUIT}.json`, import.meta.url), 'utf8')), T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), 11);

// the real game
const prof = `${tmpdir()}/browser-gp-full-room`; fs.rmSync(prof, { recursive: true, force: true });
const [W, H, DSF] = PHONE ? [915, 412, 3] : [1440, 900, 2];
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=9671', `--user-data-dir=${prof}`, '--use-angle=metal', '--disable-gpu-vsync', '--disable-frame-rate-limit', `--window-size=${W},${H}`, `--force-device-scale-factor=${DSF}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch('http://127.0.0.1:9671/json/new?about:blank', { method: 'PUT' })).json(); } catch { await sleep(500); } }
const cdp = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => cdp.onopen = r);
let id = 0; const waiting = new Map(), errors = [];
cdp.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); cdp.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('apex.set.gfx', JSON.stringify('high')); } catch {}` });
if (PHONE) await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await cmd('Page.navigate', { url: BASE + `?mute${process.env.STATS === '1' ? '' : '&nostats'}&notutor&circuit=${CIRCUIT}&pr=${PHONE ? 1.25 : 1.5}` + (PHONE ? '&phone' : '') }); // STATS=1: play counts on (local copies only)
await until(`window.__apx && (window.__apx.state === 'title' || window.__apx.state === 'multi')`, 240, 'the game to load');
if (CPU > 1) await cmd('Emulation.setCPUThrottlingRate', { rate: CPU });

// a scripted player: joins, says ready at the warm-up, stands on its grid place until the lights, then keeps its place
// in the pack: `along` metres from the real car (drifting by up to 15 m), `side` metres across the road (drifting)
let lead = { s: 0, v: 0, at: Date.now(), on: false };
function player(k, room) {
  const ws = new WebSocket(`${WS}?name=Fill${k}&team=${['mclaren', 'mercedes', 'red-bull-racing', 'williams', 'alpine', 'haas', 'aston-martin'][k % 7]}&room=${room}`), p = { ws, id: 0, slot: -1 };
  p.ready = new Promise(res => { ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'hello') { p.id = m.id; res(p); } if (m.t === 'start') { p.slot = m.grid.indexOf(p.id); if (m.warm) ws.send(JSON.stringify({ t: 'ready' })); } }; ws.onerror = () => res(p); });
  const along = (k % 2 ? 1 : -1) * (14 + 9 * Math.floor(k / 2)), phase = k * 1.7;
  p.timer = setInterval(() => { if (ws.readyState !== 1 || p.slot < 0) return; const now = Date.now(), tt = now / 1000;
    let s, d, v;
    if (!lead.on) { const g = gridSlot(T, p.slot); s = g.s; d = g.d; v = 0; }
    else { v = lead.v; s = lead.s + lead.v * (now - lead.at) / 1000 + along + 15 * Math.sin(tt * 0.21 + phase); d = Math.max(-T.halfW + 1.5, Math.min(T.halfW - 1.5, 3.2 * Math.sin(tt * 0.33 + phase))); }
    s = ((s % T.len) + T.len) % T.len; const i = Math.round(s / T.ds) % T.N, h = T.th[i], x = T.x[i] + T.nx[i] * d, z = T.z[i] + T.nz[i] * d;
    ws.send(JSON.stringify({ t: 'pose', p: [+x.toFixed(2), +(T.y[i] + 0.33).toFixed(3), +z.toFixed(2), +h.toFixed(4), 0, 0, +v.toFixed(2), 0, +s.toFixed(1), 1, +(Math.sin(h) * v).toFixed(2), +(Math.cos(h) * v).toFixed(2), 0, now, 0] })); }, 50);
  p.stop = () => { clearInterval(p.timer); try { ws.send(JSON.stringify({ t: 'leave' })); } catch {} ws.close(); };
  return p;
}
const LINK_CODE = `(async () => { const pairs = []; for (let k = 0; k < 13; k++) { const a = new RTCPeerConnection(), b = new RTCPeerConnection(); a.onicecandidate = e => e.candidate && b.addIceCandidate(e.candidate); b.onicecandidate = e => e.candidate && a.addIceCandidate(e.candidate);
  const ch = a.createDataChannel('x', { ordered: false, maxRetransmits: 0 }); let got = 0; b.ondatachannel = e => { e.channel.onmessage = m => { got++; JSON.parse(m.data); }; };
  await a.setLocalDescription(); await b.setRemoteDescription(a.localDescription); await b.setLocalDescription(); await a.setRemoteDescription(b.localDescription); pairs.push({ a, b, ch, got: () => got }); }
  await new Promise(r => setTimeout(r, 1500)); const open = pairs.filter(p => p.ch.readyState === 'open').length;
  window.__links = { pairs, timer: setInterval(() => { for (const p of pairs) if (p.ch.readyState === 'open') p.ch.send(JSON.stringify({ t: 'pose', p: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, Date.now(), 0] })); }, 33) }; return open; })()`;
const LINK_STOP = `(() => { const L = window.__links; if (!L) return 0; clearInterval(L.timer); const n = L.pairs.reduce((a, p) => a + p.got(), 0); for (const p of L.pairs) { p.a.close(); p.b.close(); } window.__links = null; return n; })()`;

const res = { base: BASE, circuit: CIRCUIT, cpuSlowdown: CPU, phone: PHONE, screen: `${W}x${H} at ${DSF}x`, secs: SECS, turns: [] };
for (const turn of TURNS) {
  const memFree = +(await new Promise(r => { const p = spawn('sysctl', ['-n', 'kern.memorystatus_level']); let o = ''; p.stdout.on('data', d => o += d); p.on('close', () => r(o)); }));
  if (memFree < 15) { console.log('stopping: only ' + memFree + '% of memory free'); break; }
  if (await ev(`!!__apx.mp`)) { await ev(`document.getElementById('mpLeave').click(); 1`); await until(`!__apx.mp`, 20, 'leaving the room'); await sleep(1500); }
  await ev(`document.getElementById('mpCreate').click(); 1`); await until(`__apx.mp && __apx.mp.room`, 20, 'a room');
  const code = await ev(`__apx.mp.room`);
  for (let k = 0; k < [0, 3, 5, 10].indexOf(turn.bots); k++) { await ev(`document.getElementById('mpBots').click(); 1`); await sleep(400); }
  const fill = []; for (let k = 1; k < turn.players; k++) fill.push(player(k, code)); await Promise.all(fill.map(p => p.ready));
  await until(`__apx.mp.players.length === ${turn.players}`, 30, `${turn.players} players`);
  lead.on = false; await sleep(800);
  await ev(`document.getElementById('mpStart').click(); 1`);
  await until(`__apx.state === 'drive' && !(__apx.mp && __apx.mp.warm)`, 90, 'the race to start');
  await ev(`__apx.auto(true); 1`);
  await until(`__apx.state === 'drive' && __apx.S.car.vx > 2`, 40, 'the lights'); // auto drive moves the car once the lights go out
  const poll = setInterval(async () => { try { const q = await ev(`[__apx.S.car.s, __apx.S.car.vx]`); lead = { s: q[0], v: q[1], at: Date.now(), on: true }; } catch {} }, 100);
  lead.on = true; await sleep(6000);
  let linksOpen = null; if (LINKS) linksOpen = await ev(LINK_CODE);
  await ev(`(() => { const L = window.__ft = []; let last = performance.now(); const f = now => { if (!window.__ft) return; L.push(now - last); last = now; requestAnimationFrame(f); }; requestAnimationFrame(f); return 1; })()`);
  await sleep(SECS * 1000);
  const ft = await ev(`(() => { const l = window.__ft.slice(1); window.__ft = null; return l; })()`);
  const linkMsgs = LINKS ? await ev(LINK_STOP) : null;
  const seen = await ev(`({ remotes: __apx.mp ? __apx.mp.remotes.size : 0, ai: __apx.S.rivals ? __apx.S.rivals.list.length : 0, state: __apx.state, speed: Math.round(__apx.S.car.vx * 3.6), near: __apx.mp ? [...__apx.mp.remotes.values()].filter(r => r.car && Math.hypot(r.car.x - __apx.S.car.x, r.car.z - __apx.S.car.z) < 120).length : 0 })`);
  clearInterval(poll); lead.on = false;
  for (const p of fill) p.stop();
  ft.sort((a, b) => a - b); const q = p => +ft[Math.min(ft.length - 1, Math.floor(ft.length * p))].toFixed(1);
  const row = { cars: turn.label, frames: ft.length, fps: Math.round(ft.length / SECS), median: q(0.5), p95: q(0.95), p99: q(0.99), worst: q(1), over33ms: +(100 * ft.filter(x => x > 33.4).length / ft.length).toFixed(1), seen, linksOpen, linkMsgs, memFree };
  res.turns.push(row); console.log(JSON.stringify(row));
  await ev(`__apx.auto(false); 1`);
}
await ev(`!!__apx.mp && (document.getElementById('mpLeave').click(), 1)`);
if (process.env.STATS === '1') { await ev(`dispatchEvent(new Event('visibilitychange')); 1`); await sleep(3000); } // the reports go with a check-in
res.errors = errors;
if (OUT) fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
console.log('page errors: ' + errors.length + (errors.length ? '\n' + errors.slice(0, 5).join('\n') : ''));
process.exit(0);
