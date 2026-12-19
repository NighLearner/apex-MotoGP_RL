// The controls tester (src/controls.js), in a hidden copy of the game: the Keyboard chip in the menu bar opens it, the three
// pages are there, a pressed key lights up and is named, a made-up controller lights its trigger and buttons, and the touch
// buttons light when pressed.
//   node tools/checks/controls-check.mjs [folder for pictures]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9663, PROF = '/tmp/browser-gp-controls-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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


const key = (type, code, keyName) => cmd('Input.dispatchKeyEvent', { type, code, key: keyName || code, windowsVirtualKeyCode: 0 });
await open();
check('the menu bar chip is a button that says Keyboard', await ev(`(() => { const b = document.getElementById('menuDev'); return b.tagName === 'BUTTON' && b.textContent === 'Keyboard'; })()`), await ev(`document.getElementById('menuDev').outerHTML`));
await ev(`document.getElementById('menuDev').click(); 1`); await sleep(400);
check('it opens the Controls screen on the Keyboard page', await ev(`__apx.state === 'controls' && !document.querySelector('[data-page=keys]').classList.contains('hidden')`), await ev('__apx.state'));
check('three tabs: Keyboard, Controller, Touch', JSON.stringify(await ev(`[...document.querySelectorAll('.ctTabs button')].map(b => b.textContent)`)) === '["Keyboard","Controller","Touch"]', 0);
const W = await ev(`(() => { const k = document.querySelector('.ctKb [data-code=KeyW]'); return k && k.classList.contains('bound') && k.textContent; })()`);
check('the W key is marked as Throttle', /W/.test(W || '') && /Throttle/.test(W || ''), W);
check('Esc, Enter and P show what the game keeps them for', await ev(`['Escape', 'Enter', 'KeyP'].every(c => document.querySelector('.ctKb [data-code=' + c + '] em'))`), 0);
await key('keyDown', 'KeyW', 'w'); await sleep(150);
check('holding W lights it and names it', await ev(`document.querySelector('.ctKb [data-code=KeyW]').classList.contains('on') && /Throttle/.test(document.getElementById('ctKeySay').textContent)`), await ev(`document.getElementById('ctKeySay').textContent`));
await shot('controls-keys');
await key('keyUp', 'KeyW', 'w'); await sleep(150);
check('letting go of W puts it out', await ev(`!document.querySelector('.ctKb [data-code=KeyW]').classList.contains('on')`), 0);
// a made-up controller: right trigger at 80 %, A held, the stick pushed left
await ev(`(() => { const b = i => ({ pressed: i === 0 || i === 7, value: i === 7 ? 0.8 : i === 0 ? 1 : 0, touched: false }); const p = { id: 'Test Pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [-0.6, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => b(i)), timestamp: 1 }; navigator.getGamepads = () => [p]; return 1; })()`);
await ev(`document.querySelector('.ctTabs [data-tab=pad]').click(); 1`); await sleep(500);
const P = await ev(`({ rt: +document.getElementById('cvRT').getAttribute('height'), a: document.getElementById('cvA').classList.contains('on'), gas: document.getElementById('ctGas').style.width, steer: document.getElementById('ctSteer').style.width, row: document.querySelector('.ctList [data-r=rt]').classList.contains('on'), say: document.getElementById('ctPadSay').textContent })`);
check('the controller page fills the right trigger, lights A, and shows throttle and steering', P && P.rt > 11 && P.a && P.gas === '80%' && P.steer === '30%' && P.row && /Test Pad/.test(P.say), P);
await shot('controls-pad');
check('pressing A on the controller page does not leave it', await ev(`!document.querySelector('[data-page=pad]').classList.contains('hidden') && __apx.state === 'controls'`), 0);
await ev(`navigator.getGamepads = () => []; document.querySelector('.ctTabs [data-tab=touch]').click(); 1`); await sleep(300);
const box = await ev(`(() => { const r = document.querySelector('.ctScreen .tGas').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
await cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 }); await sleep(150);
check('pressing Go on the touch page lights it and names it', await ev(`document.querySelector('.ctScreen .tGas').classList.contains('on') && /Accelerate/.test(document.getElementById('ctTouchSay').textContent)`), await ev(`document.getElementById('ctTouchSay').textContent`));
await shot('controls-touch');
await cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 }); await sleep(150);
check('letting go puts it out', await ev(`!document.querySelector('.ctScreen .tGas').classList.contains('on')`), 0);
await ev(`document.querySelector('.ctTabs [data-tab=keys]').click(); 1`); await sleep(200);
await ev(`document.getElementById('ctChange').click(); 1`); await sleep(300);
check('Change keys opens the Keys screen', await ev(`__apx.state === 'keys'`), await ev('__apx.state'));
await ev(`__apx.press('Escape'); 1`); await sleep(300);
check('Esc from Keys comes back to Controls', await ev(`__apx.state === 'controls'`), await ev('__apx.state'));
await ev(`__apx.press('Escape'); 1`); await sleep(300);
check('Esc from Controls goes back to the menu', await ev(`__apx.state === 'menu'`), await ev('__apx.state'));
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
