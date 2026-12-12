// Watching a public room (server/rooms.mjs, worker/room.js): first the room server's rules with scripted players and
// scripted spectators, then one hidden copy of the game that presses Watch on a room that is racing.
//   node tools/mp/spectate-check.mjs [folder for pictures]        needs the dev server on port 5391; about 2 minutes
//   BASE=http://localhost:8788/ node tools/mp/spectate-check.mjs   the Cloudflare version run locally (npx wrangler@4 dev --port 8788)
//   RULES=1 node tools/mp/spectate-check.mjs                       the rules only, no hidden game
// It makes rooms, so it is for local servers: it refuses any other address.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, readFileSync } from 'node:fs';
import { buildTrack, fitRunoff } from '../../src/track.js';
const PORT = 9683, PROF = '/tmp/browser-gp-spectate-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws');
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(BASE)) { console.log('This check makes rooms: local servers only.'); process.exit(2); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const list = async () => (await (await fetch(BASE + 'api/rooms')).json()).rooms;
const row = async code => (await list()).find(r => r.code === code);
const c = JSON.parse(readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8')), T = fitRunoff(buildTrack({ name: c.name, width: c.width || 12, pts: c.pts, gravel: c.gravel, kerbs: c.kerbs, paint: c.paint, paved: c.paved, sides: c.sides, kerbColours: c.kerbColours }), 11);

// A scripted connection: a player, or a spectator with watch=1. It keeps every message but car reports (those are counted),
// says it is ready when a race is called, and while driving reports a car along the middle of the road. relay: send the
// reports through the room with to: [] once someone watches, as the game does when all its links to players are direct.
const conn = async (q, o = {}) => {
  const f = new WebSocket(`${WS}mp?${q}`), p = { ws: f, got: [], poses: 0, poseFrom: new Set(), id: 0, hello: null, bye: '', watchers: 0, s: o.from || 0, laps: 1, driving: false };
  f.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'pose') { p.poses++; p.poseFrom.add(m.id); return; } if (m.t === 'bots' || m.t === 'pong') return;
    p.got.push(m); if (m.t === 'hello') { p.id = m.id; p.hello = m; } if (m.room) p.room = m; if (m.t === 'bye') p.bye = m.why; if (m.t === 'watchers') p.watchers = m.n;
    if (m.t === 'start' && m.warm && !o.watch) f.send(JSON.stringify({ t: 'ready' }));
  };
  await new Promise(r => { f.onopen = r; f.onerror = r; }); for (let i = 0; i < 40 && !p.hello && !p.bye; i++) await sleep(50);
  p.send = m => { if (f.readyState === 1) f.send(JSON.stringify(m)); }; p.seen = t => p.got.filter(m => m.t === t);
  p.leave = async () => { p.driving = false; clearInterval(p.timer); p.send({ t: 'leave' }); await sleep(150); try { f.close(); } catch { /* gone */ } };
  let last = Date.now();
  p.timer = setInterval(() => { const now = Date.now(), dt = (now - last) / 1000; last = now; if (!p.driving) return;
    p.s += (o.speed || 60) * dt; if (p.s >= T.len) { p.s -= T.len; p.laps++; }
    const i = Math.round(p.s / T.ds) % T.N, h = T.th[i], v = o.speed || 60, msg = { t: 'pose', p: [+T.x[i].toFixed(2), +(T.y[i] + 0.33).toFixed(3), +T.z[i].toFixed(2), +h.toFixed(4), 0, 0, v, 0, +p.s.toFixed(1), p.laps, +(Math.sin(h) * v).toFixed(2), +(Math.cos(h) * v).toFixed(2), 0, now, 0] };
    if (o.relay) { if (p.watchers) msg.to = []; else return; } // a player whose links are all direct sends nothing through the room unless someone watches
    p.send(msg); }, 33);
  return p;
};

