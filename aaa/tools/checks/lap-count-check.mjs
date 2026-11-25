// A lap counts only after the car has been round the circuit, in a hidden copy of the game: backing over the start line
// and coming forward again must not count (it used to be a lap of half a second), and a real lap still must.
// The car is put down at places round the lap (the game's own place()) and driven by Auto drive between them.
//   node tools/checks/lap-count-check.mjs [circuit, default monza]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
const PORT = 9659, PROF = '/tmp/browser-gp-lap-count-chrome', CIRCUIT = process.argv[2] || 'monza', BASE = process.env.BASE || 'http://localhost:5391/';
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=960,540', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 60)); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + `?mute&nostats&notutor&nopodium&pr=0.5&circuit=${CIRCUIT}` });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`localStorage.setItem('apex.set.rivals', '0'); document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
await ev(`document.getElementById('startRace').click(); 1`);
await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the car to reach the grid');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.auto(true); __apx.startGrid(); 1`);
for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
const len = await ev('__apx.S.T.len');
// put the car down `back` metres before the line and let it drive over the line; the laps the game has timed afterwards
const laps = () => ev(`[...document.querySelectorAll('#lastT')].map(e => e.textContent)[0]`);
const over = async back => { await ev(`__apx.S.tc.place(${len} - ${back}, 0); 1`); for (let k = 0; k < 40 && !(await ev(`__apx.car.s < ${len} * 0.25 && __apx.car.s > 15`)); k++) await ev('__apx.frames(30); 1'); };
const at = async frac => { await ev(`__apx.S.tc.place(${len} * ${frac}, 0); __apx.frames(60); 1`); };
await over(25);
check('the first crossing starts the first lap, with no lap timed yet', await laps() === '–', await laps());
await over(25);
check('back over the line and forward again: still no lap timed', await laps() === '–', await laps());
await over(40); await over(15);
check('and again, twice: still none', await laps() === '–', await laps());
await at(0.3); await at(0.8); await over(25);
check('a lap that missed the third quarter is not counted either', await laps() === '–', await laps());
await at(0.3); await at(0.55); await at(0.8); await over(25);
const done = await laps();
check('once the car has been through every quarter in turn, the crossing counts as a lap', /^\d+:\d\d\.\d{3}$/.test(done || ''), done);
await over(25);
check('backing over the line after that lap adds nothing', await laps() === done, await laps());
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
