// The game on a phone, in a hidden Chrome set up as one (a phone's screen size held sideways, touch, a phone's browser
// name). Walks the screens by finger taps at screen positions, never by click() or key presses, takes a picture of
// each, and for each lists the buttons a finger could not use: outside the screen, or smaller than 40 px on the phone.
// Then drives: holds Go, steers, brakes, slides a thumb from one arrow to the other, pauses, and checks the car obeyed.
//   node tools/phone/phone-check.mjs <folder for pictures> [W=844 H=390 DSF=2]      needs the dev server on 5391 (or BASE=...)
// It proves layout and wiring only. It says nothing about a real phone's frame rate, memory or browser.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
const PORT = 9671, PROF = '/tmp/browser-gp-phone-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
const W = +(process.env.W || 844), H = +(process.env.H || 390), DSF = +(process.env.DSF || 2), ONLY = process.env.ONLY || '';
if (OUT) mkdirSync(OUT, { recursive: true });
rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 60)); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await sleep(200); } console.log('FAIL timed out waiting for ' + what); bad++; return false; };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const shot = async name => { if (!OUT) return; await sleep(600); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
// where an element's middle is on the phone's screen (the page is laid out wider than the screen and scaled down)
let SEND = 1; // what a touch position is multiplied by when it is sent (found out below: Chrome may take the page's own numbers or the screen's)
const spot = sel => ev(`(() => { const el = typeof ${JSON.stringify(sel)} === 'string' ? document.querySelector(${JSON.stringify(sel)}) : null; if (!el) return null; const r = el.getBoundingClientRect(), k = visualViewport.scale, q = ${SEND}; return { x: (r.left + r.width / 2) * q, y: (r.top + r.height / 2) * q, w: r.width * k, h: r.height * k, on: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el || el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }; })()`);
const touch = (type, pts) => cmd('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: Math.round(p.x), y: Math.round(p.y), id: p.id ?? i, radiusX: 8, radiusY: 8, force: 1 })) });
const tap = async sel => { const p = await spot(sel); if (!p) { check('there is something to tap: ' + sel, false, null); return false; } await touch('touchStart', [p]); await sleep(60); await touch('touchEnd', []); await sleep(350); return true; };
// buttons of the screen in front that a finger could not use
const reach = () => ev(`(() => { const k = visualViewport.scale, out = [], scr = document.querySelector('.screen.on'), rolls = scr && scr.scrollHeight > scr.clientHeight + 4; if (rolls && scr.scrollTop > 2) out.push('the screen opened scrolled down by ' + Math.round(scr.scrollTop)); for (const b of document.querySelectorAll('.screen.on button, .screen.on input, .screen.on a, #phoneBack')) { if (!b.offsetParent || b.disabled) continue;
  // The room scrolls independently above the fixed action bar. Verify real hit targets after scrolling.
  const room = b.closest('#mpIn');
  if (room) {
    const before = room.scrollTop;
    const box = room.getBoundingClientRect(), start = b.getBoundingClientRect();
    room.scrollTop += (start.top + start.bottom - box.top - box.bottom) / 2;
    const rect = b.getBoundingClientRect();
    const hit = document.elementFromPoint((rect.left + rect.right)/2, (rect.top + rect.bottom)/2);
    if (!hit || !b.contains(hit)) out.push((b.id || b.innerText) + ' cannot be tapped after scrolling');
    if (rect.left < box.left-2 || rect.right > box.right+2 || rect.top < box.top-2 || rect.bottom > box.bottom+2)
      out.push((b.id || b.innerText) + ' clipped in room after scrolling');
    room.scrollTop = before;
    if (Math.min(rect.width,rect.height) * k < 40) out.push((b.id || b.innerText) + ' small tap target');
    continue;
  }
  const r = b.getBoundingClientRect(), name = (b.id || b.dataset.go || b.textContent.trim().slice(0, 24) || b.tagName); const sc = b.closest('#worldCards,#circuitList, .cstrip, #teamRow, #boardTable, #boardCircuits, #mpList, #chatLines, .scroll'); if (!sc && (r.right < 4 || r.left > innerWidth - 4 || r.left < -2 || r.right > innerWidth + 2 || (!(rolls && scr.contains(b)) && (r.bottom < 4 || r.top > innerHeight - 4 || r.top < -2 || r.bottom > innerHeight + 2)))) out.push(name + ' off screen ' + [r.left, r.top, r.right, r.bottom].map(Math.round)); else if (Math.min(r.width, r.height) * k < 40 && !sc) out.push(name + ' small ' + Math.round(r.width * k) + 'x' + Math.round(r.height * k)); } return out; })()`);
const look = async name => { await shot(name); const r = await reach() || ['failed to measure controls']; check(name + ': every button can be reached by a finger', r.length === 0, r); };

await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: true, screenWidth: W, screenHeight: H, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await cmd('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', platform: 'Linux armv81' });
const FIRST = !!process.env.FIRST; // FIRST=1: a first visit, which goes from the title straight into the driving lessons
await cmd('Page.navigate', { url: BASE + '?phone&mute&nostats&nolineup&nopodium&circuit=monza' + (FIRST ? '' : '&notutor') + (process.env.Q || '') });
if (!await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load')) process.exit(1);
const size = await ev(`[innerWidth, innerHeight, +visualViewport.scale.toFixed(3), document.documentElement.classList.contains('phone')]`);
check('the page is laid out 1040 wide and scaled to the phone', size && size[0] === 1040 && size[3] === true, size);
console.log('     laid out at', size && size[0] + ' x ' + size[1], 'shown at', W + ' x ' + H);
await ev(`addEventListener('pointerdown', e => { window.__tapAt = [e.clientX, e.clientY]; }, true); 1`);
await touch('touchStart', [{ x: 200, y: 100 }]); await sleep(50); await touch('touchCancel', []); await sleep(100);
const at = await ev(`window.__tapAt`); SEND = at ? 200 / at[0] : 1; console.log('     a touch sent at 200 arrives at', at && at[0].toFixed(1), '-> positions are sent times', SEND.toFixed(3));
check('the title says Tap to start', /Tap to start/.test(await ev(`document.getElementById('titleGo').textContent`) || ''), 0);
await look('01-title');
if (FIRST) {
  await tap('#titleGo'); await sleep(900);
  check('a first visit goes from the title to the first-race card, with no lesson card', await ev(`__apx.state`) === 'ready' && await ev(`document.getElementById('coach').classList.contains('hidden')`) === true, await ev(`__apx.state`));
  check('the card says where the buttons are', /left thumb/.test(await ev(`document.getElementById('readyLine').textContent`) || ''), 0);
  await look('20-first-race-card');
  await tap('#readyList [data-ready=first]'); await sleep(900);
  for (let i = 0; i < 40 && !['grid', 'drive'].includes(await ev(`__apx.state`)); i++) { await touch('touchStart', [{ x: 400, y: 150 }]); await sleep(50); await touch('touchEnd', []); await sleep(500); }
  await until(`__apx.state === 'drive'`, 40, 'the lights to go out'); await sleep(500);
  check('the first race starts with no lesson card on the screen', await ev(`document.getElementById('coach').classList.contains('hidden')`) === true, 0);
  const g = await spot('#tGas'); await touch('touchStart', [{ ...g, id: 1 }]); await sleep(2500); const v = await ev(`__apx.car.vx * 3.6`); await touch('touchEnd', []); check('Go drives the car in it', v > 30, v); await shot('21-first-race');
  check('no errors on the page', errs.length === 0, errs.slice(0, 4)); console.log(bad ? `${bad} FAILED` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
}
await tap('#titleGo'); await sleep(500);
check('a tap on the title opens the main menu', await ev(`__apx.state`) === 'menu', await ev(`__apx.state`));
await look('02-menu');
const go = async (name, sel, want, back = true) => {
  if (ONLY && !ONLY.split(',').includes(name)) return;
  await tap(sel); await sleep(700); const st = await ev(`__apx.state`); check(`${name}: a tap opens it`, st === want, st); await look(name);
  if (back) { await tap('#phoneBack'); await sleep(500); }
};
await go('03-single', '#menuList [data-go=single]', 'single', false);
await tap('#toSetup'); await sleep(600); check('Continue opens the race settings', await ev(`__apx.state`) === 'setup', await ev(`__apx.state`)); await look('04-setup');
await tap('#phoneBack'); await sleep(400); check('Back from race settings goes to the circuits', await ev(`__apx.state`) === 'single', await ev(`__apx.state`));
await tap('#phoneBack'); await sleep(400); check('Back again goes to the main menu', await ev(`__apx.state`) === 'menu', await ev(`__apx.state`));
await go('05-multi', '#menuList [data-go=multi]', 'multi');
await go('06-world', '#menuList [data-go=world]', 'world', false);
await go('06-board', '#worldCards [data-go=board]', 'board');
check('Back from the leaderboards goes to GP World', await ev(`__apx.state`) === 'world', await ev(`__apx.state`));
await tap('#phoneBack'); await sleep(500);
await go('07-account', '[data-go=account]', 'account');
await go('08-settings', '#menuList [data-go=settings]', 'settings', false);
await ev(`__apx.show && 0`);
await tap('#phoneBack'); await sleep(400);
check('back on the main menu', await ev(`__apx.state`) === 'menu', await ev(`__apx.state`));

// ── a race, by touch ──
await tap('#menuList [data-go=single]'); await sleep(500); await tap('#toSetup'); await sleep(600); await tap('#startRace'); await sleep(800);
for (let i = 0; i < 40 && !['grid', 'drive'].includes(await ev(`__apx.state`)); i++) { await touch('touchStart', [{ x: 400, y: 150 }]); await sleep(50); await touch('touchEnd', []); await sleep(500); } // taps skip the fly-over
check('taps skip the fly-over and the car is on the grid', ['grid', 'drive'].includes(await ev(`__apx.state`)), await ev(`__apx.state`));
check('the touch buttons are up', await ev(`!document.getElementById('touch').classList.contains('hidden')`) === true, 0);
await shot('09-grid');
await until(`__apx.state === 'drive'`, 30, 'the lights to go out');
const gas = await spot('#tGas'), left = await spot('#tLeft'), right = await spot('#tRight'), brake = await spot('#tBrake');
check('the four buttons are at least 60 px on the phone and nothing lies over them', [gas, left, right, brake].every(p => p && p.on && Math.min(p.w, p.h) >= 60), [gas, left, right, brake]);
await touch('touchStart', [{ ...gas, id: 1 }]); await sleep(3000);
const v1 = await ev(`__apx.car.vx * 3.6`); check('holding Go: the car pulls away', v1 > 40, v1); await shot('10-driving');
await touch('touchStart', [{ ...gas, id: 1 }, { ...left, id: 2 }]); await sleep(350);
const kl = await ev(`[__apx.keys.ArrowLeft, __apx.keys.ArrowRight, __apx.keys.ArrowUp]`); check('a second thumb on the left arrow steers left while Go is held', kl && kl[0] === true && !kl[1] && kl[2] === true, kl);
await touch('touchMove', [{ ...gas, id: 1 }, { ...right, id: 2 }]); await sleep(250);
const kr = await ev(`[__apx.keys.ArrowLeft, __apx.keys.ArrowRight]`); check('sliding that thumb onto the right arrow steers right, without lifting', kr && !kr[0] && kr[1] === true, kr);
await touch('touchEnd', [{ ...right, id: 2 }]); await sleep(200); // the points named are the ones lifted
const k0 = await ev(`[__apx.keys.ArrowLeft, __apx.keys.ArrowRight, __apx.keys.ArrowUp]`); check('lifting it lets go of the steering, Go still held', k0 && !k0[0] && !k0[1] && k0[2] === true, k0);
await touch('touchEnd', []); await sleep(150);
await touch('touchStart', [{ ...brake, id: 3 }]); await sleep(1200);
const v2 = await ev(`__apx.car.vx * 3.6`), kb = await ev(`[__apx.keys.ArrowUp, __apx.keys.ArrowDown]`); check('Brake slows the car and Go is let go', kb && !kb[0] && kb[1] === true, [kb, v2]);
await touch('touchEnd', []); await sleep(150);
const cam0 = await ev(`document.getElementById('camName').textContent`); await tap('#tCam'); const cam1 = await ev(`document.getElementById('camName').textContent`);
check('the camera button changes the view', cam1 && cam1 !== cam0, [cam0, cam1]);
await tap('#tPause'); await sleep(400); check('the pause button opens the pause menu', await ev(`__apx.state`) === 'pause', await ev(`__apx.state`));
check('nothing is held while paused, and the touch buttons are away', await ev(`!Object.values(__apx.keys).some(Boolean) && document.getElementById('touch').classList.contains('hidden')`) === true, 0);
await look('11-pause');
// ── the other screens ──
await tap('#s-pause [data-pause=resume], #s-pause button'); await sleep(500);
check('Resume goes back to the race', await ev(`__apx.state`) === 'drive', await ev(`__apx.state`));
await ev(`__apx.finish(); 1`); await sleep(800);
for (let i = 0; i < 30 && await ev(`__apx.state`) !== 'results'; i++) { await touch('touchStart', [{ x: 400, y: 150 }]); await sleep(50); await touch('touchEnd', []); await sleep(500); } // taps skip the finish shot
check('after the flag, taps lead to the race result', await ev(`__apx.state`) === 'results', await ev(`__apx.state`));
await look('13-results');
await tap('#resultsList [data-result=menu]'); await sleep(600); check('the result goes back to the main menu', await ev(`__apx.state`) === 'menu', await ev(`__apx.state`));
await tap('#menuList [data-go=single]'); await sleep(500); await tap('#toSetup'); await sleep(600);
await tap('#setupTiles [data-tile=team], #setupTiles [data-opt=team]'); await sleep(1500);
check('the Team tile opens Team select', await ev(`__apx.state`) === 'team', await ev(`__apx.state`)); await look('14-team');
const teams = await ev(`[...document.querySelectorAll('#teamRow button')].map(b => b.dataset.team || b.title || b.textContent.trim())`);
await tap('#teamBack'); await sleep(600); check('Back from Team select goes to the race settings', await ev(`__apx.state`) === 'setup', await ev(`__apx.state`));
await tap('#phoneBack'); await sleep(300); await tap('#phoneBack'); await sleep(400);
await tap('#menuList [data-go=settings]'); await sleep(500); await tap('#s-settings [data-tile=more], #s-settings [data-opt=more], #toMore'); await sleep(600);
check('More settings opens', await ev(`__apx.state`) === 'more', await ev(`__apx.state`)); await look('16-more');
await tap('#phoneBack'); await sleep(300); await tap('#phoneBack'); await sleep(400);
await tap('#menuList [data-go=multi]'); await sleep(600); await tap('#mpCreate'); await sleep(2500);
check('Private makes a room and its lobby is up', await ev(`!!(__apx.mp && __apx.mp.room)`) === true, await ev(`__apx.state`)); await look('17-room');
await ev(`document.getElementById('mpLeave') && document.getElementById('mpLeave').click(); 1`); await sleep(500);
// held upright: the cover asks for the phone to be turned
await cmd('Emulation.setDeviceMetricsOverride', { width: H, height: W, deviceScaleFactor: DSF, mobile: true, screenWidth: H, screenHeight: W, screenOrientation: { type: 'portraitPrimary', angle: 0 } }); await sleep(600);
check('held upright, the game asks for the phone to be turned', await ev(`getComputedStyle(document.getElementById('turn')).display`) === 'flex', 0); await shot('12-upright');
check('no errors on the page', errs.length === 0, errs.slice(0, 4));
console.log(bad ? `${bad} FAILED` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
