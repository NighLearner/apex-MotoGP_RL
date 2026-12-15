// Track limits in a race, in a hidden copy of the game: four wheels off at speed is a warning, the third shows the black
// and white flag, each after that adds 5 s, one trip counts once, and the penalty goes on the race time.
//   node tools/checks/limits-check.mjs [folder for pictures]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9663, PROF = '/tmp/browser-gp-limits-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(expr.slice(0, 60) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what + ' | ' + errs.join(' | ')); };
const shot = async name => { if (!OUT) return; await sleep(300); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const tiles = holder => ev(`[...document.querySelectorAll('#${holder} .tile')].map(b => b.querySelector('b').textContent + ': ' + b.querySelector('em').textContent)`);
const open = async () => { await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nopodium' }); await sleep(500); await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load'); await ev(`document.getElementById('titleGo').click(); 1`); await sleep(300); };
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });


await open();
await ev(`localStorage.setItem('apex.set.ast', JSON.stringify({ steer: 1, brake: 3, abs: 1, tc: 1, back: 0, grass: 1 })); localStorage.setItem('apex.set.laps', '10'); 1`); await open();
await ev(`document.getElementById('startRace').click(); 1`);
await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the cars to reach the grid');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); 1`);
for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
await ev('__apx.frames(400); 1');
const trip = async () => {
  await ev(`__apx.auto(true); for (let i = 0; i < 1200 && (__apx.car.vx < 40 || i < 240); i++) __apx.frames(1); __apx.auto(false); __apx.key('ArrowUp', true); __apx.key('ArrowRight', true); 1`);
  const v = await ev(`(() => { let v = 0; for (let i = 0; i < 240 && __apx.car.grassWheels < 4; i++) { v = __apx.car.vx; __apx.frames(1); } return Math.round(v * 3.6); })()`);
  await ev(`__apx.key('ArrowUp', false); __apx.key('ArrowRight', false); __apx.frames(38); 1`);
  const r = await ev(`({ warn: __apx.race.warn, pen: __apx.race.pen, note: document.getElementById('decision').textContent, kind: document.getElementById('decision').className })`);
  await ev(`__apx.S.tc.place(__apx.car.s, 0); __apx.frames(150); 1`); return { ...r, kmh: v };
};
const r1 = await trip(); check('first trip off at speed: warning 1 of 3', r1.warn === 1 && r1.pen === 0 && /Warning.*1 \/ 3/.test(r1.note), r1);
const r2 = await trip(); check('second: warning 2 of 3', r2.warn === 2 && /Warning.*2 \/ 3/.test(r2.note), r2);
const r3 = await trip(); check('third: black and white flag', r3.warn === 3 && r3.kind === 'flag' && /black and white/i.test(r3.note), r3); await shot('flag');
const r4 = await trip(); check('fourth: +5 s penalty', r4.warn === 4 && r4.pen === 5 && r4.kind === 'pen', r4); await shot('penalty');
const r5 = await trip(); check('fifth: 10 s in all', r5.pen === 10, r5);
await ev(`__apx.frames(10); 1`);
const fin = await ev(`(() => { __apx.finish(); return { fin: __apx.race.finish, pen: __apx.race.pen, card: document.getElementById('finishTime').textContent }; })()`);
check("the penalty is on the race time and on the finish card", fin.pen === 10 && /incl\. 10 s penalty/.test(fin.card), fin);
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
