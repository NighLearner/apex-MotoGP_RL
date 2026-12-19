// A controller in a hidden copy of the game, with made-up pads in place of a real one: first a plain USB gamepad as a
// Mac browser reports it (no standard layout: 15 buttons, 10 axes, the d-pad as one axis, the triggers as axes 3 and 4
// and as buttons 9 and 8), then a pad in the standard layout. RT must drive and never pause; Start must pause.
// Then the controller on screen (a setting): the drawing follows the pad.
//   node tools/checks/pad-check.mjs [folder for a picture]       needs the dev server on port 5391 (or BASE=...); about a minute
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
const PORT = 9681, PROF = '/tmp/browser-gp-pad-chrome', BASE = process.env.BASE || 'http://localhost:5391/', OUT = process.argv[2];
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
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
// the made-up pad: __usb() makes it the plain USB gamepad (its trigger axes read 0 until first touched), __std() the standard one
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{
  const mk = (id, mapping, nb, axes) => ({ id, mapping, connected: true, index: 0, timestamp: 0, buttons: Array.from({ length: nb }, () => ({ pressed: false, touched: false, value: 0 })), axes });
  window.__usb = () => { window.__pad = mk('Ares (Vendor: 2563 Product: 0526)', '', 15, [0, 0, 0, 0, 0, 0, 0, 0, 0, 1.29]); };
  window.__std = () => { window.__pad = mk('Standard pad', 'standard', 17, [0, 0, 0, 0]); };
  // a PlayStation 5 pad as Firefox lists it: no standard layout, and the same count of buttons and axes as the USB gamepad above
  window.__ps = () => { window.__pad = mk('054c-0ce6-DualSense Wireless Controller', '', 15, [0, 0, 0, -1, -1, 0, 0, 0, 0, 1.29]); };
  // something else listed first that is not the controller in the player's hands
  window.__other = mk('Some other device', '', 4, [0, 0]); window.__two = false;
  window.__usb(); navigator.getGamepads = () => window.__two ? [Object.assign(window.__other, { index: 0 }), Object.assign(window.__pad, { index: 1 })] : [window.__pad];
  try { localStorage.setItem('apex.set.rivals', '0'); } catch {}
}` });
const btn = (i, on) => ev(`__pad.buttons[${i}].pressed = ${on}; __pad.buttons[${i}].value = ${on ? 1 : 0}; 1`);
const tap = async i => { await btn(i, true); await sleep(160); await btn(i, false); await sleep(160); };
const axis = (i, v) => ev(`__pad.axes[${i}] = ${v}; 1`);
const hat = async v => { await axis(9, v); await sleep(160); await axis(9, 1.29); await sleep(160); };
const state = () => ev(`__apx.state`), kmh = () => ev(`Math.round(__apx.car.vx * 3.6) || 0`), focus = () => ev(`(document.activeElement.dataset.go || document.activeElement.id || '')`);
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nolineup&nopodium&circuit=monza' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');

// ── the plain USB gamepad, as a Mac browser reports it ──
await tap(0);
check('title: A (its button 0) goes in', await state() === 'menu', await state());
check('the menu starts on Single player', await focus() === 'single', await focus());
await hat(0.14); check('d-pad down (its one d-pad axis): Multiplayer', await focus() === 'multi', await focus());
await hat(-1); check('d-pad up: Single player again', await focus() === 'single', await focus());
await tap(9); check('RT as a button (its button 9) does nothing in the menu', await state() === 'menu' && await focus() === 'single', [await state(), await focus()]);
await tap(11); check('Start (its button 11) chooses, like A', await state() === 'single', await state());
await tap(1); check('B (its button 1) goes back', await state() === 'menu', await state());
await ev(`__apx.startGrid(); 1`); await until(`__apx.state === 'drive'`, 30, 'the lights'); await sleep(1500);
check('on the grid with the triggers never touched (their axes read 0): the car stands still', Math.abs(await kmh()) < 3, await kmh());
await btn(9, true); await sleep(2500);
check('RT pressed, before its axis has been seen at rest: its button drives, and nothing pauses', await state() === 'drive' && await kmh() > 25, [await state(), await kmh()]);
await btn(9, false); await axis(3, -1); await axis(4, -1); await sleep(300);
const v0 = await kmh(); await axis(3, 1); await btn(9, true); await sleep(1200); const v1 = await kmh(); // not for longer: nobody is steering, and near the road's edge the driving level's help slows the car
check('RT fully pressed (axis 3 and button 9 together): faster, still driving', await state() === 'drive' && v1 > v0 + 20, [await state(), v0, v1]);
await axis(3, -1); await btn(9, false); await axis(4, 1); await btn(8, true); await sleep(1200); const v2 = await kmh();
check('LT fully pressed (axis 4 and button 8): the car brakes', v2 < v1 * 0.6, [v1, v2]);
await axis(4, -1); await btn(8, false); await sleep(200);
const v3 = await kmh(); await axis(3, -0.2); await sleep(1200); const v4 = await kmh(); // 40% of the trigger's travel, below where its button clicks
check('RT part pressed (axis only): the car pulls away gently, still driving', await state() === 'drive' && v4 > v3 + 5, [await state(), v3, v4]);
await axis(3, -1);
await tap(11); check('Start: paused', await state() === 'pause', await state());
await tap(11); check('Start again: back in the race', await state() === 'drive', await state());
await tap(10); check('Back (its button 10) is taken as Back, not as a stick click: still driving', await state() === 'drive', await state());

// ── the controller on screen ──
const pv = () => ev(`(() => { const e = id => document.getElementById(id), on = id => e(id).classList.contains('on'); return { shown: getComputedStyle(e('padView')).display !== 'none', rt: +e('pvRT').getAttribute('height'), lt: +e('pvLT').getAttribute('height'), a: on('pvA'), x: on('pvX'), left: on('pvLeft'), start: on('pvStart'), lsx: +e('pvLS').getAttribute('cx'), lsy: +e('pvLS').getAttribute('cy') }; })()`);
check('the controller is not drawn on screen unless asked for', !(await pv()).shown, await pv());
await tap(11); await ev(`document.querySelector('[data-pause=settings]').click(); 1`); await sleep(300); await ev(`document.querySelector('#settingsTiles [data-tile=more]').click(); 1`); await sleep(300);
await ev(`document.querySelector('#moreTiles [data-tile=padView]').click(); 1`); await sleep(200);
check('More settings: Controller on screen, switched on', /On/.test(await ev(`document.querySelector('#moreTiles [data-tile=padView]').innerText`) || ''), 0);
await tap(1); await tap(1); await tap(11); await sleep(300);
let P = await pv();
check('back in the race it is drawn, at rest: no trigger filled, the stick in the middle', await state() === 'drive' && P.shown && P.rt === 0 && P.lt === 0 && P.lsx === 40 && P.lsy === 47 && !P.a, [await state(), P]);
await axis(3, 1); await btn(9, true); await btn(3, true); await axis(0, 1); await axis(9, 0.71); await sleep(250); P = await pv();
check('RT full, X held, stick right, d-pad left: the drawing shows each of them', P.rt === 15 && P.lt === 0 && P.x && !P.a && P.left && P.lsx === 46 && !P.start, P);
if (OUT) { const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/controller-on-screen.jpg`, Buffer.from(r.result.data, 'base64')); }
await axis(3, 0); await btn(9, false); await btn(3, false); await axis(0, 0); await axis(9, 1.29); await axis(4, 0.5); await sleep(250); P = await pv();
check('RT half, LT three quarters: the bars are part filled', Math.abs(P.rt - 7.5) < 0.2 && Math.abs(P.lt - 11.3) < 0.2 && !P.x && !P.left, P);
await axis(3, -1); await axis(4, -1); await sleep(200);

