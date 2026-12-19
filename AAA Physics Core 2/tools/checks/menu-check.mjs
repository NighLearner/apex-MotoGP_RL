// The main menu, in a hidden copy of the game, laid out like F1 25's: four big items, a line, six small ones (the last is Settings);
// one description for the item that has the keyboard; the Player hub and the player's team and handle top right; today's track
// card bottom left; the player's car in the garage behind it. GP World and the circuit picker have the globe behind them; GP World holds the cards (time trial, leaderboards, lessons, what's
// new, Discord). Settings, More settings, Player and GP World keep the garage behind them; Settings from the pause menu keeps the track.
//   node tools/checks/menu-check.mjs [folder for pictures]        needs the dev server on port 5391 (or BASE=...)
// It claims no handle and sends no laps, so it is safe against the live site.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9663, PROF = '/tmp/browser-gp-menu-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
const focus = () => ev(`(document.activeElement.dataset.go || document.activeElement.id || '')`);
const help = () => ev(`document.getElementById('menuHelp').textContent`);
const inRoom = () => ev(`!!__apx.studio && __apx.view.root.parent === __apx.studio.scene`);
// how far the drawn car is from where the car really is on the track, in metres
const shade = () => ev(`document.getElementById('shade').className`);
const carOff = () => ev(`Math.hypot(__apx.view.root.position.x - __apx.car.x, __apx.view.root.position.z - __apx.car.z)`);
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`document.getElementById('titleGo').click(); 1`); await sleep(400);

const items = await ev(`[...document.querySelectorAll('#menuList button')].map(b => [b.dataset.go, b.parentElement.className, parseFloat(getComputedStyle(b).fontSize)])`);
check('four big items, then five small ones, in order', JSON.stringify((items || []).map(i => i[0] + ':' + i[1])) === JSON.stringify(['story:main', 'career:main', 'single:main', 'world:main', 'multi:rest', 'board:rest', 'team:rest', 'tune:rest', 'settings:rest']), items);
const opened = await ev(`(() => { const was = window.open, got = []; window.open = (...a) => { got.push(a); return {}; }; document.querySelector('#worldCards [data-go=discord]').click(); window.open = was; return got; })()`);
check('the Discord card in GP World opens the invite in a new tab and the game stays on the menu', !!opened && opened.length === 1 && opened[0][0] === 'https://discord.gg/GGP3eyQqHW' && opened[0][1] === '_blank' && await ev(`__apx.state`) === 'menu', opened);
check('the big items are at least 1.6 times the size of the small ones (F1 25: 24 against 14 px)', !!items && items[0][2] >= 1.6 * items[4][2], items && [items[0][2], items[4][2]]);
check('Grand Prix has the keyboard, and the one description is about it', await focus() === 'single' && /Race the AI cars/.test(await help() || ''), [await focus(), await help()]);
check('no item carries its own line of small text any more', await ev(`document.querySelectorAll('#menuList button span').length`) === 0, 0);
for (let i = 0; i < 2; i++) await press('ArrowDown');
check('two presses down: Multiplayer, and the description changes to it', await focus() === 'multi' && /Quick Match/.test(await help() || ''), [await focus(), await help()]);
await press('ArrowDown'); await press('ArrowDown'); await press('Enter');
await until("__apx.state === 'team'", 5, 'Team Select');
check('Team opens the showroom with all 11 illustrated cards', await ev("document.querySelectorAll('#teamRow button img.miniCar').length === 11 && !!document.querySelector('#teamSave em')"), 11);
await press('Escape'); await until("__apx.state === 'menu'", 5, 'return from team');
check('Back returns to Team and Story and Career show their status', await focus() === 'team' && await ev("[...document.querySelectorAll('#menuList .soon small')].filter(x=>/coming soon/i.test(x.innerText)).length===2"),await focus());
check('top right: Sign in, and the team', await ev(`document.getElementById('menuPlayer').textContent`) === 'Sign in' && await ev(`document.getElementById('menuWhoTeam').textContent`) === 'Ferrari' && /ferrari\.png$/.test(await ev(`document.getElementById('menuWhoLogo').src`) || ''), await ev(`document.getElementById('menuWho').innerText`));
check('behind the menu: the player\'s car stands in the team\'s room', await inRoom(), 0);
check('no Race again card on the menu (F1 25 has one card)', await ev(`getComputedStyle(document.getElementById('menuAgain')).display`) === 'none', 0);
await press('ArrowDown');
check('down from Team: Car setup', await focus() === 'tune', await focus());
await press('ArrowDown');
check('down the small items to Settings, the last', await focus() === 'settings', await focus());
await shot('menu-new-player');

