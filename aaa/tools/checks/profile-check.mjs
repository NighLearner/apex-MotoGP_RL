// The player's record on the Player screen, in a hidden copy of the game: empty for a new player, then a race won against
// the AI cars with a lap and some driving, then a handle claimed on the local leaderboard (the record goes with it and the
// best lap shows its place), then the same handle on a "second device". Also: names over the AI cars in a single-player race.
//   node tools/checks/profile-check.mjs [folder for pictures]     needs the dev server on port 5391; about 2 minutes
// It claims a made-up handle (t_...), so it is for the local server only: never run it against the live site.
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
const PORT = 9683, PROF = '/tmp/browser-gp-profile-chrome', BASE = process.env.BASE || 'http://localhost:5391/', OUT = process.argv[2];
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
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) { console.log('This check claims a handle: local servers only.'); process.exit(2); }
const shot = async name => { if (!OUT) return; await sleep(500); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const state = () => ev(`__apx.state`);
const big = () => ev(`[...document.querySelectorAll('#recBig dd')].map(e => e.textContent)`), small = () => ev(`[...document.querySelectorAll('#recSmall dd')].map(e => e.textContent)`);
const labels = () => ev(`[...document.querySelectorAll('#recBig dt')].map(e => e.textContent)`);
const shown = id => ev(`getComputedStyle(document.getElementById('${id}')).display !== 'none'`);
const openPlayer = async () => { if (await state() !== 'menu') { await ev(`__apx.show('menu'); 1`); await sleep(200); } await ev(`document.querySelector('[data-go=hub]').click(); 1`); await until(`__apx.state === 'hub'`, 5, 'the Player hub'); await ev(`document.getElementById('hubMe').click(); 1`); await until(`__apx.state === 'account'`, 5, 'the Player screen'); await sleep(900); };
const load = async () => { await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nopodium&circuit=monza' }); await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load'); await ev(`document.getElementById('titleGo').click(); 1`); await sleep(400); };
await load();

// ── a new player ──
await openPlayer();
check('a new player: four large numbers, all nought', JSON.stringify(await big()) === '["0","0","0","0"]', await big());
check('named Races finished, Wins, Podiums, Laps', JSON.stringify(await labels()) === '["Races finished","Wins","Podiums","Laps"]', await labels());
check('four small ones: no clean-lap share yet, 0.0 km, 0 min, 0', JSON.stringify(await small()) === '["–","0.0 km","0 min","0"]', await small());
check('a note says it is counted in this browser; no laps table and no sign-out for a player with no handle', /this browser/.test(await ev(`document.getElementById('recNote').textContent`)) && !(await shown('recLaps')) && !(await shown('accNav')) && await shown('accOut'), 0);
await shot('profile-new-player');

// ── a race against the AI cars ──
await ev(`__apx.show('menu'); document.querySelector('#menuList [data-go=single]').click(); 1`); await until(`__apx.state === 'single'`, 5, 'the circuit screen');
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 10, 'race settings');
await ev(`document.getElementById('startRace').click(); 1`); await until(`['intro', 'lineup', 'grid'].includes(__apx.state)`, 90, 'the race to load');
await ev(`__apx.press('Enter'); 1`); await until(`__apx.state === 'grid'`, 10, 'the grid'); await sleep(2800);
const tags = await ev(`[...document.querySelectorAll('#tags i')].filter(e => getComputedStyle(e).display !== 'none').map(e => e.firstChild.textContent)`), drivers = await ev(`__apx.S.rivals.list.map(r => r.team.driver)`);
const boxes = await ev(`[...document.querySelectorAll('#tags i')].filter(e => getComputedStyle(e).display !== 'none').map(e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; })`);
const overlap = boxes.some((a, i) => boxes.some((b, k) => k > i && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]));
check('single player, on the grid from the back: names over the AI cars ahead', tags.length >= 2 && tags.every(t => drivers.includes(t)), [tags, drivers]);
check('no name lies over another', !overlap, boxes);
await shot('single-player-name-tags');
await until(`__apx.state === 'drive'`, 30, 'the lights');
check('slipstream: every car is told of the ten others', await ev(`[__apx.S.tc, ...__apx.S.rivals.list.map(r => r.tc)].every(t => t.sim.simu.wake.length === 10 && !t.sim.simu.wake.includes(t.sim.simu))`), await ev(`__apx.S.tc.sim.simu.wake && __apx.S.tc.sim.simu.wake.length`));
check('nothing on screen says the lap will not count', await ev(`!document.getElementById('flag') && !/will not count/i.test(document.getElementById('hud').innerText)`), 0);
await ev(`__apx.key('ArrowUp', true); 1`); await sleep(5000); await ev(`__apx.key('ArrowUp', false); 1`);
const went = await ev(`Math.round(__apx.car.idx * __apx.S.T.ds)`);
await ev(`__apx.lap(88.2); 1`); // a clean lap, as if one had been driven
await ev(`for (const r of __apx.S.rivals.list) r.crossings = -3; __apx.finish(); 1`); // every AI car is put laps behind: the player takes the flag first
await sleep(600);
check('the flag: first of eleven', /^1st of 11$/.test(await ev(`document.getElementById('finishPlace').textContent`)), await ev(`document.getElementById('finishPlace').textContent`));
await ev(`__apx.show('menu'); 1`); await sleep(300); await openPlayer();
check('after it: 1 race finished, 1 win, 1 podium, 1 lap', JSON.stringify(await big()) === '["1","1","1","1"]', await big());
check('one of each is named in the singular', JSON.stringify(await labels()) === '["Race finished","Win","Podium","Lap"]', await labels());
const sm = await small();
check('clean laps 100%, some distance driven, no race with friends', sm[0] === '100%' && /^0\.[1-9] km$/.test(sm[1]) && sm[2] === '0 min' && sm[3] === '0', [sm, went]);
await shot('profile-after-a-race');

