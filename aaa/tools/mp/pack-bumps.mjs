// Bumps in a full room: do both players feel the same bump? Several real copies of the game race each other from the
// grid on auto drive; scripted players fill the other seats and drive the racing line from their grid places (they launch,
// brake for corners and never avoid anyone, so the start is a real pack). Every bump a real copy feels is matched to the
// car it drew nearest at that moment; when that car is another real copy, its own log says whether it felt the bump too
// (within half a second). Bumps against scripted cars are listed apart: a scripted car never feels anything.
//   node tools/mp/pack-bumps.mjs [out.json]
//   BASE=http://localhost:5391/  REAL=4  TOTAL=14 (players in the room)  SECS=40 (from the lights)  CIRCUIT=monza  RELAY=1 (no direct links)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { buildTrack, fitRunoff, gridSlot } from '../../src/track.js';
import { raceLine } from '../../src/raceline.js';

const BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws') + 'mp', OUT = process.argv[2];
const REAL = +(process.env.REAL || 4), TOTAL = +(process.env.TOTAL || 14), SECS = +(process.env.SECS || 40), CIRCUIT = process.env.CIRCUIT || 'monza', RELAY = process.env.RELAY === '1';
const sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
process.on('exit', () => { for (const k of kids) k.kill(); });
const c = JSON.parse(fs.readFileSync(new URL(`../../public/circuits/${CIRCUIT}.json`, import.meta.url), 'utf8')), T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts }), 11), line = raceLine(T);

