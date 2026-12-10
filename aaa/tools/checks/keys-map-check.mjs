// The player's own keys (src/keymap.js), in a hidden copy of the game, with real key presses from the browser:
// the Keys screen under More settings; a key already in use swaps over; Back to default keys; throttle moved to J and K,
// after which J drives the car and the old keys (↑ and W) do nothing; the choice survives a reload; the Settings key list
// and the first lesson name J. Also saves pictures of the Keys screen at 1280x720 and in a phone's layout (?phone).
//   node tools/checks/keys-map-check.mjs [folder for pictures]        needs the dev server (BASE, default http://localhost:5402/)
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9747, PROF = '/tmp/browser-gp-keysmap-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) { console.log('local servers only: this check drives and stores settings'); process.exit(2); }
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
const shot = async name => { if (!OUT) return; await sleep(700); const r = await cmd('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };

// a real key from the keyboard, as the browser hands it to the page
const KEY = { KeyJ: ['j', 74], KeyK: ['k', 75], KeyW: ['w', 87], KeyA: ['a', 65], KeyP: ['p', 80], Space: [' ', 32], Enter: ['Enter', 13], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], Escape: ['Escape', 27] };
const keyEvent = (type, code) => { const [key, vk] = KEY[code]; return cmd('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, ...(type === 'keyDown' && (key.length === 1 || key === 'Enter') ? { text: key === 'Enter' ? '\r' : key } : {}) }); };
const tap = async code => { await keyEvent('keyDown', code); await keyEvent('keyUp', code); await sleep(80); };
const slot = (a, k) => `#keyRows [data-a=${a}][data-k="${k}"]`;
const slotText = (a, k) => ev(`document.querySelector('${slot(a, k)}').textContent`);
const stored = () => ev(`localStorage.getItem('apex.set.keys')`);

await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
const URL = BASE + '?mute&nostats&notutor&nolineup&nopodium&circuit=oval';
await cmd('Page.navigate', { url: URL });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
const openKeys = async () => {
  await ev(`document.getElementById('titleGo').click(); 1`); await sleep(300);
  await ev(`document.querySelector('#menuList [data-go=settings]').click(); 1`); await until(`__apx.state === 'settings'`, 10, 'Settings');
  await ev(`document.querySelector('#settingsTiles [data-tile=more]').click(); 1`); await until(`__apx.state === 'more'`, 10, 'More settings');
  await ev(`document.querySelector('#moreTiles [data-tile=keys]').click(); 1`); await until(`__apx.state === 'keys'`, 10, 'the Keys screen');
};
await openKeys();
check('More settings has a Keys tile that opens the Keys screen', await ev(`__apx.state === 'keys'`), await ev('__apx.state'));
check('nine actions, each with a main and a second key', await ev(`document.querySelectorAll('#keyRows .kRow').length === 9 && document.querySelectorAll('#keyRows button').length === 18`), await ev(`document.querySelectorAll('#keyRows .kRow').length`));
check('throttle shows ↑ and W', (await slotText('accel', 0)) === '↑' && (await slotText('accel', 1)) === 'W', [await slotText('accel', 0), await slotText('accel', 1)]);
check('Back to default keys is switched off while the keys are the defaults', await ev(`document.getElementById('keysDefault').disabled`), 0);
await shot('keys-1280x720');

// the swap: brake's main key set to A, which steer left holds; steer left gets ↓ in return
await ev(`document.querySelector('${slot('brake', 0)}').click(); 1`);
check('picking a key waits for the new one', /Press a key/.test(await slotText('brake', 0) || '') && /Esc cancels/.test(await ev(`document.getElementById('keysNote').textContent`) || ''), await slotText('brake', 0));
await tap('Escape');
check('Esc cancels: still ↓, still on the Keys screen', (await slotText('brake', 0)) === '↓' && await ev(`__apx.state === 'keys'`), [await slotText('brake', 0), await ev('__apx.state')]);
await ev(`document.querySelector('${slot('brake', 0)}').click(); 1`); await tap('KeyP');
check('P is refused (auto drive) and the screen still waits', /auto drive/.test(await ev(`document.getElementById('keysNote').textContent`) || '') && /Press a key/.test(await slotText('brake', 0) || ''), await ev(`document.getElementById('keysNote').textContent`));
await tap('KeyA');
check('brake now A, steer left now ← and ↓', (await slotText('brake', 0)) === 'A' && (await slotText('left', 0)) === '←' && (await slotText('left', 1)) === '↓', [await slotText('brake', 0), await slotText('left', 0), await slotText('left', 1)]);
const swapLine = await ev(`document.getElementById('keysNote').textContent`);
check('one line says what swapped', /Swapped: Steer left now has ↓/.test(swapLine || ''), swapLine);
await shot('keys-swapped');
check('saved', /KeyA/.test(await stored() || ''), await stored());
await ev(`document.getElementById('keysDefault').click(); 1`);
check('Back to default keys puts every key back', (await slotText('brake', 0)) === '↓' && (await slotText('left', 1)) === 'A' && [null, 'null'].includes(await stored()) && await ev(`document.getElementById('keysDefault').disabled`), [await slotText('brake', 0), await slotText('left', 1), await stored()]);

// throttle to J and K
await ev(`document.querySelector('${slot('accel', 0)}').click(); 1`); await tap('KeyJ');
await ev(`document.querySelector('${slot('accel', 1)}').click(); 1`); await tap('KeyK');
check('throttle is J and K', (await slotText('accel', 0)) === 'J' && (await slotText('accel', 1)) === 'K', [await slotText('accel', 0), await slotText('accel', 1)]);
check('releasing the new key did not start waiting again', !/Press a key/.test(await ev(`document.getElementById('keyRows').textContent`) || ''), 0);
// with the keyboard alone: Enter on a key, then the new key. Camera's second key set to Space, which brakes when no action has it
await ev(`document.querySelector('${slot('camera', 1)}').focus(); 1`); await tap('Enter');
check('Enter on a key waits for the new one', /Press a key/.test(await slotText('camera', 1) || ''), await slotText('camera', 1));
await tap('Space');
check('Space set as the second camera key, and its release did not start waiting again', (await slotText('camera', 1)) === 'Space' && !/Press a key/.test(await ev(`document.getElementById('keyRows').textContent`) || ''), await slotText('camera', 1));
check('no errors so far', errs.length === 0, errs);
// a keyboard that is not a US one: the browser says the key where W sits prints Z, and A's prints Q (French)
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator, 'keyboard', { value: { getLayoutMap: () => Promise.resolve(new Map([['KeyW', 'z'], ['KeyA', 'q'], ['KeyQ', 'a'], ['KeyZ', 'w']])) } });` });

// a reload keeps it
await cmd('Page.navigate', { url: URL });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load again');
await openKeys();
check('after a reload throttle is still J and K', (await slotText('accel', 0)) === 'J' && (await slotText('accel', 1)) === 'K', [await slotText('accel', 0), await slotText('accel', 1)]);
check('a French keyboard: steer left shows ← and Q', (await slotText('left', 1)) === 'Q', await slotText('left', 1));
await tap('Escape'); await tap('Escape');
check('Esc goes back to More settings, then Settings', await ev(`__apx.state === 'settings'`), await ev('__apx.state'));
const list = await ev(`document.getElementById('keyList').innerText.replace(/\\s+/g, ' ')`);
check('the Settings key list shows J for throttle', /J or K Throttle/.test(list || ''), list);
check('and the keyboard\'s own letters for steering (Q D)', /← → or Q D Steer/.test(list || ''), list);

// a lesson drive: the first lesson names J, and J drives the car while ↑ and W do not
await ev(`document.querySelector('#worldCards [data-go=lessons]').click(); 1`);
await until(`__apx.state === 'grid' || __apx.state === 'drive'`, 120, 'the lessons to reach the grid');
await ev(`__apx.renderer.setAnimationLoop(null); 1`);
for (let k = 0; k < 80 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
await ev('__apx.frames(30); 1');
const lesson = await ev(`document.getElementById('coachP').textContent`);
check('the first lesson says to hold J or K', /Hold J or K/.test(lesson || ''), lesson);
const kmh = () => ev(`Math.round(__apx.S.car.vx * 3.6)`);
const hold = async (code, frames) => { await keyEvent('keyDown', code); await ev(`__apx.frames(${frames}); 1`); await keyEvent('keyUp', code); };
const v0 = await kmh();
await hold('ArrowUp', 120); const vUp = await kmh();
await hold('KeyW', 120); const vW = await kmh();
check('↑ and W no longer drive the car', vUp - v0 < 3 && vW - v0 < 3, { v0, vUp, vW });
await hold('KeyJ', 150); const vJ = await kmh();
check('J drives the car', vJ - vW > 30, { vW, vJ });
// a second with no key down only coasts (about 15 km/h lost at 100); braking would stop the car
const cam0 = await ev(`localStorage.getItem('apex.set.camera')`);
await hold('Space', 60); const vSp = await kmh();
check('Space now changes the camera and no longer brakes', await ev(`localStorage.getItem('apex.set.camera')`) !== cam0 && vSp > vJ * 0.6, { cam0, cam1: await ev(`localStorage.getItem('apex.set.camera')`), vJ, vSp });
await shot('keys-lesson-drive');
check('no errors', errs.length === 0, errs);

// a phone's layout of the Keys screen
await cmd('Emulation.setDeviceMetricsOverride', { width: 1040, height: 460, deviceScaleFactor: 1, mobile: true, screenWidth: 1040, screenHeight: 460, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await cmd('Page.navigate', { url: URL + '&phone' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the phone copy to load');
await openKeys();
check('phone: the Keys screen opens', await ev(`__apx.state === 'keys'`), await ev('__apx.state'));
const fits = await ev(`(() => { const r = document.querySelector('#keyRows').getBoundingClientRect(); return { right: Math.round(r.right), width: innerWidth }; })()`);
check('phone: the rows fit across the screen', fits && fits.right <= fits.width, fits);
await shot('keys-phone-1040x460');
await ev(`document.querySelector('.screen.on').scrollTo(0, 1e4); 1`); await shot('keys-phone-1040x460-scrolled');
check('no errors on the phone', errs.length === 0, errs);
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
