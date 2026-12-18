// The end of a single-player race, in a hidden copy of the game: the flag, the finish shot with the car slowing by
// itself, then the result; and Enter skipping the shot. The race itself is cut short (the test hook __apx.finish()).
//   node tools/checks/finish-check.mjs [folder for two pictures]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9653, PROF = '/tmp/browser-gp-finish-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nopodium' }); // nopodium: without the award ceremony, which has its own check (podium-check.mjs)
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
const race = async () => {
  await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the cars to reach the grid');
  await ev(`__apx.renderer.setAnimationLoop(null); __apx.auto(true); __apx.startGrid(); 1`);
  for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
  await ev('__apx.frames(420); 1'); // seven seconds of racing
};
await ev(`document.getElementById('startRace').click(); 1`); await race();
check('the race is on', await ev(`__apx.state === 'drive' && !!__apx.race && !__apx.after`), await ev('__apx.state'));
const v0 = await ev('__apx.car.vx'); await ev('__apx.auto(false); __apx.finish(); __apx.frames(2); 1');
check('at the flag the player is out of the race and still on the driving screen', await ev(`__apx.state === 'drive' && __apx.after && __apx.after.why === 'finish'`), await ev('__apx.state'));
check('the finish card shows, the dials and the tower are hidden', await ev(`(() => { const s = id => getComputedStyle(document.getElementById(id)).display; return s('finishCard') === 'block' && s('dial') === 'none' && s('lap') === 'none' && s('tower') === 'none'; })()`), await ev(`document.getElementById('hud').className`));
const card = await ev(`document.getElementById('finishCard').innerText.replace(/\\s+/g, ' ')`);
check('the card gives a place and a time', /Finish .*(st|nd|rd|th) of 11 · \d+:\d\d\.\d{3}/i.test(card || ''), card);
await ev('__apx.frames(150); 1'); await shot('finish-shot');
const cam = await ev(`(() => { const a = __apx.after, c = __apx.view.root.parent && document.querySelector('canvas'); return { t: +a.t.toFixed(2) }; })()`);
check('2.5 s on, the finish shot is still playing', await ev(`__apx.state === 'drive' && __apx.after.t > 2.4 && __apx.after.t < 2.7`), cam);
await ev('__apx.frames(190); 1');
const v1 = await ev('__apx.car.vx');
check('after 5.5 s the result is on screen', await ev(`__apx.state === 'results'`), await ev('__apx.state'));
check('the car slowed down by itself', v1 < v0 * 0.9 && v1 > 3, { atFlag: v0, after: v1 });
const rows = await ev(`[...document.querySelectorAll('#resultsTable tr')].map(r => r.innerText.replace(/\\s+/g, ' '))`);
check('the result lists 11 cars, the player marked', (rows || []).length === 12 && rows.some(r => /\(you\)/.test(r)), rows);
check('every car has a time', (rows || []).slice(1).every(r => /\d:\d\d\.\d{3}$|\+\d+\.\d{3}$/.test(r)), rows);
check('the first button shown has the keyboard, and it is Race again', await ev(`document.activeElement && document.activeElement.dataset.result === 'again'`), await ev(`document.activeElement && document.activeElement.outerHTML.slice(0, 80)`));
check('Watch the race and Back to the room are hidden when alone', await ev(`['watch', 'room'].every(k => document.querySelector('[data-result=' + k + ']').classList.contains('hidden'))`), 0);
await shot('result');
// again, and Enter skips the shot
await ev(`document.querySelector('[data-result=again]').click(); 1`); await race();
check('a new race starts clean: no finish card, dials back', await ev(`(() => { const s = id => getComputedStyle(document.getElementById(id)).display; return !__apx.after && s('finishCard') === 'none' && s('dial') !== 'none'; })()`), await ev(`document.getElementById('hud').className`));
await ev('__apx.finish(); __apx.frames(30); 1');
check('half a second after the flag the shot is playing', await ev(`__apx.state === 'drive'`), await ev('__apx.state'));
await ev(`__apx.press('Enter'); __apx.frames(2); 1`);
check('Enter skips the shot: the result is on screen', await ev(`__apx.state === 'results'`), await ev('__apx.state'));
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
