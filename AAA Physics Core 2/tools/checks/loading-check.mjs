// Loading rings: with every answer from the server slowed to 2 s, each screen that waits for the server shows its ring, then its contents.
//   node tools/checks/loading-check.mjs        dev server on 5391 (or BASE)
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
const PORT = 9667, PROF = '/tmp/browser-gp-loading-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(expr.slice(0, 60) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return null; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what + ' | ' + errs.slice(0, 3).join(' | ') + ' | state ' + await ev('window.__apx && __apx.state')); };
await cmd('Runtime.enable'); await cmd('Page.enable');
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
await cmd('Network.enable');
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor' });
await until(`window.__apx && __apx.state === 'title'`, 180, 'the title');
await ev(`__apx.show('menu'); 1`); await sleep(800);
// slow only the server's answers (/api/...), not the game's own files
await cmd('Fetch.enable', { patterns: [{ urlPattern: '*/api/*' }] });
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Fetch.requestPaused') setTimeout(() => cmd('Fetch.continueRequest', { requestId: m.params.requestId }), 2000); });
const ring = sel => ev(`!!document.querySelector(${JSON.stringify(sel + ' .loadRing')})`);
await ev(`__apx.open('hub'); 1`); await sleep(500);
check('Player hub: the ring while players load', await ring('#hubList'), 0);
await until(`!!document.querySelector('#hubList button[data-h]')`, 15, 'the players'); check('Player hub: then the players, no ring', !(await ring('#hubList')), 0);
await ev(`document.querySelector('#hubList button[data-h]').click(); 1`); await sleep(500);
check('profile: the ring while it loads', await ring('#proBig'), 0);
await until(`document.getElementById('proLv').textContent.startsWith('Level')`, 15, 'the profile'); check('profile: then the numbers', !(await ring('#proBig')), 0);
await ev(`__apx.open('board'); 1`); await sleep(500);
check('leaderboard: the ring while it loads', await ring('#boardTable'), 0);
await until(`!document.querySelector('#boardTable .loadRing')`, 15, 'the board'); check('leaderboard: then the board', true, 0);
await ev(`__apx.open('multi'); 1`); await sleep(500);
check('multiplayer: the ring while open rooms load, not "No room is waiting"', await ring('#mpRooms'), await ev(`document.getElementById('mpRooms').textContent`));
await until(`!document.querySelector('#mpRooms .loadRing')`, 15, 'the rooms list'); check('multiplayer: then the list or "No room is waiting"', /room/i.test(await ev(`document.getElementById('mpRooms').textContent`)), 0);
check('no page errors', !errs.length, errs);
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