// ── a pad in the standard layout: as before ──
await ev(`__std(); 1`); await sleep(300);
await tap(9); check('standard pad: Start (button 9) pauses', await state() === 'pause', await state());
await tap(9); check('and resumes', await state() === 'drive', await state());
const s0 = await kmh(); await ev(`__pad.buttons[7].value = 1; __pad.buttons[7].pressed = true; 1`); await sleep(2500); const s1 = await kmh();
check('standard pad: RT (button 7) drives', await state() === 'drive' && s1 > s0 + 20, [s0, s1]);
await ev(`__pad.buttons[7].value = 0; __pad.buttons[7].pressed = false; 1`); await sleep(300);

// ── a PlayStation pad that the browser passes through raw: left as it comes, not turned round like the USB gamepad ──
await ev(`__ps(); 1`); await sleep(300);
await tap(9); check('PlayStation pad, raw: its button 9 (Options) pauses, as it did before', await state() === 'pause', await state());
await tap(9); check('and resumes', await state() === 'drive', await state());
const p0 = await kmh(); await btn(7, true); await sleep(1500); const p1 = await kmh(); await btn(7, false);
check('its button 7 (R2) drives', await state() === 'drive' && p1 > p0 + 15, [p0, p1]);

// ── two things listed as controllers: the one with a button down is the one read ──
await ev(`__std(); __two = true; 1`); await sleep(300);
await tap(9); check('another device is listed first: Start on the real pad still pauses', await state() === 'pause', await state());
await tap(9); check('and resumes', await state() === 'drive', await state());
const t0 = await kmh(); await ev(`__pad.buttons[7].value = 1; __pad.buttons[7].pressed = true; 1`); await sleep(1500); const t1 = await kmh();
check('and its RT drives', await state() === 'drive' && t1 > t0 + 15, [t0, t1]);
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
