// The lap clock across two races in one visit, in a hidden copy of the game. A fault (23 to 25 Nov 2026) left the first
// race's clock running into the second, so the second race's first lap was timed below zero and stored as the player's
// best. This checks that each race starts its clock afresh, and that a stored lap of 20 s or less (nobody laps any
// circuit that fast) is dropped when laps are read, so browsers that hold such a lap heal themselves.
//   node tools/checks/lap-clock-check.mjs        needs the dev server on port 5391 (or BASE=...)
// It claims no handle and sends no laps, so it is safe against the live site.
// It claims no handle and sends no laps, so it is safe against the live site.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9669, PROF = '/tmp/browser-gp-lapclock-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
const shot = async name => { if (!OUT) return; await sleep(700); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const press = code => ev(`__apx.press(${JSON.stringify(code)}); 1`);
const step = n => ev(`__apx.frames(${n}); 1`);
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
// what a browser hit by the fault holds: a lap below zero ahead of a real one, and a ghost of the same; no AI cars, for speed
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('apex.laps.monza', JSON.stringify([{ t: -474.123, at: '2026-11-25' }, { t: 83.456, at: '2026-11-24' }])); localStorage.setItem('apex.ghost.monza', JSON.stringify({ t: -474.123, f: [0, 0, 0, 0, 0, 0] })); localStorage.setItem('apex.set.rivals', '0'); }` });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`document.getElementById('titleGo').click(); 1`); await sleep(400);
check('the menu card shows the real best lap, not the one below zero', /your best 1:23\.456/.test(await ev(`document.getElementById('againFacts').textContent`) || ''), await ev(`document.getElementById('againFacts').textContent`));
check('the lap below zero is gone from the browser\'s store', await ev(`localStorage.getItem('apex.laps.monza')`) === JSON.stringify([{ t: 83.456, at: '2026-11-24' }]), await ev(`localStorage.getItem('apex.laps.monza')`));
check('and so is its ghost', await ev(`localStorage.getItem('apex.ghost.monza')`) === null, await ev(`(localStorage.getItem('apex.ghost.monza') || '').slice(0, 40)`));
const race = async () => { // from the menu to the car driving itself over the start line
  await ev(`document.getElementById('menuAgain').click(); 1`); await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 60, 'the session');
  await ev(`__apx.renderer.setAnimationLoop(null); __apx.auto(true); __apx.startGrid(); 1`);
  const atGrid = await ev(`JSON.stringify(__apx.lapClock)`);
  for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await step(30);
  return atGrid;
};
const g1 = await race();
check('first race, on the grid: no lap being timed', JSON.parse(g1).start === -1, g1);
for (let k = 0; k < 80 && await ev(`__apx.lapClock.start`) < 0; k++) await step(30);
check('first race: the clock starts as the car crosses the line', await ev(`__apx.lapClock.start`) > 0, await ev(`__apx.lapClock.start`));
await step(600); // ten seconds into the lap
const t1 = await ev(`document.getElementById('lapT').textContent`);
check('ten seconds on, the lap clock reads about ten seconds', /^0:(09|10|11)\./.test(t1 || ''), t1);
await press('Escape'); await ev(`document.querySelector('[data-pause=quit]').click(); 1`); await until(`__apx.state === 'menu'`, 10, 'the menu');
const g2 = await race();
check('second race, on the grid: the clock is back to nothing', JSON.parse(g2).start === -1 && JSON.parse(g2).best === 83.456, g2);
await step(20); const t2 = await ev(`document.getElementById('lapT').textContent`);
check('before the line the lap clock shows no time below zero', !/-/.test(t2 || ''), t2);
for (let k = 0; k < 80 && await ev(`__apx.lapClock.start`) < 0; k++) await step(30);
await step(300); const t3 = await ev(`document.getElementById('lapT').textContent`);
check('five seconds into the second race\'s first lap, the clock reads about five seconds', /^0:0[4-6]\./.test(t3 || ''), t3);
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
