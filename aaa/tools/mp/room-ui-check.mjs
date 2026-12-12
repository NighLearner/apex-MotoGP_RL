// The multiplayer screens, in a hidden copy of the game with scripted players: the two ways in; as host, the eight seats,
// race length by presets and by minus and plus (any number of laps), the circuit chosen on the card strip, and nothing
// overlapping on a 1280 x 720 window; as a guest, everything the host chooses is locked and Start race is not offered.
//   node tools/mp/room-ui-check.mjs [folder for pictures]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9675, PROF = '/tmp/browser-gp-room-ui-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws');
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
const shot = async name => { if (!OUT) return; await ev('__apx.frames(4); 1'); await sleep(700); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const text = id => ev(`document.getElementById('${id}').textContent`), click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click(); 1`), press = code => ev(`__apx.press('${code}'); 1`);
const seen = id => ev(`(() => { const e = document.getElementById('${id}'); return !!e && e.offsetParent !== null; })()`);
// a scripted player: joins a room (or makes one, with no code) and keeps the last room message it was sent
const player = async (code, name, team) => { const f = new WebSocket(`${WS}mp?${code ? 'room=' + code + '&' : ''}name=${name}&team=${team}`), p = { ws: f, room: null }; f.onmessage = e => { const m = JSON.parse(e.data); if (m.room) p.room = m; }; await new Promise(r => f.onopen = r); return p; };
const load = async () => { await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nodaily&pr=0.5&circuit=monza' }); await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load'); await ev(`__apx.renderer.setAnimationLoop(null); document.getElementById('titleGo').click(); 1`); await sleep(300); await click('#menuList [data-go=multi]'); await until(`__apx.state === 'multi'`, 10, 'the Multiplayer screen'); };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

await load();
check('before a room: the name field, Make a room and Join with a code, and nothing of the room', await seen('mpName') && await seen('mpCreate') && await seen('mpCode') && await seen('mpJoin') && !(await seen('mpTop')) && !(await seen('mpPlayers')), 0);
check('the keyboard starts on Race now', await ev(`document.activeElement.id`) === 'mpQuickGo', await ev(`document.activeElement.id`));
await click('#mpJoin'); check('Join with no code says what a code is', /four letters/.test(await text('mpMsg') || ''), await text('mpMsg'));
await click('#mpCreate'); await until(`document.getElementById('mpRoom').textContent.length === 4 && document.getElementById('mpPlayers').children.length === 2`, 15, 'the room');
const code = await text('mpRoom');
check('as host: fourteen seats, one taken and the open ones on one line', await ev(`document.querySelectorAll('#mpPlayers > div:not(.open)').length === 1 && /13 open seats/.test(document.querySelector('#mpPlayers > .open').textContent)`), 0);
check('the keyboard starts on Start race', await ev(`document.activeElement.id`) === 'mpStart', await ev(`document.activeElement.id`));
const friend = await player(code, 'Friend', 'mclaren'); await until(`document.querySelectorAll('#mpPlayers > div:not(.open)').length === 2`, 8, 'the second player');
check('a friend who joins takes a seat, with name and team', /Friend/.test(await text('mpPlayers') || '') && await ev(`!!document.querySelector('#mpPlayers img[alt=McLaren]')`), await text('mpPlayers'));
check('race length starts at 3 laps', await text('mpLapsV') === '3 laps', await text('mpLapsV'));
await click('#mpLaps [data-step="1"]'); await until(`document.getElementById('mpLapsV').textContent === '4 laps'`, 5, '4 laps'); for (let i = 0; i < 25 && !(friend.room && friend.room.laps === 4); i++) await sleep(200); // the host sees its own press at once; the friend hears from the server
check('plus makes it 4 laps, a length the presets do not have, and the friend is told', friend.room && friend.room.laps === 4, friend.room && friend.room.laps);
await ev(`document.getElementById('mpLaps').focus(); 1`); await press('Minus'); await press('Minus'); await press('Minus'); await until(`document.getElementById('mpLapsV').textContent === '1 lap'`, 5, '1 lap');
await press('Minus'); await sleep(500);
check('the minus key takes it down to 1 lap and no lower', await text('mpLapsV') === '1 lap', await text('mpLapsV'));
await press('Enter'); await until(`document.getElementById('mpLapsV').textContent === '3 laps'`, 5, '3 laps');
check('Enter on the tile steps through the usual lengths', await text('mpLapsV') === '3 laps', await text('mpLapsV'));
check('with no AI cars there is no AI level tile, and the Room tile says Invite only', !(await seen('mpLevel')) && await text('mpOpenV') === 'Invite only', await text('mpOpenV'));
await click('#mpBots'); await click('#mpBots'); for (let i = 0; i < 25 && !(friend.room && friend.room.bots === 5); i++) await sleep(200);
check('two quick presses on AI cars give 5, here and for the friend, and the race length is kept', friend.room && friend.room.bots === 5 && friend.room.laps === 3 && /5/.test(await text('mpBots') || ''), friend.room && [friend.room.bots, friend.room.laps]);
check('with AI cars the AI level tile shows, at Normal', await seen('mpLevel') && await text('mpLevelV') === 'Normal' && friend.room.level === 'normal', [await text('mpLevelV'), friend.room.level]);
await click('#mpLevel'); await click('#mpLevel'); for (let i = 0; i < 25 && friend.room.level !== 'pro'; i++) await sleep(200);
check('two presses on it give Pro, here and for the friend, and the AI cars are kept', await text('mpLevelV') === 'Pro' && friend.room.level === 'pro' && friend.room.bots === 5, [await text('mpLevelV'), friend.room.level, friend.room.bots]);
friend.ws.send(JSON.stringify({ t: 'setup', circuit: 'spa', laps: 9 })); await sleep(600);
check('a guest cannot change the race', await text('mpLapsV') === '3 laps' && /Monza/.test(await text('mpEvName') || ''), await text('mpLapsV'));
await ev(`[...document.querySelectorAll('#mpCircuits button')].find(b => b.textContent.includes('Suzuka')).click(); 1`); await until(`/Suzuka/.test(document.getElementById('mpCircuitV').textContent)`, 5, 'Suzuka'); for (let i = 0; i < 25 && !(friend.room && friend.room.circuit === 'suzuka'); i++) await sleep(200);
check('pressing a circuit card chooses it for the room, and only that card is marked', friend.room && friend.room.circuit === 'suzuka' && await ev(`[...document.querySelectorAll('#mpCircuits .sel')].map(b => b.textContent).join('|')`) === 'JapanSuzuka', friend.room && friend.room.circuit);
await click('#mpPick'); await sleep(300);
check('Change circuit opens the circuit cards', await seen('mpCircuits'), 0);
const box = await ev(`(() => { const R = id => document.getElementById(id).getBoundingClientRect(), c = R('mpCols'), l = R('mpCircuitV'), s = R('mpCircuits'), last = document.querySelector('#mpCircuits button.sel').getBoundingClientRect(); return { colsEnd: c.bottom, label: l.top, strip: s.top, stripEnd: s.bottom, lastRight: last.right, h: innerHeight, w: innerWidth, wide: document.documentElement.scrollWidth > innerWidth }; })()`);
check('on 1280 x 720 nothing runs off', box && box.colsEnd <= box.h && box.stripEnd <= box.h && box.lastRight <= box.w && !box.wide, box);
await click('#mpPick'); await sleep(200);
check('pressing it again closes them', !(await seen('mpCircuits')), 0);
await ev(`(() => { const i = document.getElementById('mpName'); i.focus(); i.value = 'Renamed'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await until(`/Renamed/.test(document.getElementById('mpPlayers').textContent)`, 5, 'the new name');
check('the name can still be changed inside the room', friend.room && friend.room.players.some(p => p.name === 'Renamed'), friend.room && friend.room.players.map(p => p.name));
await shot('room-host');
friend.ws.close(); await click('#mpLeave'); await until(`document.getElementById('mpOut').offsetParent !== null`, 8, 'the screen before a room');
check('Leave room goes back to the two ways in', await seen('mpCreate') && !(await seen('mpTop')), 0);

// as a guest of a scripted host
const host = await player('', 'Kenji', 'mclaren'); for (let k = 0; k < 40 && !host.room; k++) await sleep(100);
await ev(`document.getElementById('mpCode').value = '${host.room.room}'; 1`); await click('#mpJoin'); await until(`document.getElementById('mpIn').offsetParent !== null && document.getElementById('mpPlayers').children.length === 3`, 15, 'the room as a guest');
check('as a guest: Start race is not offered and the note says to wait for the host', !(await seen('mpStart')) && /Waiting for \w+ to start the race/.test(await text('mpNote') || ''), await text('mpNote'));
check('race length, AI cars and the circuit cards are locked; Your team and Leave room are not', await ev(`document.getElementById('mpLaps').disabled && document.getElementById('mpBots').disabled && [...document.querySelectorAll('#mpCircuits button')].every(b => b.disabled) && !document.getElementById('mpTeam').disabled && !document.getElementById('mpLeave').disabled`), 0);
check('the keyboard starts on Your team', await ev(`document.activeElement.id`) === 'mpTeam', await ev(`document.activeElement.id`));
host.ws.send(JSON.stringify({ t: 'setup', circuit: 'spa', laps: 27 })); await until(`document.getElementById('mpLapsV').textContent === '27 laps'`, 5, '27 laps');
check('the host\'s choices show: 27 laps at Spa, its card marked', /Spa/.test(await text('mpEvName') || '') && !(await seen('mpPick')) && await ev(`document.querySelector('#mpCircuits .sel').textContent`) === 'BelgiumSpa-Francorchamps', await text('mpCircuitV'));
for (const laps of [0, 61, 2.5, '5']) host.ws.send(JSON.stringify({ t: 'setup', circuit: 'spa', laps })); await sleep(700);
check('the room refuses 0, 61, 2.5 and text as a race length', await text('mpLapsV') === '27 laps', await text('mpLapsV'));
await shot('room-guest');
check('no page errors', errs.length === 0, errs.slice(0, 3));
host.ws.close(); console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
