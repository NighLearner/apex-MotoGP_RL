// What the moving-car look (src/carlook.js: wheel blur, live steering wheel screen, rounded driver, rear light) costs
// to draw: the same moment of a race with ten AI cars, with it and without it (?plaincar), frame rate not held to the
// screen's. The two are run in turn several times, so that anything else busy on the machine weighs on both alike.
//   node tools/checks/car-look-cost.mjs       BASE=http://localhost:5391/  PR=1.5  SIZE=1920,1080  ROUNDS=3
import { spawn } from 'node:child_process'; import { rmSync } from 'node:fs'; import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', PR = process.env.PR || '1.5', SIZE = process.env.SIZE || '1920,1080', ROUNDS = +process.env.ROUNDS || 3, port = 9476;
const sleep = ms => new Promise(r => setTimeout(r, ms)), prof = `${tmpdir()}/browser-gp-car-cost`; rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--disable-frame-rate-limit', '--disable-gpu-vsync', `--window-size=${SIZE}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };
await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
// one run: load, start a race against ten AI cars, let auto drive take the car into the pack, count frames for 6 s
async function run(plain) {
  await cmd('Page.navigate', { url: `${BASE}?mute&nostats&notutor&nolineup&nopodium&circuit=monza&pr=${PR}${plain ? '&plaincar' : ''}` });
  for (let i = 0; i < 900 && !(await ev("!!(window.__apx && window.__apx.state === 'title')")); i++) await sleep(200);
  await ev("document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1"); await sleep(500);
  await ev("document.getElementById('toSetup').click(); 1"); await sleep(600); await ev("document.getElementById('startRace').click(); 1");
  for (let i = 0; i < 600 && !['intro', 'grid'].includes(await ev('__apx.state')); i++) await sleep(200);
  await ev("__apx.press('Enter'); 1"); for (let i = 0; i < 300 && (await ev('__apx.state')) !== 'drive'; i++) await sleep(200);
  await ev('__apx.auto(true); 1'); await sleep(4000);
  return ev("new Promise(r => { let n = 0; const t0 = performance.now(), f = () => { n++; if (performance.now() - t0 < 6000) requestAnimationFrame(f); else r(Math.round(n * 1000 / (performance.now() - t0))); }; requestAnimationFrame(f); })");
}
const out = { plain: [], look: [] };
for (let k = 0; k < ROUNDS; k++) { out.plain.push(await run(true)); out.look.push(await run(false)); }
const avg = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
console.log(JSON.stringify({ size: SIZE, pixelRatio: PR, framesASecond: { withoutTheLook: { average: avg(out.plain), runs: out.plain }, withTheLook: { average: avg(out.look), runs: out.look } } }));
ws.close(); chrome.kill(); process.exit(0);
