// The starting grid screen, in a hidden copy of the game: after the fly-over the drivers are shown two at a time from
// the front of the grid to the back, with their positions, names, teams and the grid slots filling in; then the lights.
// Enter skips it; a race with no AI cars does not have it; with an even number of cars the player shares the last card.
//   node tools/checks/lineup-check.mjs [folder for pictures]        needs the dev server on port 5391 (or BASE=...)
// It claims no handle and sends no laps, so it is safe against the live site.
// It claims no handle and sends no laps, so it is safe against the live site.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9667, PROF = '/tmp/browser-gp-lineup-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/';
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
const cards = () => ev(`[...document.querySelectorAll('#s-lineup .lu:not(.hidden)')].map(e => e.innerText.replace(/\\s+/g, ' ').trim())`);
const slots = () => ev(`[...document.querySelectorAll('#luSlots li')].map(l => (l.classList.contains('on') ? '+' : '-') + (l.classList.contains('me') ? '*' : '') + l.innerText.replace(/\\s+/g, ' ').trim())`);
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'race settings');
// from race settings to the end of the fly-over, with the game stepped by hand from then on
const toShow = async () => {
  await ev(`document.getElementById('startRace').click(); 1`); await until(`__apx.state === 'intro'`, 240, 'the cars to load');
  await until(`!__apx.S.rivals || (!!__apx.lineupSet && __apx.lineupFor)`, 60, 'the drivers and their suits to load'); await ev(`__apx.renderer.setAnimationLoop(null); 1`);
  for (let k = 0; k < 120 && await ev('__apx.state') === 'intro'; k++) await step(10);
};
const toSetup = async () => { // out of the race, back to race settings
  for (let k = 0; k < 60 && await ev('__apx.state') !== 'drive'; k++) await step(30);
  await press('Escape'); await ev(`document.querySelector('[data-pause=quit]').click(); 1`); await until(`__apx.state === 'menu'`, 10, 'the menu');
  await ev(`document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(300); await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'race settings');
};

// 1. ten AI cars: six cards, the player alone on the last
await toShow();
check('after the fly-over: the starting grid', await ev('__apx.state') === 'lineup', await ev('__apx.state'));
const order = await ev(`__apx.lineup.order.map(e => e.team.id + (e.me ? '*' : ''))`);
check('eleven cars, the player last', !!order && order.length === 11 && order[10] === 'ferrari*' && order[0] === 'mclaren', order);
await sleep(900); await step(50); // most of a second in, past the blink of dark that opens each card
check('both drivers of the first pair are standing in the room', await ev('__apx.lineupSet.ready'), 0);
let c = await cards();
check('first card: 1st McLaren Norris and 2nd Mercedes Russell', !!c && c.length === 2 && /^1ST McLaren NORRIS$/i.test(c[0]) && /^2ND Mercedes RUSSELL$/i.test(c[1]), c);
let s = await slots();
check('eleven slots; the first two filled in, the player\'s marked', !!s && s.length === 11 && /^\+1 NOR$/i.test(s[0]) && /^\+2 RUS$/i.test(s[1]) && s[2] === '-3' && /^-\*11 YOU$/i.test(s[10]), s);
check('title, circuit and race length', await ev(`document.getElementById('luTitle').textContent`) === 'Starting grid' && await ev(`document.getElementById('luPlace').textContent`) === 'Autodromo Nazionale Monza, 3 laps', await ev(`document.getElementById('luPlace').textContent`));
check('the hint says how to skip, once', await ev(`document.getElementById('hints').textContent`) === 'Enter skip' && await ev(`document.querySelectorAll('#s-lineup .skip').length`) === 0, await ev(`document.getElementById('hints').textContent`));
await shot('lineup-pair-1');
let frames = 50, seen = [0]; // fifty frames were stepped above
for (let i = 0; i < 1200 && await ev('__apx.state') === 'lineup'; i++) {
  await step(1); frames++; const k = await ev('__apx.lineup ? __apx.lineup.k : -1');
  if (k >= 0 && k !== seen[seen.length - 1]) { seen.push(k); if (k === 5) { c = await cards(); s = await slots(); await sleep(900); await step(50); frames += 50; await shot('lineup-last'); } }
}
check('six cards in turn', JSON.stringify(seen) === '[0,1,2,3,4,5]', seen);
check('the last card: the player alone, marked You', !!c && c.length === 1 && /^11TH Ferrari HAMILTON YOU$/i.test(c[0]), c);
check('by then every slot is filled in, the player\'s still saying You', !!s && s.every(x => x[0] === '+') && /^\+10 PER$/i.test(s[9]) && /^\+\*11 YOU$/i.test(s[10]), s);
check('about two seconds a card: twelve seconds in all', Math.abs(frames * 0.0167 - 12) < 0.4, (frames * 0.0167).toFixed(2));
check('then the lights, on the track', await ev('__apx.state') === 'grid' && await ev('__apx.lineup === null') && await ev(`__apx.view.root.parent === __apx.S.world.scene`), await ev('__apx.state'));
await step(5);
const tower = await ev(`[...document.querySelectorAll('#towerRows li')].map(l => l.innerText.replace(/\\s+/g, ' ').trim())`);
check('the race tower agrees with the order shown', JSON.stringify(tower) === JSON.stringify(['7 LAWSON', '8 BEARMAN', '9 HÜLKENBERG', '10 PÉREZ', '11 HAMILTON']), tower);
check('the driving camera is back behind the car', await ev(`Math.hypot(__apx.camera.position.x - __apx.car.x, __apx.camera.position.z - __apx.car.z) < 40`), 0);

// 2. Enter on the starting grid goes straight to the lights
await toSetup(); await ev(`document.getElementById('startRace').click(); 1`); await until(`__apx.state === 'intro'`, 240, 'the cars');
for (let k = 0; k < 120 && await ev('__apx.state') === 'intro'; k++) await step(10);
await step(150); // into the second card
check('second race: on the second card', await ev('__apx.state') === 'lineup' && await ev('__apx.lineup.k') === 1, [await ev('__apx.state'), await ev('__apx.lineup && __apx.lineup.k')]);
await press('Enter');
check('Enter: the lights at once', await ev('__apx.state') === 'grid' && await ev('__apx.lineup === null'), await ev('__apx.state'));

// 3. Enter during the fly-over skips the starting grid too
await toSetup(); await ev(`document.getElementById('startRace').click(); 1`); await until(`__apx.state === 'intro'`, 240, 'the cars'); await step(30); await press('Enter');
check('Enter in the fly-over: straight to the lights', await ev('__apx.state') === 'grid', await ev('__apx.state'));

// 4. five AI cars: three cards, the player on the right of the last
await toSetup();
for (let k = 0; k < 6 && await ev(`localStorage.getItem('apex.set.rivals')`) !== '5'; k++) await ev(`document.querySelector('#setupTiles [data-tile=rivals]').click(); 1`);
check('five opponents chosen', await ev(`localStorage.getItem('apex.set.rivals')`) === '5', await ev(`localStorage.getItem('apex.set.rivals')`));
await ev(`document.getElementById('startRace').click(); 1`); await until(`__apx.state === 'intro' && __apx.S.rivals && __apx.S.rivals.list.length === 5`, 240, 'the five cars');
for (let k = 0; k < 120 && await ev('__apx.state') === 'intro'; k++) await step(10);
check('six cars: the starting grid again', await ev('__apx.state') === 'lineup' && await ev('__apx.lineup.order.length') === 6, await ev('__apx.state'));
await step(250); await sleep(900); await step(1); c = await cards();
check('the third card is the last: 5th, and the player 6th on the right, marked You', await ev('__apx.lineup && __apx.lineup.k') === 2 && !!c && c.length === 2 && /^5TH /i.test(c[0]) && /^6TH Ferrari HAMILTON YOU$/i.test(c[1]), c);
await shot('lineup-six-cars');
await step(130);
check('and then the lights', await ev('__apx.state') === 'grid', await ev('__apx.state'));

// 5. no AI cars: no starting grid
await toSetup();
for (let k = 0; k < 6 && await ev(`localStorage.getItem('apex.set.rivals')`) !== '0'; k++) await ev(`document.querySelector('#setupTiles [data-tile=rivals]').click(); 1`);
await ev(`document.getElementById('startRace').click(); 1`); await until(`__apx.state === 'intro' && !__apx.S.rivals`, 60, 'the session');
let was = false; for (let k = 0; k < 120 && await ev('__apx.state') !== 'grid'; k++) { await step(10); if (await ev('__apx.state') === 'lineup') was = true; }
check('alone against the clock: the fly-over, then the lights', !was && await ev('__apx.state') === 'grid', was);
check('no page errors', errs.length === 0, errs.slice(0, 3));
// 6. a line too slow for the suits (here: they never arrive): no card with an empty side, straight to the lights
await ev(`localStorage.setItem('apex.set.rivals', '3'); 1`); await cmd('Network.enable'); await cmd('Network.setBlockedURLs', { urls: ['*/driver/skins/*'] });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza' }); await sleep(1500);
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load again');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'race settings');
await ev(`document.getElementById('startRace').click(); 1`); await until(`__apx.state === 'intro' && __apx.S.rivals && __apx.S.rivals.list.length === 3`, 240, 'the three cars');
await sleep(1500); await ev(`__apx.renderer.setAnimationLoop(null); 1`);
was = false; for (let k = 0; k < 120 && await ev('__apx.state') !== 'grid'; k++) { await step(10); if (await ev('__apx.state') === 'lineup') was = true; }
check('suits that have not arrived: the fly-over, then the lights', !was && await ev('__apx.state') === 'grid' && await ev('__apx.lineupFor') === false, was);

console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
