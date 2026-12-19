// Do the wheels wobble as they spin? For every car: the front-left wheel is turned through a whole turn in 24 steps,
// and for each step the tyre's outermost and innermost points across the car (in the steering frame) are measured.
// What is reported is the swing in and out that comes round once a turn (twice its size, end to end). A wheel that
// spins about its own axle has none; one tilted against the axle it spins on swings its sides in and out once a turn (the car files carry 2-3 degrees of camber, which swung them by up to 20 mm).
//   node tools/checks/wheel-wobble-check.mjs        BASE=http://localhost:5391/  MAX=7 (mm allowed; was 7-38 mm before the fix)
import { spawn } from 'node:child_process'; import { rmSync } from 'node:fs'; import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', MAX = +(process.env.MAX || 7), TOP = +(process.env.TOP || 1.5), port = 9477;
const sleep = ms => new Promise(r => setTimeout(r, ms)), prof = `${tmpdir()}/browser-gp-wheel-wobble`; rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) console.log(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
await cmd('Runtime.enable');
await cmd('Page.navigate', { url: `${BASE}?mute&nostats&notutor${process.env.Q || ""}` });
for (let i = 0; i < 900 && !(await ev("!!(window.__apx && window.__apx.state === 'title')")); i++) await sleep(200);
const teams = await ev(`fetch('/teams.json').then(r => r.json()).then(t => (Array.isArray(t) ? t : t.teams).map(x => x.id))`);
let fails = 0;
for (const team of teams) {
  const r = await ev(`(async () => {
    const { loadCar } = await import('/src/carview.js'); const v = await loadCar('${team}'), w = v.wheels[0];
    const pts = []; w.full.traverse(o => { if (!o.isMesh) return; if ('${process.env.ONLY || ''}' && !new RegExp('${process.env.ONLY || ''}', 'i').test(o.material.name)) return; const p = o.geometry.attributes.position; for (let k = 0; k < p.count; k += 1) pts.push([o, k]); });
    const v3 = new w.steer.position.constructor(), hi = [], lo = [], top = []; let inv;
    for (let s = 0; s < 24; s++) {
      w.spin.rotation.x = s / 24 * Math.PI * 2; w.steer.updateMatrixWorld(true); inv = w.steer.matrixWorld.clone().invert();
      let a = -1e9, b = 1e9, h = -1e9; for (const [o, k] of pts) { if (v3.fromBufferAttribute(o.geometry.attributes.position, k).applyMatrix4(o.matrixWorld).applyMatrix4(inv) && v3.y > h) h = v3.y; v3.fromBufferAttribute(o.geometry.attributes.position, k).applyMatrix4(o.matrixWorld).applyMatrix4(inv); if (Math.hypot(v3.y, v3.z) < 0.29 || Math.abs(Math.atan2(v3.z, v3.y)) > 0.3) continue; a = Math.max(a, v3.x); b = Math.min(b, v3.x); } // the part of the tyre at the top just now
      hi.push(a); lo.push(b); top.push(h);
    }
    const span = x => { let c = 0, d = 0; x.forEach((y, k) => { c += y * Math.cos(k / 24 * 2 * Math.PI); d += y * Math.sin(k / 24 * 2 * Math.PI); }); return 4 * Math.hypot(c, d) / 24 * 1000; }; return [+span(hi).toFixed(1), +span(lo).toFixed(1), +((Math.max(...top) - Math.min(...top)) * 1000).toFixed(1)];
  })()`);
  const ok = r && Math.max(r[0], r[1]) <= MAX && r[2] <= TOP; if (!ok) fails++;
  console.log((ok ? 'ok   ' : 'FAIL ') + team.padEnd(16) + ' outer side moves ' + (r ? r[0] : '?') + ' mm, inner side ' + (r ? r[1] : '?') + ' mm, in and out once a turn; top of the tyre rises and falls ' + (r ? r[2] : '?') + ' mm');
}
console.log(fails ? `FAILED: ${fails}` : 'all passed'); process.exit(fails ? 1 : 0);