// ── a handle: the record and the lap go with it ──
const handle = 't_' + Math.random().toString(36).slice(2, 10);
await ev(`document.getElementById('handleIn').value = '${handle}'; document.getElementById('handleGo').click(); 1`);
await until(`document.getElementById('accName').textContent === '${handle}' && /Monza/.test(document.getElementById('recLapRows').textContent)`, 15, 'the handle and its lap');
check('signed in: the handle, the team and the date it was claimed', /^Ferrari, racing since \d+ \w+ 20\d\d$/.test(await ev(`document.getElementById('recTeam').textContent`)) && await shown('accNav') && !(await shown('accOut')), await ev(`document.getElementById('recTeam').textContent`));
check('the record is unchanged', JSON.stringify(await big()) === '["1","1","1","1"]', await big());
const row = await ev(`document.getElementById('recLapRows').innerText.replace(/\\s+/g, ' ').trim()`);
check('best laps: Monza, 1:28.200, and its place on the leaderboard', /^Monza 1:28\.200 \d+(st|nd|rd|th) of \d+$/.test(row), row);
await shot('profile-with-handle');
const acc = JSON.parse(await ev(`localStorage.getItem('apex.account')`)), api = async data => (await fetch(BASE + 'api/record', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ handle: acc.handle, key: acc.key, ...data }) })).json();
let srv = await api({});
check('the server holds the same record under the handle', srv.record && srv.record.races === 1 && srv.record.wins === 1 && srv.record.laps === 1 && srv.record.clean === 1 && srv.record.m > 50 && srv.record.s >= 4, srv.record);
check('nothing is left waiting to be sent', JSON.stringify(Object.values(JSON.parse(await ev(`localStorage.getItem('apex.record')`)).due)) === '[0,0,0,0,0,0,0,0]', await ev(`localStorage.getItem('apex.record')`));

// ── the same handle elsewhere ──
await api({ add: { races: 2, wins: 1, podiums: 1, laps: 30, clean: 12, m: 180000, s: 4000, rooms: 2 } }); // what another device has counted
await ev(`localStorage.removeItem('apex.record'); 1`); await load(); await openPlayer(); // a browser that has the handle but has counted nothing
await until(`document.querySelector('#recBig dd').textContent === '3'`, 10, 'the record from the server');
check('a browser with the handle and nothing counted shows the handle\'s whole record', JSON.stringify(await big()) === '["3","2","2","31"]', await big());
const sm2 = await small();
check('and the small numbers: 42% clean, 180 km, 1 h 6 min, 2 races with friends', sm2[0] === '42%' && sm2[1] === '180 km' && sm2[2] === '1 h 6 min' && sm2[3] === '2', sm2);
await shot('profile-second-device');
await ev(`document.getElementById('accLeave').click(); 1`); await sleep(500);
check('signed out: the claim form is back, with the note', await shown('accOut') && !(await shown('accNav')) && /this browser/.test(await ev(`document.getElementById('recNote').textContent`)), 0);
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
