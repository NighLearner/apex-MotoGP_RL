// Open rooms and the room chat (server/open.mjs): first the room server's rules with
// scripted players, then the Multiplayer screen in a hidden copy of the game on a 1280 x 720 window.
//   node tools/mp/open-rooms-check.mjs [folder for pictures]        needs the dev server on port 5391
//   BASE=http://localhost:8788/ node tools/mp/open-rooms-check.mjs   the Cloudflare version run locally (npx wrangler@4 dev --port 8788)
//   RULES=1 node tools/mp/open-rooms-check.mjs                       the rules only, no hidden game
// It makes rooms and sends chat, so it is for local servers: it refuses any other address.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const PORT = 9677, PROF = '/tmp/browser-gp-open-rooms-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws');
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(BASE)) { console.log('This check makes rooms: local servers only.'); process.exit(2); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const list = async () => (await (await fetch(BASE + 'api/rooms?fresh=1')).json()).rooms;
// a scripted player: q = the address's extras. Keeps the last room message, the start message and every chat line it is sent.
// It says it is ready as soon as it is told of a start (a race begins with a warm-up: warm-check.mjs).
const player = async q => {
  const f = new WebSocket(`${WS}mp?${q}`), p = { ws: f, room: null, start: null, chat: [], bye: '', id: 0 };
  f.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'hello') p.id = m.id; if (m.room) p.room = m; if (m.t === 'start') p.start = m; if (m.t === 'start' && m.warm) f.send(JSON.stringify({ t: 'ready' })); if (m.t === 'chat') p.chat.push(m); if (m.t === 'bye') p.bye = m.why; };
  await new Promise(r => { f.onopen = r; f.onerror = r; }); for (let i = 0; i < 40 && !p.room && !p.bye; i++) await sleep(50);
  p.send = m => f.send(JSON.stringify(m)); p.leave = async () => { try { p.send({ t: 'leave' }); } catch { /* gone already */ } await sleep(150); };
  return p;
};
const row = async code => (await list()).find(r => r.code === code);

