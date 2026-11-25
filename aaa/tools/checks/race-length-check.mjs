// Race length in single player, in a hidden copy of the game: the tile's minus and plus set any number of laps, Enter
// steps through the usual lengths, the choice is kept, and the race that starts is that long.
//   node tools/checks/race-length-check.mjs        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
const PORT = 9677, PROF = '/tmp/browser-gp-race-length-chrome', BASE = process.env.BASE || 'http://localhost:5391/';
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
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
const laps = () => ev(`document.querySelector('#setupTiles [data-tile=laps] em').textContent`), press = code => ev(`__apx.press('${code}'); 1`);
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
const toSetup = async () => { await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nopodium&pr=0.5&circuit=monza' }); await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load'); await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400); await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the race settings'); };
await toSetup();
check('race length starts at 3 laps, with a minus and a plus on its tile', await laps() === '3 laps' && await ev(`document.querySelectorAll('#setupTiles [data-tile=laps] [data-step]').length === 2`), await laps());
check('no other tile has them', await ev(`document.querySelectorAll('#setupTiles [data-step]').length === 2`), 0);
await ev(`document.querySelector('#setupTiles [data-tile=laps] [data-step="1"]').click(); 1`);
check('plus makes it 4 laps', await laps() === '4 laps', await laps());
await ev(`document.querySelector('#setupTiles [data-tile=laps]').focus(); 1`); for (let k = 0; k < 5; k++) await press('Minus');
check('the minus key takes it down to 1 lap and no lower', await laps() === '1 lap', await laps());
await press('Equal'); check('the plus key makes it 2 laps', await laps() === '2 laps', await laps());
check('the line under Start event says so', /Race · 2 laps ·/.test(await ev(`document.getElementById('startSub').textContent`) || ''), await ev(`document.getElementById('startSub').textContent`));
await press('Enter'); check('Enter steps to the usual lengths', await laps() === '3 laps', await laps());
await ev(`for (let k = 0; k < 80; k++) document.querySelector('#setupTiles [data-tile=laps] [data-step="1"]').click(); 1`);
check('plus stops at 60 laps', await laps() === '60 laps', await laps());
await ev(`for (let k = 0; k < 53; k++) document.querySelector('#setupTiles [data-tile=laps] [data-step="-1"]').click(); 1`);
await toSetup();
check('7 laps is kept after the page is opened again', await laps() === '7 laps', await laps());
await ev(`document.getElementById('startRace').click(); 1`); await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the cars to reach the grid');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.auto(true); __apx.startGrid(); 1`);
for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
check('the race that starts is 7 laps long', /\/ 7/.test(await ev(`document.getElementById('towerLap').textContent`) || ''), await ev(`document.getElementById('towerLap').textContent`));
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