async function open(port, tag, extra = '') {
  const prof = `${tmpdir()}/apex-pack-${tag}`; fs.rmSync(prof, { recursive: true, force: true });
  kids.push(spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=640,360', 'about:blank'], { stdio: 'ignore' }));
  await sleep(2500);
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map(), errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(tag + ': ' + expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
  const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error(tag + ': timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
  await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cmd('Page.navigate', { url: BASE + `?mute&nostats&notutor&circuit=${CIRCUIT}&pr=0.5` + (RELAY ? '&relay' : '') + extra });
  await until(`window.__apx && (window.__apx.state === 'title' || window.__apx.state === 'multi')`, 240, 'the game to load');
  return { ev, until, errors, tag };
}

// a scripted player: drives the racing line from its grid place at 90% of the line's corner speeds, launching at 9 m/s²
function player(k, room) {
  const ws = new WebSocket(`${WS}?name=Fill${k}&team=${['mclaren', 'mercedes', 'red-bull-racing', 'williams', 'alpine', 'haas', 'aston-martin'][k % 7]}&room=${room}`), p = { ws, id: 0, slot: -1, go: 0, s: 0, v: 0, d: 0, laps: 1 };
  p.ready = new Promise(res => { ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'hello') { p.id = m.id; res(p); } if (m.t === 'start') { p.slot = m.grid.indexOf(p.id); const g = gridSlot(T, p.slot); p.s = g.s; p.d = g.d; p.v = 0; if (m.warm) ws.send(JSON.stringify({ t: 'ready' })); } if (m.t === 'go') p.go = m.at; }; ws.onerror = () => res(p); });
  let last = Date.now();
  p.timer = setInterval(() => { const now = Date.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; if (ws.readyState !== 1 || p.slot < 0) return;
    if (p.go && now >= p.go) { const i = Math.round(p.s / T.ds) % T.N, want = line.v[(i + Math.round(40 / T.ds)) % T.N] * 0.9; p.v = p.v < want ? Math.min(want, p.v + 9 * dt) : Math.max(want, p.v - 14 * dt); p.s += p.v * dt; if (p.s >= T.len) { p.s -= T.len; p.laps++; } p.d += (line.d[i] - p.d) * Math.min(1, dt * 0.6); }
    const i = Math.round(p.s / T.ds) % T.N, h = T.th[i], x = T.x[i] + T.nx[i] * p.d, z = T.z[i] + T.nz[i] * p.d;
    ws.send(JSON.stringify({ t: 'pose', p: [+x.toFixed(2), +(T.y[i] + 0.33).toFixed(3), +z.toFixed(2), +h.toFixed(4), 0, 0, +p.v.toFixed(2), 0, +p.s.toFixed(1), p.laps, +(Math.sin(h) * p.v).toFixed(2), +(Math.cos(h) * p.v).toFixed(2), 0, now, 0] })); }, 50);
  p.stop = () => { clearInterval(p.timer); try { ws.send(JSON.stringify({ t: 'leave' })); } catch {} ws.close(); };
  return p;
}

const copies = [await open(9641, 'r0')];
const host = copies[0];
await host.ev(`document.getElementById('mpCreate').click(); 1`); await host.until(`__apx.mp && __apx.mp.room`, 20, 'a room');
const code = await host.ev(`__apx.mp.room`);
for (let k = 1; k < REAL; k++) copies.push(await open(9641 + k, 'r' + k, '&room=' + code));
const fill = []; for (let k = REAL; k < TOTAL; k++) fill.push(player(k, code)); await Promise.all(fill.map(p => p.ready));
await host.until(`__apx.mp.players.length === ${TOTAL}`, 40, `${TOTAL} players`); await sleep(3000);
const ids = {}; for (const P of copies) ids[await P.ev(`__apx.mp.id`)] = P.tag;
const fillIds = new Set(fill.map(p => p.id));
await host.ev(`document.getElementById('mpStart').click(); 1`);
await Promise.all(copies.map(P => P.until(`__apx.state === 'drive' && !__apx.warm`, 90, 'the race to start')));
await Promise.all(copies.map(P => P.ev(`__apx.auto(true); 1`)));
// every drawn frame: this Mac's clock, own car (x, z, speed, bumps so far), the nearest car as drawn (id, distance)
const LOG = `(() => { const L = window.__log = []; const f = () => { if (!window.__log) return; const c = __apx.car; let nid = 0, nd = 1e9; for (const r of __apx.mp.remotes.values()) { if (!r.car) continue; const d = Math.hypot(r.car.x - c.x, r.car.z - c.z); if (d < nd) { nd = d; nid = r.id; } } L.push([performance.timeOrigin + performance.now(), +c.x.toFixed(2), +c.z.toFixed(2), +c.vx.toFixed(1), c.bumped || 0, nid, +nd.toFixed(2)]); requestAnimationFrame(f); }; f(); return 1; })()`;
await Promise.all(copies.map(P => P.ev(LOG)));
await Promise.all(copies.map(P => P.until(`__apx.S.car.vx > 2`, 40, 'the lights')));
await sleep(SECS * 1000);
const logs = {}; for (const P of copies) logs[P.tag] = await P.ev(`(() => { const l = window.__log; window.__log = null; return l; })()`);
const links = await Promise.all(copies.map(P => P.ev(`[...__apx.mp.links.values()].filter(L => L.open).length`)));
for (const p of fill) p.stop();

// bumps: the frames where a copy's bump count goes up, joined when under 0.25 s apart
const bumps = {}; for (const [tag, l] of Object.entries(logs)) { const b = []; for (let i = 1; i < l.length; i++) if (l[i][4] > l[i - 1][4] && !(b.length && l[i][0] - b[b.length - 1].t < 250)) b.push({ t: l[i][0], with: l[i][5], dist: l[i][6], speed: Math.round(l[i][3] * 3.6) }); bumps[tag] = b; }
const res = { base: BASE, circuit: CIRCUIT, real: REAL, total: TOTAL, relay: RELAY, secs: SECS, directLinksOpen: links, realReal: { bumps: 0, feltByBoth: 0, oneSided: [] }, withScripted: 0, unknown: 0, perCopy: {} };
for (const [tag, b] of Object.entries(bumps)) {
  res.perCopy[tag] = b.length;
  for (const e of b) {
    const other = ids[e.with];
    if (!other) { if (fillIds.has(e.with)) res.withScripted++; else res.unknown++; continue; }
    res.realReal.bumps++;
    if (bumps[other].some(f => Math.abs(f.t - e.t) < 500)) res.realReal.feltByBoth++; else res.realReal.oneSided.push({ felt: tag, notFeltBy: other, drawnApart: e.dist, kmh: e.speed, atSec: +((e.t - logs[tag][0][0]) / 1000).toFixed(1) });
  }
}
res.errors = copies.flatMap(P => P.errors.map(e => P.tag + ': ' + e)).slice(0, 10);
console.log(JSON.stringify(res, null, 1));
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ ...res, bumps }, null, 1));
process.exit(0);