// ── the rules ──
const priv = await player('name=Quiet&team=haas'); await sleep(200);
check('a private room: not open, no AI cars, not on the list', priv.room && priv.room.open === false && priv.room.bots === 0 && !('ai' in priv.room) && !(await row(priv.room.room)), priv.room && [priv.room.open, priv.room.bots, priv.room.ai]);
const host = await player('name=Hosty&team=mclaren&open=1&circuit=suzuka'); await sleep(300);
const H = host.room, code = H.room;
check('a public room: open, at the circuit asked for, one player and no AI drivers', H.open === true && H.circuit === 'suzuka' && H.bots === 0 && !('ai' in H) && H.players.length === 1, [H.open, H.circuit, H.bots, H.ai, H.players]);
let r = await row(code);
check('it is on the list: circuit, laps, host, one player, one seat taken, waiting', r && r.circuit === 'suzuka' && r.laps === 3 && r.host === 'Hosty' && r.players === 1 && r.seats.join() === 'mclaren' && r.state === 'lobby', r);
const guest = await player(`room=${code}&name=Guesty&team=ferrari`); await sleep(300); r = await row(code);
check('a player who joins: two players, two seats on the list, still no AI drivers', guest.room && host.room.bots === 0 && !('ai' in host.room) && host.room.players.length === 2 && r.players === 2 && r.seats.join() === 'mclaren,ferrari', [host.room.bots, r]);
host.send({ t: 'setup', bots: 5 }); await sleep(250);
check('the host cannot add AI cars to a public room', host.room.bots === 0, host.room.bots);
guest.send({ t: 'chat', q: 0 }); await sleep(250);
check('a ready-made message reaches everyone, by its number', host.chat.length === 1 && host.chat[0].q === 0 && host.chat[0].id === guest.id && guest.chat.length === 1, host.chat);
guest.send({ t: 'chat', q: 1 }); await sleep(250);
check('a second message straight after is dropped', host.chat.length === 1, host.chat);
await sleep(1300); guest.send({ t: 'chat', text: '  hello   <b>there</b> ' }); await sleep(250);
check('typing is passed on in a public room, tidied', host.chat.length === 2 && host.chat[1].text === 'hello b there /b' && host.chat[1].id === guest.id && guest.chat.length === 2, host.chat[1]);
await sleep(1300); guest.send({ t: 'chat', text: 'go to www.example.com now' }); await sleep(250);
check('a message with a link is refused', host.chat.length === 2, host.chat);
await sleep(1300); guest.send({ t: 'chat', text: 'x'.repeat(300) }); await sleep(250);
check('a long message is cut to 120 letters', host.chat.length === 3 && host.chat[2].text.length === 120, host.chat[2] && host.chat[2].text.length);
await sleep(1300); guest.send({ t: 'chat', text: 'you are a Chutiya, bro' }); await sleep(250);
check('a rude word comes through as asterisks of the same length', host.chat.length === 4 && host.chat[3].text === 'you are a *******, bro', host.chat[3]);
await sleep(1300); guest.send({ t: 'chat', text: 'FUCK' }); await sleep(250);
check('a message that is only a rude word is still passed on, as asterisks', host.chat.length === 5 && host.chat[4].text === '****', host.chat[4]);
host.send({ t: 'setup', open: false }); await sleep(300);
check('the host makes it private: off the list', host.room.open === false && host.room.bots === 0 && !(await row(code)), [host.room.open, host.room.bots]);
host.send({ t: 'setup', bots: 3 }); await sleep(1300); guest.send({ t: 'chat', text: 'see you at turn one' }); await sleep(250);
check('in a private room the host may add AI cars, and typing is passed on too', host.room.bots === 3 && host.chat.length === 6 && host.chat[5].text === 'see you at turn one', [host.room.bots, host.chat[5]]);
host.send({ t: 'setup', open: true }); await sleep(300); r = await row(code);
check('open again: back on the list, and its AI cars are gone', host.room.open === true && host.room.bots === 0 && r && r.seats.length === 2, [host.room.open, host.room.bots, r]);
const anon = await player(`room=${code}&team=audi`), anon2 = await player(`room=${code}&team=haas`); await sleep(300);
const nameOf = p => (host.room.players.find(q => q.id === p.id) || {}).name;
check('two players with no name are told apart by their numbers', anon.id !== anon2.id && nameOf(anon) === 'Player ' + anon.id && nameOf(anon2) === 'Player ' + anon2.id, host.room.players.map(p => [p.id, p.name]));
anon2.send({ t: 'name', name: 'Player' }); await sleep(250);
check('a name changed to plain Player keeps the number', nameOf(anon2) === 'Player ' + anon2.id, nameOf(anon2));
host.send({ t: 'start' }); await sleep(300); r = await row(code);
const ids = [host, guest, anon, anon2].map(p => p.id).sort((x, y) => x - y);
check('the race starts with a grid of just the players, and no AI drivers are named', guest.start && !('ai' in guest.start) && guest.start.grid.slice().sort((x, y) => x - y).join() === ids.join(), guest.start);
check('on the list it shows as racing', r && r.state === 'race' && r.seats.length === 4, r);
const late = await player(`room=${code}&name=Late&team=audi`);
check('nobody can join mid-race', /middle of a race/.test(late.bye), late.bye);
await anon.leave(); await anon2.leave(); await guest.leave(); await host.leave(); await priv.leave(); await sleep(300);
check('when everyone has left, the room is off the list', !(await row(code)), await list());
if (process.env.RULES) { console.log(bad ? `FAILED: ${bad}` : 'all passed (the rules only)'); process.exit(bad ? 1 : 0); }

