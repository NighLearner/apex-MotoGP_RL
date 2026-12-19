// What the main menu costs to draw: the team's room with the car and the driver (the menu as it is) against the track
// behind a dark wash (the menu as it was). A hidden Chrome on the real graphics card, frame rate not held to the screen's;
// the two are switched every 1.5 s and timed in turn, so that anything else busy on the machine weighs on both alike.
//   node tools/checks/menu-cost.mjs       BASE=http://localhost:5391/  PR=1.5  SIZE=1920,1080
// SCREEN=settings or SCREEN=account times the same two behind that screen (it keeps the menu's room when opened from the menu).
import { spawn } from 'node:child_process'; import { rmSync } from 'node:fs'; import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', PR = process.env.PR || '1.5', SIZE = process.env.SIZE || '1920,1080', port = 9473;
const sleep = ms => new Promise(r => setTimeout(r, ms)), prof = `${tmpdir()}/browser-gp-menu-cost`; rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--disable-frame-rate-limit', '--disable-gpu-vsync', `--window-size=${SIZE}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Page.navigate', { url: `${BASE}?mute&nostats&notutor&circuit=monza&pr=${PR}` });
for (let i = 0; i < 900 && !(await ev(`!!(window.__apx && window.__apx.state === 'title')`)); i++) await sleep(200);
const res = await ev(`(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms)), cv = __apx.renderer.domElement;
  document.getElementById('titleGo').click(); await sleep(400); const go = ${JSON.stringify(process.env.SCREEN || '')}; if (go) document.querySelector('#menuList [data-go=' + go + ']').click(); await sleep(2600);
  const count = ms => new Promise(r => { let n = 0; const t0 = performance.now(), f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(n * 1000 / (performance.now() - t0)); }; requestAnimationFrame(f); });
  const room = [], track = [];
  for (let k = 0; k < 7; k++) { __apx.menuRoom(true); await sleep(250); room.push(await count(1500)); __apx.menuRoom(false); await sleep(250); track.push(await count(1500)); }
  __apx.menuRoom(true); const avg = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length), low = a => Math.round(Math.min(...a));
  return { canvas: cv.width + 'x' + cv.height, state: __apx.state, newMenuRoom: { average: avg(room), lowest: low(room), runs: room.map(Math.round) }, oldMenuTrack: { average: avg(track), lowest: low(track), runs: track.map(Math.round) } };
})()`);
console.log(JSON.stringify(res)); process.exit(0);
