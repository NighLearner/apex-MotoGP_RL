// The Assists screen, in a hidden copy of the game: every assist on for a new player, a saved driving level of the old
// settings carried over, Back on the road putting a lost car back when on and not when off, anti-lock brakes and traction
// control reaching TORCS's driver, and the assists kept for the next visit.
//   node tools/checks/assists-check.mjs [folder for pictures]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9661, PROF = '/tmp/browser-gp-assists-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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

const ast = () => ev(`[...document.querySelectorAll('#assistList .arow')].map(b => b.querySelector('b').textContent + ': ' + b.querySelector('em').textContent)`);
const row = (k, d) => ev(`document.querySelector('#assistList [data-a=${k}] [data-d="${d}"]').click(); 1`);
await open();
await ev(`document.querySelector('#menuList [data-go=settings]').click(); 1`); await sleep(300);
const S = await tiles('settingsTiles');
check('Settings shows seven choices, Assists first, at Beginner', (S || []).length === 7 && /^Assists: Beginner$/.test(S[0]), S);
await ev(`document.querySelector('#settingsTiles [data-tile=assists]').click(); 1`); await sleep(300);
const A = await ast();
check('the Assists list: Driving proficiency Beginner, then seven assists, each on', await ev(`__apx.state === 'assists'`) && JSON.stringify(A) === JSON.stringify(['Driving proficiency: Beginner', 'Steering assist: On', 'Braking assist: High', 'Anti-lock brakes: On', 'Traction control: On', 'Racing line: On', 'Back on the road: Automatic', 'Drive: Rear (RWD)', 'Grass and gravel: Forgiving']), A);
check('the help panel describes the first row', await ev(`document.getElementById('assistHelpText').textContent.startsWith('Sets every assist')`), 0);
await shot('assists');
await ev(`__apx.press('Escape'); 1`); await sleep(300);
check('Esc goes back to Settings', await ev(`__apx.state === 'settings'`), await ev('__apx.state'));
await ev(`__apx.press('Escape'); 1`); await sleep(300);
// a race: a car left off the road is put back while Back on the road is automatic
await ev(`document.getElementById('startRace').click(); 1`);
await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the cars to reach the grid');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); 1`);
for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
await ev('__apx.frames(300); 1');
check('anti-lock brakes and traction control are on in TORCS\'s driver', await ev(`__apx.S.tc.human.HCtx.ParamAbs === 1 && __apx.S.tc.human.HCtx.ParamAsr === 1`), 0);
const off = () => ev(`(() => { const T = __apx.S.T; __apx.S.tc.place(__apx.car.s, T.halfW + 4.5); __apx.frames(5); return { d: +__apx.car.d.toFixed(1), wheels: __apx.car.grassWheels }; })()`);
const o1 = await off(); check('the test puts the car on the grass', o1 && o1.wheels === 4, o1);
await ev('__apx.frames(300); 1');
check('after 5 s off the road nothing has happened yet', await ev(`__apx.car.grassWheels === 4 && getComputedStyle(document.getElementById('backTag')).display === 'none'`), await ev('__apx.car.d'));
await ev('__apx.frames(80); 1');
check('after 6 s the game puts it back in the middle of the road, with a note', await ev(`Math.abs(__apx.car.d) < 1.5 && __apx.car.grassWheels === 0 && getComputedStyle(document.getElementById('backTag')).display !== 'none'`), await ev(`({ d: __apx.car.d, wheels: __apx.car.grassWheels })`));
// switch assists off from the pause menu, mid-race
await ev(`__apx.press('Escape'); 1`); await sleep(200); await ev(`document.querySelector('[data-pause=settings]').click(); 1`); await sleep(200);
await ev(`document.querySelector('#settingsTiles [data-tile=assists]').click(); 1`); await sleep(200);
for (const k of ['back', 'abs', 'tc']) await row(k, -1);
await row('brake', -1);
const A2 = await ast();
check('the arrows switch Back on the road, ABS and TC off and the braking assist down to Medium, and proficiency reads Custom', A2[0] === 'Driving proficiency: Custom' && A2[6] === 'Back on the road: Off' && A2[3] === 'Anti-lock brakes: Off' && A2[4] === 'Traction control: Off' && A2[2] === 'Braking assist: Medium', A2);
await row('brake', 1); await row('brake', 1);
await ev(`__apx.press('Escape'); 1`); await sleep(200); await ev(`__apx.press('Escape'); 1`); await sleep(200); await ev(`document.querySelector('[data-pause=resume]').click(); 1`); await sleep(200);
await ev('__apx.frames(5); 1');
check('ABS and TC are now off in TORCS\'s driver', await ev(`__apx.S.tc.human.HCtx.ParamAbs === 0 && __apx.S.tc.human.HCtx.ParamAsr === 0`), 0);
const o2 = await off(); await ev('__apx.frames(480); 1');
check('with Back on the road off, a car left on the grass for 8 s is not moved', await ev(`__apx.car.grassWheels === 4`) && o2.wheels === 4, await ev(`({ d: __apx.car.d, wheels: __apx.car.grassWheels })`));
await open(); await ev(`document.querySelector('#menuList [data-go=settings]').click(); 1`); await sleep(300);
await ev(`document.querySelector('#settingsTiles [data-tile=assists]').click(); 1`); await sleep(300);
const A3 = await ast();
check('the assists are kept for the next visit (the arrow stops at High)', A3[2] === 'Braking assist: High' && A3[3] === 'Anti-lock brakes: Off' && A3[6] === 'Back on the road: Off', A3);
await row('prof', 1); const A5 = await ast();
check('one press on proficiency from Custom: Beginner, every assist back on', A5[0] === 'Driving proficiency: Beginner' && A5[3] === 'Anti-lock brakes: On' && A5[6] === 'Back on the road: Automatic', A5);
await row('prof', 1); await row('prof', 1); const A6 = await ast();
check('two more presses: Pro, only ABS and TC on, racing line off', A6[0] === 'Driving proficiency: Pro' && A6[1] === 'Steering assist: Off' && A6[2] === 'Braking assist: Off' && A6[3] === 'Anti-lock brakes: On' && A6[5] === 'Racing line: Off', A6);
await row('prof', -1); await row('prof', -1);
// an old saved driving level is carried over
await ev(`localStorage.removeItem('apex.set.ast'); localStorage.setItem('apex.set.drive', JSON.stringify('standard')); 1`);
await open(); await ev(`document.querySelector('#menuList [data-go=settings]').click(); 1`); await sleep(300);
await ev(`document.querySelector('#settingsTiles [data-tile=assists]').click(); 1`); await sleep(300);
const A4 = await ast();
check('a saved Standard level becomes Intermediate', A4[0] === 'Driving proficiency: Intermediate' && A4[2] === 'Braking assist: Low' && A4[8] === 'Grass and gravel: Realistic', A4);
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