// ── the rules ──
const host = await conn('name=Hosty&team=mclaren&open=1&circuit=monza', { relay: true, from: 300 }), code = host.room.room;
const guest = await conn(`room=${code}&name=Guesty&team=williams`, { from: 200 });
const priv = await conn('name=Quiet&team=haas');
const w1 = await conn(`room=${code}&watch=1`, { watch: true });
check('a spectator gets in: hello says watch, no seat number, and the room as it is', w1.hello && w1.hello.watch === true && w1.hello.id === 0 && w1.hello.room === code && w1.hello.players.length === 2 && !w1.hello.start, w1.hello || w1.bye);
await sleep(300);
let r = await row(code);
check('the spectator is not a player: two players in the room and on the list', host.room.players.length === 2 && r && r.players === 2 && r.seats.length === 2, [host.room.players.length, r]);
check('the players are told one person is watching', host.watchers === 1 && guest.watchers === 1, [host.watchers, guest.watchers]);
const wp = await conn(`room=${priv.room.room}&watch=1`, { watch: true });
check('a private room cannot be watched', /public rooms/.test(wp.bye) && !wp.hello, wp.bye);
const nobody = await conn('room=ZZZZ&watch=1', { watch: true });
check('a code with no room: refused', /no room/i.test(nobody.bye), nobody.bye);
const more = []; for (let i = 0; i < 7; i++) more.push(await conn(`room=${code}&watch=1`, { watch: true }));
const ninth = await conn(`room=${code}&watch=1`, { watch: true });
check('eight spectators at most', more.every(p => p.hello) && /as many people watching/.test(ninth.bye), [more.filter(p => p.hello).length, ninth.bye]);
await sleep(300); check('the players are told eight watch', host.watchers === 8, host.watchers);
for (const p of more) await p.leave(); await sleep(400);
check('when spectators go, the players are told', host.watchers === 1, host.watchers);
const chats = host.seen('chat').length;
w1.send({ t: 'chat', q: 0 }); w1.send({ t: 'name', name: 'Sneaky' }); w1.send({ t: 'start' }); w1.send({ t: 'team', team: 'audi' }); await sleep(400);
check('a spectator can say nothing: no chat, no name, no start', host.seen('chat').length === chats && host.room.state === 'lobby' && !host.room.players.some(p => p.name === 'Sneaky') && !host.seen('start').length, host.room.state);
guest.send({ t: 'chat', q: 1 }); await sleep(300);
check('a spectator reads the chat', w1.seen('chat').some(m => m.q === 1), w1.seen('chat'));
host.send({ t: 'setup', laps: 1 }); await sleep(200);
host.send({ t: 'start' }); await sleep(600);
check('the race is called: the spectator hears it, the grid is the two players only', w1.seen('start').length === 1 && w1.seen('start')[0].grid.slice().sort().join() === [host.id, guest.id].sort().join(), w1.seen('start'));
for (let i = 0; i < 20 && !w1.seen('go').length; i++) await sleep(100);
check('the warm-up does not wait for the spectator: everyone ready, go', w1.seen('go').length === 1 && host.seen('go').length === 1, [w1.seen('go'), host.seen('go')]);
host.driving = guest.driving = true; await sleep(1500);
check('the spectator gets every car\'s reports: sent to everyone and sent through the room with to: []', w1.poseFrom.has(host.id) && w1.poseFrom.has(guest.id) && w1.poses > 40, [w1.poses, [...w1.poseFrom]]);
const gotFromHost = guest.poseFrom.has(host.id);
check('reports with to: [] go to spectators only, not to the other player', !gotFromHost, [...guest.poseFrom]);
const w2 = await conn(`room=${code}&watch=1`, { watch: true });
check('a spectator who comes mid-race gets the race start with its lights time, and players are not waiting for it', w2.hello && w2.hello.start && w2.hello.start.t === 'start' && Number.isFinite(w2.hello.start.at) && w2.hello.start.warm === false, w2.hello && w2.hello.start);
const late = await conn(`room=${code}&name=Late&team=audi`);
check('players still cannot join mid-race', /middle of a race/.test(late.bye), late.bye);
r = await row(code); check('on the list: racing, two players', r && r.state === 'race' && r.players === 2, r);
await sleep(Math.max(0, (w1.seen('go')[0].at || 0) - Date.now()) + 300);
host.send({ t: 'finish', time: 81.2 }); guest.send({ t: 'finish', time: 83.4 }); await sleep(500);
check('the race finishes without the spectators: over, nobody missing', host.seen('over').length === 1 && host.seen('over')[0].dnf.length === 0, host.seen('over'));
check('the spectators see the finishes and the end', w1.seen('finish').length === 2 && w1.seen('over').length === 1 && w2.seen('over').length === 1, [w1.seen('finish').length, w1.seen('over').length]);
host.driving = guest.driving = false;
await w2.leave(); await guest.leave(); await host.leave(); await sleep(500);
check('when the players have all gone, the spectator is told and let go', /left that room/i.test(w1.bye), w1.bye);
await w1.leave(); await priv.leave();
for (const p of [wp, nobody, ninth, late]) await p.leave();
if (process.env.RULES) { console.log(bad ? `FAILED: ${bad}` : 'all passed (the rules only)'); process.exit(bad ? 1 : 0); }