// ── the screen ──
rmSync(PROF, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(res => ws.onopen = res);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(res => { const i = ++id; waiting.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const res = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (res.result?.exceptionDetails) { errs.push(res.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 60)); return undefined; } return res.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await sleep(200); } console.log('     (timed out waiting for ' + what + ')'); return false; };
const shot = async name => { if (!OUT) return; await ev('__apx.frames(4); 1'); await sleep(700); const res = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(res.result.data, 'base64')); };
const text = el => ev(`document.getElementById('${el}').textContent`), click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click(); 1`);
const seen = el => ev(`(() => { const e = document.getElementById('${el}'); return !!e && e.offsetParent !== null; })()`);
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nodaily&nolineup&nopodium&pr=0.5&circuit=monza' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`__apx.renderer.setAnimationLoop(null); document.getElementById('titleGo').click(); 1`); await sleep(300); await click('#menuList [data-go=multi]'); await until(`__apx.state === 'multi'`, 10, 'the Multiplayer screen');
await ev(`(() => { const i = document.getElementById('mpName'); i.value = 'Tester'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(500);
check('before a room: Race now, Public, Private, the code field and the list, which says no room is waiting', await seen('mpQuickGo') && await seen('mpPublic') && await seen('mpCreate') && await seen('mpCode') && /No room is waiting/.test(await text('mpRooms') || ''), await text('mpRooms'));
check('with no room waiting, Quick race names the circuit it would open', /monza/i.test(await text('mpQuickName') || '') && /3 laps/.test(await text('mpQuickSub') || ''), [await text('mpQuickName'), await text('mpQuickSub')]);
await shot('find-empty');

const h2 = await player('name=Kazu27&team=mercedes&open=1&circuit=suzuka'), code2 = h2.room.room;
const g2 = await player(`room=${code2}&name=Mika&team=williams`);
await until(`document.querySelectorAll('#mpRooms .mpR').length === 1`, 16, 'the room on the list');
check('an open room shows on the list within a few seconds: circuit, host, seats', /Suzuka/i.test(await text('mpRooms') || '') && /host Kazu27/.test(await text('mpRooms') || '') && /2 of 14/.test(await text('mpRooms') || '') && await ev(`document.querySelectorAll('#mpRooms .mpR .dots i[style]').length === 2`), await text('mpRooms'));
check('Quick race shows that room: its circuit and two drivers on the grid', /suzuka/i.test(await text('mpQuickName') || '') && /2 drivers on the grid/.test(await text('mpQuickSub') || ''), [await text('mpQuickName'), await text('mpQuickSub')]);
await until(`!!document.querySelector('#mpRooms .mpR path[d]') && !!document.querySelector('#mpQuickMap path[d]')`, 8, 'the outlines');
check('the circuit\'s outline is drawn on the card and on the row', await ev(`!!document.querySelector('#mpRooms .mpR path[d]') && !!document.querySelector('#mpQuickMap path[d]')`), 0);
await shot('find-list');
await click('#mpQuickGo'); await until(`__apx.mp && __apx.mp.room === '${code2}'`, 15, 'joining the room');
check('Race now joins that room', await ev(`__apx.mp && __apx.mp.room`) === code2, await ev(`__apx.mp && __apx.mp.room`));
await sleep(400);
const seats = await ev(`({ all: document.getElementById('mpPlayers').children.length, open: document.querySelectorAll('#mpPlayers > .open').length, pings: document.querySelectorAll('#mpPlayers [data-ping]').length, tags: document.getElementById('mpPlayers').textContent })`);
check('the room: the three players and nobody else, the 11 open seats on one line', seats && seats.all === 4 && seats.open === 1 && /11 open seats/.test(seats.tags) && seats.pings === 3 && /Kazu27/.test(seats.tags) && /Mika/.test(seats.tags) && /Tester/.test(seats.tags), seats);
check('the heading is the circuit, with the laps and "Open to everyone"', /suzuka/i.test(await text('mpTitle') || '') && /3 laps · Contact on · Open to everyone/.test(await text('mpMeta') || '') && /^3 of 14\b/.test(await text('mpCount') || ''), [await text('mpTitle'), await text('mpMeta'), await text('mpCount')]);
check('in an open room the AI cars setting is not shown; the typing field and the ready-made messages are', !(await seen('mpBots')) && await seen('mpText') && await ev(`document.querySelectorAll('#mpTaps button').length === 6`), 0);
await click('#mpTaps button'); await until(`/Tester\\s*Ready/.test(document.getElementById('mpLog').textContent)`, 5, 'my message');
check('a tap on Ready shows in the chat under my name and reaches the others', /Tester\s*Ready/.test(await text('mpLog') || '') && h2.chat.some(c => c.q === 0), await text('mpLog'));
h2.send({ t: 'chat', q: 1 }); await until(`/Kazu27\\s*Good luck/.test(document.getElementById('mpLog').textContent)`, 5, 'the host\'s message');
check('another player\'s message shows with their name', /Kazu27\s*Good luck/.test(await text('mpLog') || ''), await text('mpLog'));
await sleep(1300); await ev(`(() => { const i = document.getElementById('mpText'); i.value = 'hello everyone'; document.getElementById('mpSay').requestSubmit(); })()`); await until(`/hello everyone/.test(document.getElementById('mpLog').textContent)`, 5, 'the typed message');
check('a typed message goes out in an open room too, and reaches the others', /Tester\s*hello everyone/.test(await text('mpLog') || '') && h2.chat.some(c => c.text === 'hello everyone'), [await text('mpLog'), h2.chat]);
await sleep(300); await ev(`(() => { const i = document.getElementById('mpText'); i.value = 'too soon'; document.getElementById('mpSay').requestSubmit(); })()`); await sleep(400);
check('a second message straight after is held back: it stays in the box and a note says why', await ev(`document.getElementById('mpText').value`) === 'too soon' && /message a second/i.test(await text('mpChatNote') || '') && !h2.chat.some(c => c.text === 'too soon'), [await ev(`document.getElementById('mpText').value`), await text('mpChatNote')]);
await sleep(1400); await ev(`(() => { const i = document.getElementById('mpText'); i.value = 'join www.example.com'; document.getElementById('mpSay').requestSubmit(); })()`); await sleep(400);
check('a message with a link is not sent, and a note says so', /Links are not sent/.test(await text('mpChatNote') || '') && !h2.chat.some(c => /example/.test(c.text || '')), await text('mpChatNote'));
await ev(`document.getElementById('mpText').value = ''; 1`);
await g2.leave(); await until(`/Mika left/.test(document.getElementById('mpLog').textContent)`, 5, 'the note');
check('the chat notes who leaves, and the seat is open again', /Mika left/.test(await text('mpLog') || '') && await ev(`document.querySelectorAll('#mpPlayers > div:not(.open)').length === 2 && /12 open seats/.test(document.querySelector('#mpPlayers > .open').textContent)`), await text('mpLog'));
const box = await ev(`(() => { const R = el => document.getElementById(el).getBoundingClientRect(), c = R('mpCols'), l = R('mpCircuitV'), ch = R('mpChat'), who = R('mpWho'), top = R('mpTop'); return { colsEnd: c.bottom, label: l.top, chatRight: ch.right, w: innerWidth, whoLeft: who.left, topRight: top.right, wide: document.documentElement.scrollWidth > innerWidth }; })()`);
check('on 1280 x 720 the room fits: nothing below the window, nothing off the side', box && box.colsEnd <= 720 && box.chatRight <= box.w && !box.wide, box);
await shot('room-open');
await click('#mpLeave'); await until(`!__apx.mp`, 5, 'leaving'); await h2.leave(); await sleep(400);
await until(`/No room is waiting/.test(document.getElementById('mpRooms').textContent)`, 18, 'the empty list');
check('back out, the list empties when that room closes', /No room is waiting/.test(await text('mpRooms') || ''), await text('mpRooms'));

await click('#mpQuickGo'); await until(`__apx.mp && __apx.mp.room && __apx.mp.host === __apx.mp.id`, 15, 'a room of its own');
const own = await ev(`({ open: __apx.mp.open, bots: __apx.mp.bots, drivers: document.querySelectorAll('#mpPlayers > div:not(.open)').length, circuit: __apx.mp.circuit })`), mine = await row(await ev(`__apx.mp.room`));
check('with no room waiting, Race now opens a public room of its own with the player alone in it, and it is on the list', own && own.open === true && own.bots === 0 && own.drivers === 1 && own.circuit === 'monza' && mine && mine.host === 'Tester' && mine.seats.length === 1, [own, mine]);
await click('#mpOpen'); await until(`__apx.mp.open === false && /Invite only/.test(document.getElementById('mpMeta').textContent)`, 5, 'private');
check('the Room setting makes it invite only: off the list, the AI cars setting comes back, the typing field stays', /Invite only/.test(await text('mpMeta') || '') && await seen('mpBots') && await seen('mpText') && !(await row(await ev(`__apx.mp.room`))), await text('mpMeta'));
await ev(`(() => { const i = document.getElementById('mpText'); i.value = 'see you at turn one'; document.getElementById('mpSay').requestSubmit(); })()`); await until(`/see you at turn one/.test(document.getElementById('mpLog').textContent)`, 5, 'the typed message');
check('a typed message shows in a private room', /Tester\s*see you at turn one/.test(await text('mpLog') || ''), await text('mpLog'));
await shot('room-private');
await click('#mpOpen'); await until(`__apx.mp.open === true`, 5, 'open again');
await click('#mpStart'); const started = await until(`(__apx.state === 'grid' || __apx.state === 'drive') && !__apx.warm`, 120, 'the race to load');
const race = await ev(`({ n: __apx.S.rivals ? __apx.S.rivals.list.length : 0, others: __apx.mp.remotes.size })`);
check('the race in a public room: the player alone on the grid, no AI cars', started && race && race.n === 0 && race.others === 0, race);
await shot('race-grid');
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? 'FAILED: ' + bad : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
