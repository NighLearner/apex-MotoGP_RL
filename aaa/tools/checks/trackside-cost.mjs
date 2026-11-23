// What the trackside (adverts, fences, stands, trees: src/trackside.js) costs in frame rate.
//   node tools/checks/trackside-cost.mjs [circuit]      BASE=http://localhost:5391/  PR=1.5  SIZE=1920,1080  NAMES=trees (only that part is switched)
// A hidden Chrome on the real graphics card drives a lap by itself; every 2 s the trackside is switched off or on, and
// the frame rate with it is set against the frame rate without it over the same stretch of time.
import { spawn } from 'node:child_process'; import { rmSync } from 'node:fs'; import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', PR = process.env.PR || '1.5', SIZE = process.env.SIZE || '1920,1080', circuit = process.argv[2] || 'monza', port = 9471;
const sleep = ms => new Promise(r => setTimeout(r, ms)), prof = `${tmpdir()}/apex-trackside-cost`; rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--disable-frame-rate-limit', '--disable-gpu-vsync', `--window-size=${SIZE}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Page.navigate', { url: `${BASE}?mute&nostats&notutor&circuit=${circuit}&pr=${PR}` });
for (let i = 0; i < 900 && !(await ev(`!!(window.__apx && window.__apx.state === 'title')`)); i++) await sleep(200);
const res = await ev(`(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms)), cv = __apx.renderer.domElement;
  __apx.startGrid(); await sleep(800); __apx.auto(true); __apx.lightsOut(); await sleep(6000);
  const names = ${JSON.stringify((process.env.NAMES || 'adverts,fence,fence-posts,stand,trees').split(','))}, dress = on => __apx.S.world.scene.traverse(m => { if (names.includes(m.name)) m.visible = on; });
  const count = ms => new Promise(r => { let n = 0; const t0 = performance.now(), f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(n * 1000 / (performance.now() - t0)); }; requestAnimationFrame(f); });
  const on = [], off = [];
  for (let k = 0; k < 7; k++) { dress(true); await sleep(150); on.push(await count(1500)); dress(false); await sleep(150); off.push(await count(1500)); }
  dress(true); const avg = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length), low = a => Math.round(Math.min(...a));
  return { canvas: cv.width + 'x' + cv.height, withTrackside: { average: avg(on), lowest: low(on) }, without: { average: avg(off), lowest: low(off) }, kmh: Math.round(__apx.car.vx * 3.6), lapMetres: Math.round(__apx.car.s) };
})()`);
console.log(circuit, process.env.NAMES || 'everything', JSON.stringify(res)); process.exit(0);
