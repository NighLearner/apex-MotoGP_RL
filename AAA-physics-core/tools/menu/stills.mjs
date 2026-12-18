// The menu's garage as still pictures, taken from the game itself through its own picture steps (composer): the garage
// with no car, and each team's car on its own, with see-through edges, for a landing page that needs no 3D.
// The car's see-through edges come from drawing it twice, once over black and once over white (the difference is how
// much of the background shows through). Runs on the dev server (port 5391); writes PNGs to the folder given.
//   node tools/menu/stills.mjs <out folder> [teams, comma-separated]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
const OUT = process.argv[2], TEAMS = (process.argv[3] || 'ferrari').split(','), PORT = 9678, PROF = '/tmp/browser-gp-stills-chrome', BASE = process.env.BASE || 'http://localhost:5391/';
const W = +(process.env.W || 2400), H = +(process.env.H || 1000); // the garage picture's own shape, 2.4 : 1, so nothing is cropped
mkdirSync(OUT, { recursive: true }); rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill()); await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => x.type === 'page'); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const wait = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
const until = async (expr, secs) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out: ' + expr); };
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
const save = (name, url) => writeFileSync(`${OUT}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
for (const [k, team] of TEAMS.entries()) {
  await cmd('Page.navigate', { url: BASE + `?car=${team}&nostats&notutor&mute&nodaily` });
  await until(`window.__apx && __apx.state === 'title'`, 180);
  await ev(`__apx.show('menu'); 1`); await sleep(1500); await ev(`__apx.renderer.setAnimationLoop(null); __apx.frames(20); 1`);
  // the drawing buffer is read in the same task as the drawing, so nothing needs to be kept between frames
  const shot = `(() => { __apx.frames(1); return __apx.renderer.domElement.toDataURL('image/png'); })()`;
  if (k === 0) { await ev(`__apx.view.root.visible = false; 1`); save('garage', await ev(shot)); await ev(`__apx.view.root.visible = true; 1`); }
  save(team + '-full', await ev(shot));
  await ev(`window.__bg = __apx.studio.scene.background; __apx.studio.scene.background = null; __apx.renderer.setClearColor(0x000000, 1); 1`); for (let q = 0; q < (process.env.REPEAT ? 4 : 1); q++) save(team + '-black' + (q || ''), await ev(shot));
  await ev(`__apx.renderer.setClearColor(0xffffff, 1); 1`); save(team + '-white', await ev(shot));
  console.log(team, 'done');
}
process.exit(0);
