// What the starting grid screen costs to draw, against the fly-over before it and the grid after it. A hidden Chrome on
// the real graphics card, frame rate not held to the screen's. The three follow one another in a race start, so they are
// timed in turn, four counts of 1.5 s each; anything else busy on the machine shows as a spread between the counts.
//   node tools/checks/lineup-cost.mjs       BASE=http://localhost:5391/  PR=1.5  SIZE=1920,1080
// SCREEN=settings or SCREEN=account times the same two behind that screen (it keeps the menu's room when opened from the menu).
import { spawn } from 'node:child_process'; import { rmSync } from 'node:fs'; import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', PR = process.env.PR || '1.5', SIZE = process.env.SIZE || '1920,1080', port = 9475;
const sleep = ms => new Promise(r => setTimeout(r, ms)), prof = `${tmpdir()}/browser-gp-lineup-cost`; rmSync(prof, { recursive: true, force: true });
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
  const sleep = ms => new Promise(r => setTimeout(r, ms)), cv = __apx.renderer.domElement, until = async f => { for (let i = 0; i < 1200 && !f(); i++) await sleep(100); };
  document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); await sleep(500); document.getElementById('toSetup').click(); await until(() => __apx.state === 'setup');
  document.getElementById('startRace').click(); await until(() => __apx.state === 'intro'); await sleep(400);
  const count = ms => new Promise(r => { let n = 0; const t0 = performance.now(), f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(n * 1000 / (performance.now() - t0)); }; requestAnimationFrame(f); });
  const four = async () => { const a = []; for (let k = 0; k < 4; k++) a.push(Math.round(await count(1500))); return a; };
  const flyover = await four(); await until(() => __apx.state === 'lineup'); await sleep(600);
  const hold = setInterval(() => { if (__apx.lineup) __apx.lineup.t = 0.6; }, 50), lineup = await four(), was = __apx.state; clearInterval(hold);
  __apx.press('Enter'); await until(() => __apx.state === 'grid' || __apx.state === 'drive'); await sleep(600); const grid = await four();
  const avg = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
  return { canvas: cv.width + 'x' + cv.height, heldOn: was, flyover: { average: avg(flyover), runs: flyover }, startingGrid: { average: avg(lineup), runs: lineup }, gridAndLights: { average: avg(grid), runs: grid } };
})()`);
console.log(JSON.stringify(res)); process.exit(0);
