// The room's new parts, in a hidden copy of the game with scripted guests (12 Dec): ready up, grid order, contact,
// racing line, spectators, seats, password, the ⋯ menu (remove a driver, hand over host) and the R key.
//   node tools/mp/room-new-check.mjs [folder for pictures]        needs the dev server on port 5391
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9676, PROF = '/tmp/browser-gp-room-new-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws');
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
const player = async (code, name, team, extra = '') => { const f = new WebSocket(`${WS}mp?${code ? 'room=' + code + '&' : ''}name=${name}&team=${team}${extra}`), p = { ws: f, room: null, got: [], closed: 0 }; f.onmessage = e => { const m = JSON.parse(e.data); p.got.push(m.t); if (m.room) p.room = m; if (m.t === 'ping') f.send(JSON.stringify({ t: 'pong', c: m.c })); }; f.onclose = e => { p.closed = e.code; }; await new Promise(r => { f.onopen = r; f.onerror = r; }); return p; };
const wait = async (f, secs = 5) => { for (let i = 0; i < secs * 5 && !f(); i++) await sleep(200); return f(); };
const load = async () => { await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nodaily&pr=0.5&circuit=monza' }); await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load'); await ev(`__apx.renderer.setAnimationLoop(null); document.getElementById('titleGo').click(); 1`); await sleep(300); await click('#menuList [data-go=multi]'); await until(`__apx.state === 'multi'`, 10, 'the Multiplayer screen'); };

await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await load();
// as host
await click('#mpCreate'); await until(`document.getElementById('mpRoom').textContent.length === 4`, 15, 'the room');
const code = await text('mpRoom'), A = await player(code, 'Ana', 'mclaren'), B = await player(code, 'Bo', 'williams');
await until(`document.querySelectorAll('#mpPlayers > div:not(.open)').length === 3`, 8, 'two guests');
check('guests show Not ready, and Start race says it is waiting for them', /Not ready/.test(await text('mpPlayers')) && /0 of 2 ready/.test(await text('mpStartSub')), await text('mpStartSub'));
A.ws.send(JSON.stringify({ t: 'ready', on: true })); await until(`/1 of 2 ready/.test(document.getElementById('mpStartSub').textContent)`, 5, 'one ready');
check('a guest who readies up shows Ready and is counted', /Ana.*Ready/.test(await ev(`document.querySelector('#mpPlayers [data-id]:nth-child(2)').textContent`)), await ev(`document.querySelector('#mpPlayers [data-id]:nth-child(2)').textContent`));
const rows = [['mpGrid', 'grid', 'best'], ['mpContact', 'contactMode', 'lap1'], ['mpLine', 'line', 'off'], ['mpSpec', 'spectators', false]];
for (const [el, k, v] of rows) { await click('#' + el + ' [data-d="1"]') ; if (!(await ev(`!!document.querySelector('#${el} [data-d]')`))) await click('#' + el); await wait(() => A.room && A.room[k] === v); }
check('grid, contact, racing line and spectators reach the room', A.room.grid === 'best' && A.room.contactMode === 'lap1' && A.room.line === 'off' && A.room.spectators === false, A.room && [A.room.grid, A.room.contactMode, A.room.line, A.room.spectators]);
check('a room takes 14 drivers', A.room.seats === 14 && /11 open seats/.test(await text('mpPlayers')), [A.room.seats, await text('mpPlayers')]);
await click('#mpSeats [data-step="-1"]'); await wait(() => A.room.seats === 13);
check('seats go down to 13, and the list says 10 open seats', A.room.seats === 13 && /10 open seats/.test(await text('mpPlayers')), A.room.seats);
await click('#mpLock'); check('Password opens a field', await seen('mpPwSet'), 0);
await ev(`document.getElementById('mpPwNew').value = 'tyres'; document.getElementById('mpPwSet').requestSubmit(); 1`); await wait(() => A.room.locked);
check('setting a password locks the room, and the password is never sent', A.room.locked === true && !JSON.stringify(A.room).includes('tyres') && await text('mpLockV') === 'Set', A.room.locked);
const C1 = await player(code, 'Cy', 'haas'); await wait(() => C1.closed || C1.got.includes('bye')); // Node's WebSocket may not see a close the Cloudflare room starts: the room's goodbye message counts
const C2 = await player(code, 'Cy', 'haas', '&pw=tyres'); await wait(() => C2.room);
check('a join without the password is refused, with it accepted', (C1.closed === 4006 || (C1.got.includes('bye') && !C1.got.includes('hello'))) && !!C2.room, [C1.closed, !!C2.room]);
C2.ws.close(); await until(`document.querySelectorAll('#mpPlayers > div:not(.open)').length === 3`, 25, 'Cy gone');
// the ⋯ menu: remove Bo, then hand the room to Ana
await click(`#mpPlayers [data-more]:not([data-more="${A.room.players.find(p => p.name === 'Ana').id}"])`);
check('the ⋯ menu offers mute, make host and remove', await ev(`!document.getElementById('mpMenu').classList.contains('hidden')`) && /Mute in chat.*Make host.*Remove from room/.test(await text('mpMenu')), await text('mpMenu'));
await ev(`document.getElementById('mpMenu').classList.add('hidden'); 1`);
// the host's Remove on the row: the first press only asks, the second removes
const boId = A.room.players.find(p => p.name === 'Bo').id;
await click(`#mpPlayers [data-kick="${boId}"]`); await new Promise(r => setTimeout(r, 400));
check('Remove on a row: the first press asks "Remove?" and Bo stays', /Remove\?/.test(await ev(`document.querySelector('#mpPlayers [data-kick="${boId}"]').textContent`)) && !B.got.includes('kicked') && A.room.players.length === 3, [await ev(`(document.querySelector('#mpPlayers [data-kick="${boId}"]') || {}).textContent`), A.room.players.length]);
await click(`#mpPlayers [data-kick="${boId}"]`); await wait(() => B.closed || B.got.includes('bye'));
check('Remove from room: Bo is told and sent away (4003), and the seat frees', (B.closed === 4003 || B.got.includes('bye')) && B.got.includes('kicked') && await wait(() => A.room.players.length === 2), [B.closed, B.got.slice(-3)]);
const aId = A.room.players.find(p => p.name === 'Ana').id;
await click(`#mpPlayers [data-more="${aId}"]`); await click('#mpMenu [data-a="host"]'); await wait(() => A.room.host === aId);
await until(`document.getElementById('mpStart').classList.contains('hidden')`, 5, 'no longer host');
check('Make host hands the room over: Start race goes, Ready up comes, rows lock', A.room.host === aId && await seen('mpReady') && await ev(`document.getElementById('mpLaps').disabled`), A.room.host);
await press('KeyR'); await wait(() => A.room.players.find(p => p.name !== 'Ana').ready);
check('R readies the player up', A.room.players.find(p => p.name !== 'Ana').ready === true && /Ready/.test(await text('mpReady')), A.room.players);
await shot('room-new-guest');
check('no page errors', errs.length === 0, errs.slice(0, 3));
A.ws.close(); console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
