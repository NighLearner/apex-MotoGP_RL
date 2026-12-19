// The unsaved lap on the leaderboard, in a hidden copy of the game: a player with no handle and no lap sees only a note;
// with a lap, that lap stands in the table marked as not saved, with a field to save it; a bad name is refused in place;
// a good one is claimed, the lap goes on the board, and the Player screen shows the code.
//   node tools/checks/board-save-check.mjs [folder for a picture]        needs the dev server on port 5391
// It claims one handle (t_ and six letters) on whichever leaderboard BASE points at: keep that to this Mac.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9661, PROF = '/tmp/browser-gp-board-save-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
const board = async () => { await ev(`document.querySelector('[data-go=board]').click(); 1`); await until(`__apx.state === 'board' && !/Loading/.test(document.getElementById('boardSub').textContent)`, 15, 'the leaderboard'); return ev(`document.getElementById('boardMain').innerText.replace(/\\s+/g, ' ')`); };
const menu = () => ev(`__apx.press('Escape'); 1`);
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&pr=0.5&circuit=monza' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`__apx.renderer.setAnimationLoop(null); document.getElementById('titleGo').click(); 1`); await sleep(300);

let text = await board();
check('no lap and no handle: a note, no field, no unsaved row', /Set a clean lap here, then put a name on it/.test(text || '') && await ev(`!document.getElementById('boardGo') && !document.querySelector('#boardTable .unsaved')`), text);
await menu(); await ev(`localStorage.setItem('apex.gp26.laps.monza', JSON.stringify([{ t: 99.123, at: '2026-11-25', info: { setup: [11,7,65,9,7,56,95] } }])); 1`);
text = await board();
const row = await ev(`(() => { const r = document.querySelector('#boardTable .unsaved'); return r && r.innerText.replace(/\\s+/g, ' '); })()`);
check('with a lap: it stands on the board, marked as not saved', /You \(not saved\)/.test(row || '') && /1:39\.123/.test(row || ''), row);
const rows = await ev(`[...document.querySelectorAll('#boardTable .card:not(.open) .t, #boardTable tr:not(.gapline) td.t')].map(r => r.textContent)`), secs = (rows || []).map(v => { const [m, s] = v.split(':'); return +m * 60 + +s; });
check('the board is still in order, quickest first', secs.length > 0 && secs.every((v, i) => !i || v >= secs[i - 1]), rows);
check('the note and the field are shown', /is not saved\. Put a name on it/.test(text || '') && await ev(`!!document.getElementById('boardName') && !!document.getElementById('boardGo')`), text);
if (OUT) { const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); writeFileSync(`${OUT}/board-unsaved.jpg`, Buffer.from(r.result.data, 'base64')); }
const type = v => ev(`(() => { const i = document.getElementById('boardName'); i.focus(); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true, cancelable: true })); })()`);
await type('a'); await until(`document.getElementById('boardMsg').textContent`, 5, 'the refusal');
check('a name too short is refused in place', /3 to 16/.test(await ev(`document.getElementById('boardMsg').textContent`) || '') && await ev(`__apx.state === 'board' && !localStorage.getItem('apex.account')`), 0);
// on the live site: NOCLAIM=1 BASE=https://f1.honkpop.com/ stops here, before a handle is claimed
if (process.env.NOCLAIM) { check('no page errors', errs.length === 0, errs.slice(0, 3)); console.log(bad ? `FAILED: ${bad}` : 'all passed (no handle claimed)'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0); }
const name = 't_' +Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, 'x').padEnd(6, 'x');
await type(name); await until(`__apx.state === 'account'`, 8, 'the Player screen');
check('a good name is claimed and the Player screen shows the name and its code', await ev(`document.getElementById('accName').textContent`) === name && /^[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(await ev(`document.getElementById('accCode').textContent`) || ''), await ev(`document.getElementById('accName').textContent`));
const live = await ev(`fetch('/api/board?circuit=monza&fresh=1').then(r => r.json())`), mine = live && live.laps.find(l => l.handle === name);
check('the lap and original setup are on the Monza leaderboard under the name', !!mine && mine.time === 99.123 && mine.info?.setup?.join() === '11,7,65,9,7,56,95', mine);
await ev(`document.getElementById('accDone').click(); 1`); text = await board();
check('back on the board: the row is marked as the player, nothing is unsaved, no field', await ev(`!document.querySelector('#boardTable .unsaved') && !document.getElementById('boardGo') && [...document.querySelectorAll('#boardTable .me')].some(r => r.textContent.includes(${JSON.stringify(name)}))`), text);
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