// a lap on this circuit: the card appears
await ev(`localStorage.setItem('apex.laps.monza', JSON.stringify([{ t: 83.456, at: '2026-11-25' }])); document.querySelector('#menuList [data-go=settings]').click(); 1`);
await until(`__apx.state === 'settings'`, 5, 'Settings');
check('Settings from the menu: the room stays behind it, under the menu\'s shade', await inRoom() && await shade() === 'menu', await shade());
await shot('settings-room');
await ev(`document.querySelector('#settingsTiles [data-tile=more]').click(); 1`); await until(`__apx.state === 'more'`, 5, 'More settings');
check('More settings: the room still', await inRoom() && await shade() === 'menu', await shade());
await shot('more-room');
await press('Escape'); await until(`__apx.state === 'settings'`, 5, 'Settings again');
check('back to Settings: the room still', await inRoom(), 0);
await press('Escape'); await until(`__apx.state === 'menu'`, 5, 'the menu');
check('back on the menu: the room again', await inRoom(), 0);
await ev(`document.querySelector('[data-go=hub]').click(); 1`); await until(`__apx.state === 'hub'`, 5, 'the Player hub'); await ev(`document.getElementById('hubMe').click(); 1`); await until(`__apx.state === 'account'`, 5, 'Player');
check('Player from the menu: the room stays behind it', await inRoom() && await shade() === 'menu', await shade());
await shot('player-room');
await press('Escape'); await until(`__apx.state === 'hub'`, 5, 'the Player hub');
check('the Player hub: the room still', await inRoom(), 0);
await press('Escape'); await until(`__apx.state === 'menu'`, 5, 'the menu');
await ev(`document.querySelector('#menuList [data-go=world]').click(); 1`); await until(`__apx.state === 'world'`, 5, 'GP World');
check('GP World: the globe behind it, the player strip top right, the first card has the keyboard', await ev(`__apx.globeOn`) && await ev(`!!document.querySelector('#s-world #menuWho')`) && await focus() === 'trial', await focus());
await press('ArrowRight');
check('right: Leaderboards, and the heading follows', await focus() === 'board' && await ev(`document.getElementById('worldTitle').textContent`) === 'Leaderboards', await focus());
await shot('world');
await press('Enter'); await until(`__apx.state === 'board'`, 5, 'Leaderboards');
check('Leaderboards: the track behind it (under the darker leaderboard shade), with the car standing where it was', !(await inRoom()) && await ev(`__apx.view.root.parent === __apx.S.world.scene`) && await carOff() < 0.5 && await shade() === 'board', [await carOff(), await shade()]);
await shot('board-track');
await press('Escape'); await until(`__apx.state === 'world'`, 5, 'GP World');
await press('Escape'); await until(`__apx.state === 'menu'`, 5, 'the menu');
check('Escape twice: GP World, then the menu, with the room again', await inRoom() && await ev(`!!document.querySelector('#s-menu #menuWho')`), 0);
for (let i = 0; i < 10; i++) await press('ArrowDown');
check('down from Settings reaches today\'s track card', await focus() === 'menuDaily', await focus());
await shot('menu-card');
await press('ArrowUp');
check('up from the card goes back to Settings', await focus() === 'settings', await focus());

// driving alone, so that the card's race starts without ten more cars being loaded
await ev(`document.querySelector('#menuList [data-go=single]').click(); 1`); await until(`__apx.state === 'single'`, 5, 'the circuit screen');
check('the circuit screen: the globe behind it', !(await inRoom()) && await ev(`__apx.globeOn`), await ev(`__apx.globeOn`));
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 10, 'race settings');
await ev(`document.querySelector('[data-tile=rivals]').click(); 1`);
check('opponents switched off for the test', await ev(`localStorage.getItem('apex.set.rivals')`) === '0', await ev(`localStorage.getItem('apex.set.rivals')`));
await press('Escape'); await press('Escape'); await until(`__apx.state === 'menu'`, 5, 'the menu');
await ev(`document.getElementById('startRace').click(); 1`);
await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 20, 'the race to start');
check('the race starts, with the car back on the track', await ev(`__apx.view.root.parent === __apx.S.world.scene`) && !(await inRoom()) && await ev(`localStorage.getItem('apex.set.raced')`) === 'true', await ev(`__apx.state`));
// Settings opened from the pause menu in a race: the track stays behind it
await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); 1`);
for (let k = 0; k < 60 && await ev(`__apx.state`) !== 'drive'; k++) await ev('__apx.frames(30); 1');
await ev('__apx.frames(60); 1'); await press('Escape');
check('in the race, Escape pauses', await ev(`__apx.state`) === 'pause', await ev(`__apx.state`));
await ev(`document.querySelector('[data-pause=settings]').click(); __apx.frames(3); 1`);
check('Settings from the pause menu: the track behind it, with the car on it', await ev(`__apx.state`) === 'settings' && !(await inRoom()) && await shade() === 'side' && await carOff() < 0.5, [await ev(`__apx.state`), await shade(), await carOff()]);
await shot('settings-paused');
await ev(`document.querySelector('#settingsTiles [data-tile=more]').click(); __apx.frames(3); 1`);
check('More settings from there: the track still', await ev(`__apx.state`) === 'more' && !(await inRoom()) && await shade() === 'side', [await ev(`__apx.state`), await shade()]);
await press('Escape'); await press('Escape');
check('two presses of Escape: back on the pause menu', await ev(`__apx.state`) === 'pause', await ev(`__apx.state`));
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