// ── the game ──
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
const shot = async name => { if (!OUT) return; await sleep(400); const res = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(res.result.data, 'base64')); };
const seen = sel => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.offsetParent !== null; })()`);
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nodaily&pr=0.5&circuit=monza' });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
await ev(`document.getElementById('titleGo').click(); 1`); await sleep(300); await ev(`document.querySelector('#menuList [data-go=multi]').click(); 1`);
await until(`__apx.state === 'multi'`, 10, 'the Multiplayer screen');

// a room that is waiting: Watch shows the room, without the controls a player has
const L1 = await conn('name=Waiter&team=audi&open=1&circuit=suzuka'), codeL = L1.room.room, L2 = await conn(`room=${codeL}&name=Wanda&team=haas`);
await until(`!!document.querySelector('#mpRooms .mpW[data-code="${codeL}"]')`, 20, 'the waiting room on the list');
await ev(`document.querySelector('#mpRooms .mpW[data-code="${codeL}"]').click(); 1`);
await until(`__apx.mp && __apx.mp.watching && __apx.mp.room === '${codeL}' && __apx.state === 'multi'`, 10, 'the room screen');
await sleep(400);
const lob = await ev(`(() => { const vis = id => { const e = document.getElementById(id); return !!e && e.offsetParent !== null; }; return { watching: document.getElementById('s-multi').classList.contains('watching'), drivers: document.querySelectorAll('#mpPlayers > div:not(.open)').length, team: vis('mpTeam'), start: vis('mpStart'), say: vis('mpSay'), name: vis('mpName'), leave: vis('mpLeave'), focus: document.activeElement && document.activeElement.id, msg: document.getElementById('mpMsg').textContent }; })()`);
check('watching a waiting room: its two drivers, no team, start, name or typing, the keyboard on Leave', lob && lob.watching && lob.drivers === 2 && !lob.team && !lob.start && !lob.say && !lob.name && lob.leave && lob.focus === 'mpLeave' && !lob.msg, lob);
check('the waiting room still has two players, on the list too', L1.room.players.length === 2 && (await row(codeL))?.players === 2 && L1.watchers === 1, [L1.room.players.length, L1.watchers]);
await shot('spectate-lobby');
await ev(`document.getElementById('mpLeave').click(); 1`); await until(`!__apx.mp && __apx.state === 'multi'`, 8, 'leaving the waiting room');
await sleep(400); check('Leave: out of it, and the players are told', await ev(`!__apx.mp`) && L1.watchers === 0, L1.watchers);
await L2.leave(); await L1.leave();

const H = await conn('name=Kazu27&team=mercedes&open=1&circuit=monza', { relay: true, from: 400, speed: 55 }), code2 = H.room.room;
const G = await conn(`room=${code2}&name=Mika&team=ferrari`, { from: 250, speed: 50 });
H.send({ t: 'setup', laps: 1 }); await sleep(200); H.send({ t: 'start' });
for (let i = 0; i < 30 && !H.seen('go').length; i++) await sleep(100);
const goAt = H.seen('go')[0].at; H.driving = G.driving = true;
await until(`!!document.querySelector('#mpRooms .mpW[data-code="${code2}"]')`, 20, 'the room on the list');
check('a racing public room has a Watch button on the list (its Join is off)', await ev(`(() => { const w = document.querySelector('#mpRooms .mpW[data-code="${code2}"]'), j = document.querySelector('#mpRooms .mpR[data-code="${code2}"]'); return !!w && !w.disabled && w.offsetParent !== null && j.disabled; })()`), 0);
await shot('spectate-list');
await ev(`document.querySelector('#mpRooms .mpW[data-code="${code2}"]').click(); 1`);
await until(`__apx.mp && __apx.mp.watching && __apx.mp.racing && (__apx.state === 'grid' || __apx.state === 'drive') && __apx.after && __apx.after.why === 'watch'`, 90, 'the race to load for watching');
check('pressing Watch loads the race and follows it as a spectator', await ev(`!!(__apx.mp && __apx.mp.watching && __apx.after && __apx.after.why === 'watch')`), await ev(`[__apx.state, __apx.mp && __apx.mp.racing, __apx.after && __apx.after.why]`));
await sleep(Math.max(0, goAt - Date.now()) + 1500);
await until(`__apx.state === 'drive'`, 20, 'lights out');
const pos = () => ev(`[...__apx.mp.remotes.values()].map(r => [r.id, +r.car.x.toFixed(1), +r.car.z.toFixed(1)])`);
const a = await pos(); await sleep(1500); const b = await pos();
const moved = a && b && a.length === 2 && a.every((p, k) => Math.hypot(p[1] - b[k][1], p[2] - b[k][2]) > 20);
check('the two players\' cars are there and moving', moved, [a, b]);
check('no car of its own in the race and no seat: the room still has two players', await ev(`__apx.mp.players.length === 2 && !__apx.mp.players.some(p => p.id === __apx.mp.id)`) && H.room.players.length === 2 && (await row(code2))?.players === 2, [H.room.players.length, await row(code2)]);
check('the players were told someone watches', H.watchers === 1, H.watchers);
check('the Spectating tag shows the room code', await ev(`getComputedStyle(document.getElementById('specTag')).display !== 'none'`) && (await ev(`document.getElementById('specTag').textContent`) || '').includes(code2), await ev(`document.getElementById('specTag').textContent`));
const w0 = await ev(`__apx.after.watch`); await ev(`__apx.press('ArrowRight'); 1`); await sleep(400); const w1b = await ev(`__apx.after.watch`);
check('right arrow follows the other car', w0 != null && w1b != null && w0 !== w1b, [w0, w1b]);
check('the camera is on the car being followed', await ev(`(() => { const r = __apx.mp.remotes.get(__apx.after.watch); return r && __apx.camera.position.distanceTo({ x: r.car.x, y: r.car.y, z: r.car.z }) < 40; })()`), 0);
await shot('spectate-race');
check('its own car is out of sight and parked, and off the minimap', await ev(`!__apx.view.root.visible && Math.abs(__apx.S.car.vx) < 0.5 && document.getElementById('miniCar').style.display === 'none'`), await ev(`[__apx.view.root.visible, __apx.S.car.vx]`));
await ev(`__apx.press('Enter'); 1`); await until(`__apx.state === 'results'`, 5, 'the live result');
const live = await ev(`({ line: document.getElementById('resultsLine').textContent, rows: document.querySelectorAll('#resultsTable tr').length, still: (document.getElementById('resultsTable').textContent.match(/Still racing/g) || []).length, save: document.getElementById('saveLap').classList.contains('hidden'), watch: !document.querySelector('#resultsList [data-result=watch]').classList.contains('hidden') })`);
check('Enter mid-race: the result so far, both cars still racing, no lap to save, and Watch the race', live && /You watched room/.test(live.line) && live.rows === 3 && live.still === 2 && live.save && live.watch, live);
await ev(`document.querySelector('#resultsList [data-result=watch]').click(); 1`); await until(`__apx.state === 'drive'`, 5, 'back to watching');
check('Watch the race goes back to following the cars', await ev(`__apx.state === 'drive' && __apx.after.why === 'watch'`), await ev(`__apx.state`));
await ev(`__apx.mp.ws.close(); 1`); await sleep(300);
await until(`__apx.mp && !__apx.mp.back && __apx.mp.ws.readyState === 1`, 15, 'the spectator to come back');
const a2 = await pos(); await sleep(1000); const b2 = await pos();
check('a dropped connection comes back by itself and the race goes on being watched', await ev(`!!(__apx.mp && __apx.mp.watching && __apx.after && __apx.after.why === 'watch' && __apx.state === 'drive')`) && a2 && b2 && a2.length === 2 && a2.every((p, k) => Math.hypot(p[1] - b2[k][1], p[2] - b2[k][2]) > 15) && H.watchers === 1, [await ev(`__apx.state`), a2, b2, H.watchers]);
check('the spectator sends no car reports and no laps: no lap clock started', await ev(`__apx.lapClock.start < 0`) && G.poseFrom.size === 0, [await ev(`__apx.lapClock`), [...G.poseFrom]]);
H.send({ t: 'finish', time: 70.5 }); G.send({ t: 'finish', time: 72.25 });
await until(`__apx.state === 'podium' || __apx.state === 'results'`, 20, 'the podium');
if (await ev(`__apx.state === 'podium'`)) { await sleep(1500); await shot('spectate-podium'); check('at the podium the spectator\'s own car stays out of sight', await ev(`!__apx.view.root.visible`), 0); await ev(`__apx.press('Enter'); 1`); }
await until(`__apx.state === 'results'`, 30, 'the result');
check('when the race is over the spectator sees the result, without a line for itself', /You watched room/.test(await ev(`document.getElementById('resultsLine').textContent`) || '') && await ev(`document.querySelectorAll('#resultsTable tr.me').length === 0 && document.querySelectorAll('#resultsTable tr').length === 3`), await ev(`document.getElementById('resultsLine').textContent`));
check('the race finished for the players with nobody missing', H.seen('over').length === 1 && H.seen('over')[0].dnf.length === 0, H.seen('over'));
await shot('spectate-result');
// the host starts it again: the spectator follows into the new race, and Esc leaves for the list
H.driving = G.driving = false; H.send({ t: 'restart' });
await until(`__apx.mp && __apx.mp.racing && (__apx.state === 'grid' || __apx.state === 'drive') && __apx.after && __apx.after.why === 'watch'`, 60, 'the next race');
check('a new race from the same room is watched too', await ev(`__apx.after && __apx.after.why === 'watch'`), await ev(`__apx.state`));
await ev(`__apx.press('Escape'); 1`); await until(`!__apx.mp && __apx.state === 'multi'`, 10, 'leaving');
check('Esc leaves: back on the Multiplayer screen, out of the room', await ev(`!__apx.mp && __apx.state === 'multi' && !document.getElementById('s-multi').classList.contains('watching')`), await ev(`__apx.state`));
await sleep(500); check('the players are told nobody watches now', H.watchers === 0, H.watchers);
await G.leave(); await H.leave();
check('no errors in the page', !errs.length, errs);
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
