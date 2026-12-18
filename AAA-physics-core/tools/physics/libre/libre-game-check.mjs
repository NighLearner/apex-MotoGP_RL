// The ?phys=libre trial in a hidden copy of the game (real controllers hidden from it): it loads, the race starts, the car drives on
// real key presses (accelerate, steer, brake), Auto drive laps it with their driver, Reset puts it back, laps stay
// apart from the normal car's, and no script errors. Writes a few pictures.
// AI=1: a race against 5 AI cars on their physics instead (all moving on the road after 30 s, frame time).
//   node tools/physics/libre/libre-game-check.mjs [folder for pictures]      needs a dev server (BASE, default :5394)
import { spawn } from 'node:child_process';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
const PORT = 9671, PROF = '/tmp/browser-gp-libre-chrome', BASE = process.env.BASE || 'http://localhost:5394/', OUT = process.argv[2];
if (OUT) mkdirSync(OUT, { recursive: true });
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error'); return null; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (got !== undefined ? '  (' + JSON.stringify(got) + ')' : '')); if (!ok) bad++; };
const key = async (code, down) => cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: code.replace('Arrow', 'Arrow'), windowsVirtualKeyCode: { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 }[code] || 0 });
const drive = async (codes, secs) => { for (const c of codes) await key(c, true); await ev(`__apx.frames(${Math.round(secs * 60)}); 1`); for (const c of codes) await key(c, false); };
const car = () => ev(`(c => ({ kmh: +(c.vx * 3.6).toFixed(1), gear: c.gear, d: +c.d.toFixed(2), s: +c.s.toFixed(0), off: c.grassWheels, rpm: Math.round(c.rpm) }))(__apx.car)`);
const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };

await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'navigator.getGamepads = () => [];' }); // a hidden browser sees the Mac's real controllers: one with its stick held steered the car
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?phys=libre&circuit=monza&mute&nostats&notutor&nonews&nopodium' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
check('the trial tag says which physics', /LibreCorsa/.test(await ev(`document.getElementById('trialTag')?.textContent || ''`)), await ev(`document.getElementById('trialTag')?.textContent`));
check('the trial car is LibreCorsa\'s', await ev('!!__apx.S.tc.libre'));
const AI = process.env.AI === '1';
await ev(`localStorage.setItem('apex.libre.set.rivals', '${AI ? 10 : 0}'); localStorage.setItem('apex.set.rivals', '${AI ? 10 : 0}'); 1`);
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
await ev(`document.getElementById('startRace').click(); 1`);
await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the car to reach the grid');
if (AI) {
  check('5 AI cars, all on their physics', await ev('!!__apx.S.rivals && __apx.S.rivals.list.length === 5 && __apx.S.rivals.list.every(r => r.tc.libre)'), await ev('__apx.S.rivals && __apx.S.rivals.list.length'));
  await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); 1`);
  for (let k = 0; k < 80 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
  await ev('__apx.auto(true); 1'); const t0 = performance.now(); await ev('__apx.frames(60 * 30); 1'); const ms = (performance.now() - t0) / (60 * 30);
  const cars = await ev(`__apx.S.rivals.list.map(r => [Math.round(r.car.vx * 3.6), r.car.grassWheels, Math.round(r.car.s)])`);
  check('after 30 s every AI car is moving on the road', cars.every(c => c[0] > 40 && c[1] < 4), cars);
  console.log('   slipstream felt, drag share per car: ' + JSON.stringify(await ev('__apx.S.everyone.map(t => +t.sim.simu.towK.toFixed(2))')));
  console.log('   hidden browser: ' + ms.toFixed(1) + ' ms per frame with 6 cars (picture included)');
  await shot('5-ai-race');
  check('no script errors', errs.length === 0, errs.slice(0, 3));
  console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
}
check('no AI cars when Opponents is off', await ev('!__apx.S.rivals'));
await ev(`window.__steps = {}; const tc = __apx.S.tc, st = tc.step; tc.step = (i, h) => { const k = [h ? 'held' : 'free', 'auto' in i ? 'auto ' + i.auto : 'player', i.accel ? 'accel' : '-', i.left ? 'left' : '', i.right ? 'right' : '', i.steer !== undefined ? 'stick ' + i.steer : '', i.wheel !== undefined ? 'wheel ' + i.wheel : '', __apx.state].join(' '); __steps[k] = (__steps[k] || 0) + 1; return st(i, h); }; 1`); // every input the car is given, for a failure's report
await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); 1`);
for (let k = 0; k < 80 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
check('the lights go out and the race starts', await ev('__apx.state') === 'drive', await ev('__apx.state'));
await shot('1-start');
await drive(['ArrowUp'], 4); const a = await car(); await shot('2-four-seconds-flat-out');
check('4 s flat out on keys: it goes', a.kmh > 120, a); if (a.kmh <= 120) console.log('   inputs so far: ' + JSON.stringify(await ev('__steps')));
await drive(['ArrowUp', 'ArrowRight'], 0.6); const b = await car();
check('a right key moves it right', b.d < a.d - 0.3, { before: a.d, after: b.d });
await drive(['ArrowUp', 'ArrowLeft'], 0.6);
await ev(`__apx.S.tc.place(__apx.S.T.len - 200, 0); __apx.frames(10); 1`); await drive(['ArrowUp'], 3); // on the main straight, on the road
const v0 = (await car()).kmh, trace = [];
await key('ArrowDown', true);
for (let k = 0; k < 6; k++) { await ev('__apx.frames(12); 1'); trace.push(await ev(`(c => [+(c.vx * 3.6).toFixed(0), +c.brk.toFixed(2), +c.thr.toFixed(2), c.grassWheels, +(__apx.S.tc.raw.telemetry.steering).toFixed(2)])(__apx.car)`)); }
await key('ArrowDown', false); const c = await car(); await shot('3-braking'); console.log('   braking, every 0.2 s [km/h, brake, throttle, wheels off, steering]: ' + JSON.stringify(trace));
check('the brake key slows it hard on the road', trace.every(r => r[3] === 0) && c.kmh < v0 - 70, { from: v0, to: c.kmh });
await ev(`__apx.S.tc.place(__apx.car.s, 0); __apx.frames(30); 1`); check('Reset puts it back on the road', (await car()).off === 0, await car());
await ev(`__apx.auto(true); 1`); const s0 = (await car()).s; await ev('__apx.frames(60 * 40); 1'); const e = await car(); await shot('4-auto-drive');
check('Auto drive (their driver) runs on', e.kmh > 80 && e.s !== s0, e);
check('laps are kept apart from the normal car\'s', await ev(`Object.keys(localStorage).filter(k => k.startsWith('apex.laps.')).length === 0`), await ev(`Object.keys(localStorage).filter(k => /laps/.test(k))`));
await ev(`__apx.auto(false); 1`);
check('no script errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? bad + ' failed' : 'all passed');
process.exit(bad ? 1 : 0);
