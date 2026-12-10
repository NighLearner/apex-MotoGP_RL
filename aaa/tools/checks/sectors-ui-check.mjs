// Sector times on the race screen, in a hidden copy of the game on the Speed Oval, the car on auto drive with
// ?autolaps (this computer only: auto-driven laps count): the three cells fill in as the lap goes round, the first
// clean lap makes them purple and brings the Optimal row, the second lap shows a gap to the best while it is driven,
// a lap that will not count shows no colours and no gap, and the bests are still there after a reload.
//   node tools/checks/sectors-ui-check.mjs <folder for pictures>     the dev server on 5391 only
import { spawn } from 'node:child_process'; import { rmSync, writeFileSync, mkdirSync } from 'node:fs';
const PORT = 9689, PROF = '/tmp/browser-gp-sectors-chrome', OUT = process.argv[2] || '/tmp/sectors-ui', BASE = 'http://localhost:5391/';
mkdirSync(OUT, { recursive: true }); rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(String(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 200)); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async name => { const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: +process.env.DSF || 1, mobile: false });
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('apex.set.rivals', '0'); } catch {}" });
const BOX = `(() => { const c = [...document.getElementById('secs').children].map(e => ({ t: e.textContent, c: e.className })); return { cells: c, gap: document.getElementById('lapGap').textContent, gapC: document.getElementById('lapGap').className, opt: document.getElementById('optT').textContent === '–' ? null : document.getElementById('optT').textContent, best: document.getElementById('bestT').textContent, last: document.getElementById('lastT').textContent, lap: __apx.lapClock, s: Math.round(__apx.car.s) }; })()`;
async function open() {
  await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nolineup&nopodium&nodaily&halfonly&circuit=oval&autolaps' });
  for (let i = 0; i < 900 && !(await ev("!!(window.__apx && window.__apx.state === 'title')")); i++) await sleep(200);
  await ev("document.getElementById('titleGo').click(); 1"); await sleep(400);
  await ev("__apx.renderer.setAnimationLoop(null); __apx.startGrid(); __apx.auto(true); 1");
}
// step the game until fn says so (at most `secs` seconds of game time)
async function until(fn, secs) { for (let i = 0; i < secs * 2; i++) { await ev('__apx.frames(30); 1'); const b = await ev(BOX); if (fn(b)) return b; } return ev(BOX); }
const time = s => /^\d+\.\d{3}$/.test(s) || /^\d:\d\d\.\d{3}$/.test(s);
await open();
let b = await ev(BOX);
check('before the first lap: three empty cells, no gap, no optimal lap yet', b.cells.map(c => c.t).join() === 'S1,S2,S3' && b.gap === '' && b.opt === null, b);
b = await until(x => x.cells[0].c === 'live', 30);
check('the lap begins: the first cell runs', b.cells[0].c === 'live' && /^S1 \d+\.\d$/.test(b.cells[0].t), b);
b = await until(x => x.cells[1].c === 'live', 40);
check('a third round: the first cell holds its time, the second runs', time(b.cells[0].t) && b.cells[1].c === 'live' && b.cells[2].t === 'S3', b); await shot('1-first-lap');
b = await until(x => x.last !== '–', 60);
const first = b;
check('the first clean lap: all three cells purple (shown as the lap before), Optimal row up and equal to the best', b.cells.filter(c => /purple/.test(c.c) || c.c === 'live').length === 3 && b.opt === b.best && time(b.opt || ''), b);
b = await until(x => x.cells[1].c === 'live', 40);
check('second lap: a gap to the best is on show', /^[+-]\d+\.\d\d$/.test(b.gap) && ['up', 'down'].includes(b.gapC), b);
check('and its first sector has a colour', /purple|green|yellow/.test(b.cells[0].c), b); await shot('2-second-lap');
// a lap that will not count: the car is put back on the road (R), as a player would
await ev("__apx.press('KeyR'); 1"); b = await until(() => true, 1);
check('a lap that will not count: no gap, no colours on what it has driven', b.gap === '' && !/purple|green|yellow/.test(b.cells[0].c), b); await shot('3-not-counted');
const kept = await ev("localStorage.getItem('apex.sectors.oval')");
check('the bests are kept in the browser', !!kept && JSON.parse(kept).v === 1 && JSON.parse(kept).b.length === 3, kept && kept.slice(0, 120));
await open(); b = await until(x => x.cells[1].c === 'live', 60);
check('after a reload: Optimal row is back and the first sector is judged against the kept bests', b.opt === first.opt && /purple|green|yellow/.test(b.cells[0].c) && /^[+-]\d+\.\d\d$/.test(b.gap), b);
check('no page errors', !errs.length, errs);
console.log(bad ? `${bad} FAILED` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
