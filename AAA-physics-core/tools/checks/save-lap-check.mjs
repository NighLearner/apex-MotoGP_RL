// The "save this lap" field on the race result, in a hidden copy of the game: not shown with no clean lap, shown to a
// player with a lap and no handle, a bad name refused in place, a good one claimed (the lap goes on the leaderboard and
// the code is shown once), and gone at the next result. The races are cut short (the test hook __apx.finish()).
//   node tools/checks/save-lap-check.mjs [folder for two pictures]        needs the dev server on port 5391
// It claims one handle (t_ and six letters) on whichever leaderboard BASE points at: keep that to this Mac. On the live
// site use NOCLAIM=1, which stops before the claim:  NOCLAIM=1 BASE=https://f1.honkpop.com/ node tools/checks/save-lap-check.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9657, PROF = '/tmp/browser-gp-save-lap-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const seen = id => ev(`getComputedStyle(document.getElementById('${id}')).display !== 'none'`), text = id => ev(`document.getElementById('${id}').textContent`);
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nopodium&circuit=monza' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
const race = async () => {
  await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the cars to reach the grid');
  await ev(`__apx.renderer.setAnimationLoop(null); __apx.auto(true); __apx.startGrid(); 1`);
  for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
  await ev('__apx.frames(120); __apx.auto(false); __apx.finish(); __apx.frames(30); __apx.press("Enter"); __apx.frames(2); 1');
  await until(`__apx.state === 'results'`, 10, 'the result');
};
await ev(`document.getElementById('startRace').click(); 1`); await race();
check('no clean lap yet: the field is not shown', !(await seen('saveLap')) && !(await seen('savedLap')), await text('saveLine'));

await ev(`localStorage.setItem('apex.laps.monza', JSON.stringify([{ t: 99.123, at: '2026-11-25' }])); document.querySelector('[data-result=again]').click(); 1`); await race();
check('a lap and no handle: the field is shown', await seen('saveLap'), 0);
await until(`/leaderboard/.test(document.getElementById('saveLine').textContent)`, 5, 'the line');
await sleep(1200); const line = await text('saveLine');
check('the line gives the lap and its place on the Monza leaderboard', /1:39\.123/.test(line || '') && /would be (the first|\d+(st|nd|rd|th) of \d+) on the Monza leaderboard/.test(line || ''), line);
check('the keyboard stays on Race again', await ev(`document.activeElement && document.activeElement.dataset.result === 'again'`), await ev(`document.activeElement && document.activeElement.outerHTML.slice(0, 80)`));
await shot('save-lap-ask');

const type = v => ev(`(() => { const i = document.getElementById('saveName'); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true })); })()`);
await type('a'); await until(`document.getElementById('saveMsg').textContent`, 5, 'the refusal');
check('a name too short is refused in place, by Enter in the field', /3 to 16/.test(await text('saveMsg') || '') && await seen('saveLap') && await ev(`!localStorage.getItem('apex.account')`), await text('saveMsg'));
check('letters typed in the field do not reach the game', await ev(`__apx.state === 'results'`), await ev('__apx.state'));
if (process.env.NOCLAIM) { check('no page errors', errs.length === 0, errs.slice(0, 3)); console.log(bad ? `FAILED: ${bad}` : 'all passed (no handle claimed)'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0); }

const name = 't_' +Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, 'x').padEnd(6, 'x');
await type(name); await until(`getComputedStyle(document.getElementById('savedLap')).display !== 'none'`, 8, 'the saved note');
check('a good name is claimed: the field goes, the note shows', !(await seen('saveLap')) && await seen('savedLap'), 0);
const said = await text('savedLine');
check('the note gives the name and the place', new RegExp(`Saved as ${name}\\. You are \\d+(st|nd|rd|th) of \\d+ at Monza\\.`).test(said || ''), said);
check('the code is shown', /^[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(await text('savedCode') || ''), (await text('savedCode') || '').length);
check('the browser is signed in with the name', await ev(`JSON.parse(localStorage.getItem('apex.account') || '{}').handle`) === name, 0);
const board = await ev(`fetch('/api/board?circuit=monza&fresh=1').then(r => r.json())`), row = board && board.laps.find(l => l.handle === name);
check('the lap is on the Monza leaderboard under the name', !!row && row.time === 99.123, row);
check('the keyboard is back on Race again', await ev(`document.activeElement && document.activeElement.dataset.result === 'again'`), await ev(`document.activeElement && document.activeElement.outerHTML.slice(0, 80)`));
check('the main menu line names the player', (await text('menuPlayer') || '').includes(name), await text('menuPlayer'));
await shot('save-lap-saved');

await ev(`document.querySelector('[data-result=again]').click(); 1`); await race();
check('at the next result neither the field nor the note is shown', !(await seen('saveLap')) && !(await seen('savedLap')), 0);
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
