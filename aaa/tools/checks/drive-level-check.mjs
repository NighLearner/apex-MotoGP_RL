// The Driving level choice and the trimmed screens, in a hidden copy of the game: how many choices each screen shows,
// Beginner as the starting level, the game putting a lost car back on the road at Beginner and not at Pro, and the
// level being kept for the next visit.
//   node tools/checks/drive-level-check.mjs [folder for pictures]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9661, PROF = '/tmp/browser-gp-level-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
await ev(`document.querySelector('#menuList [data-go=settings]').click(); 1`); await sleep(300);
let S = await tiles('settingsTiles');
check('Settings shows six choices, Driving level first', (S || []).length === 6 && /^Driving level: Beginner$/.test(S[0]), S);
check('no assist, sensitivity or contact tiles on the main Settings screen', !(S || []).some(x => /assist|steering|Contact|Ghost|Auto/i.test(x.split(':')[0])), S);
check('the keyboard list is six lines', await ev(`document.querySelectorAll('#s-settings dl.keys')[0].querySelectorAll('dt').length`) === 6, await ev(`[...document.querySelectorAll('#s-settings dl.keys')[0].querySelectorAll('dt')].map(d => d.textContent)`));
await shot('settings-new');
await ev(`document.querySelector('#settingsTiles [data-tile=more]').click(); 1`); await sleep(300);
const M = await tiles('moreTiles');
check('More settings holds the seven lesser ones', await ev(`__apx.state === 'more'`) && (M || []).length === 7 && /Keyboard steering/.test(M[0]) && /Stick steering/.test(M[1]) && /Contact/.test(M[2]) && /Ghost/.test(M[3]) && /Names over cars/.test(M[4]) && /Controller on screen/.test(M[5]) && /Keys/.test(M[6]), M);
await shot('more-settings');
await ev(`__apx.press('Escape'); 1`); await sleep(200);
check('Esc goes back from More settings to Settings', await ev(`__apx.state === 'settings'`), await ev('__apx.state'));
await ev(`__apx.press('Escape'); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
const U = await tiles('setupTiles');
check('Race settings shows five choices, Driving level first', (U || []).length === 5 && /^Driving level: Beginner$/.test(U[0]) && /Team/.test(U[1]) && /Opponents/.test(U[2]) && /level/.test(U[3]) && /Race length/.test(U[4]), U);
await shot('setup-new');
// a race: a car left off the road is put back at Beginner
await ev(`document.getElementById('startRace').click(); 1`);
await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the cars to reach the grid');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); 1`);
for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
await ev('__apx.frames(300); 1');
const off = () => ev(`(() => { const T = __apx.S.T; __apx.S.tc.place(__apx.car.s, T.halfW + 4.5); __apx.frames(5); return { d: +__apx.car.d.toFixed(1), wheels: __apx.car.grassWheels }; })()`);
const o1 = await off(); check('the test puts the car on the grass', o1 && o1.wheels === 4, o1);
await ev('__apx.frames(300); 1');
check('after 5 s off the road nothing has happened yet', await ev(`__apx.car.grassWheels === 4 && getComputedStyle(document.getElementById('backTag')).display === 'none'`), await ev('__apx.car.d'));
await ev('__apx.frames(80); 1'); await shot('back-on-road');
check('after 6 s the game puts it back in the middle of the road, with a note', await ev(`Math.abs(__apx.car.d) < 1.5 && __apx.car.grassWheels === 0 && getComputedStyle(document.getElementById('backTag')).display !== 'none'`), await ev(`({ d: __apx.car.d, wheels: __apx.car.grassWheels })`));
await ev('__apx.frames(150); 1');
check('the note goes away after two seconds', await ev(`getComputedStyle(document.getElementById('backTag')).display === 'none'`), 0);
// change to Pro from the pause menu, mid-race
await ev(`__apx.press('Escape'); 1`); await sleep(200); await ev(`document.querySelector('[data-pause=settings]').click(); 1`); await sleep(200);
await ev(`document.querySelector('#settingsTiles [data-tile=drive]').click(); 1`);
check('one press moves the level to Standard', (await tiles('settingsTiles'))[0] === 'Driving level: Standard', await tiles('settingsTiles'));
const panel = await ev(`(() => { const p = document.getElementById('levelInfo'), r = p.getBoundingClientRect(), t = document.getElementById('settingsTiles').getBoundingClientRect(), on = [...p.querySelectorAll('th')].filter(h => getComputedStyle(h).backgroundColor !== 'rgba(0, 0, 0, 0)').map(h => h.textContent); return { seen: p.offsetParent !== null, right: r.right, left: r.left, tilesRight: t.right, w: innerWidth, on, level: p.dataset.level, rows: p.querySelectorAll('tr').length }; })()`);
check('beside the tiles a panel says what each level does, inside the window, with Standard marked', panel && panel.seen && panel.left >= panel.tilesRight && panel.right <= panel.w && panel.rows === 5 && panel.level === 'standard' && JSON.stringify(panel.on) === '["Standard"]', panel); await shot('settings-levels');
await ev(`document.querySelector('#settingsTiles [data-tile=drive]').click(); 1`);
check('another to Pro', (await tiles('settingsTiles'))[0] === 'Driving level: Pro', await tiles('settingsTiles'));
check('the panel marks Pro', await ev(`document.getElementById('levelInfo').dataset.level`) === 'pro', 0);
await ev(`__apx.press('Escape'); 1`); await sleep(200); await ev(`document.querySelector('[data-pause=resume]').click(); 1`); await sleep(200);
const o2 = await off(); await ev('__apx.frames(480); 1');
check('at Pro a car left on the grass for 8 s is not moved', await ev(`__apx.car.grassWheels === 4`) && o2.wheels === 4, await ev(`({ d: __apx.car.d, wheels: __apx.car.grassWheels })`));
await open(); await ev(`document.querySelector('#menuList [data-go=settings]').click(); 1`); await sleep(300);
check('the level is kept for the next visit', (await tiles('settingsTiles'))[0] === 'Driving level: Pro', await tiles('settingsTiles'));
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
