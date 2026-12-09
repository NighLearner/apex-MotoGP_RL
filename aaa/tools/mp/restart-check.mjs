// Restarting a room's race. First the rules, with scripted players only: the host can restart at any moment of the race
// and everyone is sent a new start; nobody else can; a player who had finished or retired races again. Then one real
// copy of the game (hidden Chrome): as a guest it has no restart button and is taken back to the grid when the host
// restarts; as the host it has the button in the pause menu and on the result screen.
//   node tools/mp/restart-check.mjs        needs the dev server on port 5391 (or BASE=https://f1.honkpop.com/); about 1.5 minutes
//   RULES=1 node tools/mp/restart-check.mjs   the rules only, no hidden game
// A race begins with a warm-up (warm-check.mjs): a scripted player says it is ready as soon as it is told of the start.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws') + 'mp', FAR = /^https:/.test(BASE) ? 4 : 1;
const sleep = ms => new Promise(r => setTimeout(r, ms * (ms < 1000 ? FAR : 1)));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
function player(name, room) {
  const ws = new WebSocket(`${WS}?name=${name}&team=mclaren${room ? '&room=' + room : ''}`), p = { ws, got: [], id: 0, room: '', name };
  p.ready = new Promise(res => { ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t !== 'pose' && m.t !== 'pong') p.got.push(m); if (m.t === 'start' && m.warm) ws.send(JSON.stringify({ t: 'ready' })); if (m.t === 'hello') { p.id = m.id; p.room = m.room; res(p); } }; });
  p.send = m => ws.send(JSON.stringify(m)); p.seen = t => p.got.filter(m => m.t === t); p.clear = () => { p.got.length = 0; };
  return p;
}

// ── the rules ──
{
  const a = await player('Ann').ready, b = await player('Bob', a.room).ready, c = await player('Cy', a.room).ready, all = [a, b, c];
  const lights = async () => { for (let i = 0; i < 100 && !all.every(p => p.seen('go').length); i++) await sleep(50); }; // everyone is ready, so the room says go: wait for it
  a.send({ t: 'restart' }); await sleep(300);
  check('in the lobby a restart does nothing', all.every(p => !p.seen('start').length), 0);
  a.send({ t: 'start' }); await sleep(300); await lights();
  const s1 = a.seen('start')[0];
  check('the host starts the race: everyone is sent the start, and once all are ready the time for the lights', all.every(p => p.seen('start').length === 1 && p.seen('go').length === 1) && s1.warm === true && s1.grid.length === 3, all.map(p => p.got.map(m => m.t)));
  for (const p of all) p.clear(); b.send({ t: 'restart' }); await sleep(300);
  check('a player who is not the host cannot restart it', all.every(p => !p.seen('start').length), all.map(p => p.got.map(m => m.t)));
  a.send({ t: 'finish', time: 120.5 }); b.send({ t: 'retire' }); await sleep(300);
  check('one has finished and one retired: the clock is running', c.seen('clock').length === 1 && c.seen('retire').length === 1, c.got.map(m => m.t));
  for (const p of all) p.clear(); const before = Date.now(); a.send({ t: 'restart' }); await sleep(300); await lights();
  const s2 = b.seen('start')[0], g2 = b.seen('go')[0];
  check('the host restarts: everyone is sent a new start and then the lights, a few seconds ahead, with all three on the grid', all.every(p => p.seen('start').length === 1 && p.seen('go').length === 1) && !!s2 && !!g2 && g2.at > before + 3000 && s2.grid.length === 3 && s2.laps === s1.laps && s2.circuit === s1.circuit, [s2, g2, all.map(p => p.seen('start').length)]);
  for (const p of all) p.clear(); b.send({ t: 'finish', time: 99.25 }); await sleep(300);
  check('the player who had retired is racing again: his finish counts', all.every(p => p.seen('finish').some(m => m.id === b.id && m.time === 99.25)), all.map(p => p.seen('finish')));
  check('and the old race\'s end is forgotten: nobody is told it is over', all.every(p => !p.seen('over').length), all.map(p => p.seen('over')));
  a.send({ t: 'finish', time: 101 }); c.send({ t: 'finish', time: 102 }); await sleep(300);
  check('all three finish the restarted race: it is over, with nobody left out', all.every(p => p.seen('over').length === 1 && p.seen('over')[0].dnf.length === 0), all.map(p => p.seen('over')));
  for (const p of all) p.clear(); a.send({ t: 'restart' }); await sleep(300);
  check('from the result the host can restart once more', all.every(p => p.seen('start').length === 1), all.map(p => p.seen('start').length));
  for (const p of all) p.ws.close(); await sleep(300);
}
if (process.env.RULES) { console.log(bad ? `FAILED: ${bad}` : 'all passed (the rules only)'); process.exit(bad ? 1 : 0); }

// ── the real game ──
const prof = `${tmpdir()}/browser-gp-restart`; fs.rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=9658', `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await new Promise(r => setTimeout(r, 2500));
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch('http://127.0.0.1:9658/json/new?about:blank', { method: 'PUT' })).json(); } catch { await new Promise(r => setTimeout(r, 500)); } }
const cdp = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => cdp.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
cdp.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); cdp.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(expr.slice(0, 70) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await new Promise(r => setTimeout(r, 200)); } check('waited for ' + what, false, await ev('__apx.state')); return false; };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza&pr=0.6&relay' });
await until("window.__apx && window.__apx.state === 'title'", 180, 'the game to load');
await ev("document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=multi]').click(); 1"); await sleep(300);
const shownBtn = sel => ev(`(() => { const b = document.querySelector('${sel}'); return !!b && getComputedStyle(b).display !== 'none' ? b.innerText.replace(/\\s+/g, ' ').trim() : ''; })()`);

// as a guest: a scripted player makes the room and is its host
const host = await player('Hana').ready;
await ev(`document.getElementById('mpCode').value = '${host.room}'; document.getElementById('mpJoin').click(); 1`);
await until('__apx.mp && __apx.mp.players && __apx.mp.players.length === 2', 20, 'the game to join the room');
host.send({ t: 'start' }); await until("__apx.state === 'drive' && !__apx.warm", 90, 'the lights');
const t1 = await ev('__apx.mp.startLocal');
await ev("__apx.press('Escape'); 1"); await sleep(400);
check('a guest pauses: no restart in the pause menu', await ev('__apx.state') === 'pause' && await shownBtn('#pauseRestart') === '', [await ev('__apx.state'), await shownBtn('#pauseRestart')]);
host.send({ t: 'restart' });
await until("__apx.state === 'grid'", 30, 'the grid again');
check('the host restarts: the guest is taken from the pause menu back to the grid, for a new start', await ev('__apx.mp.startLocal') > t1 + 3000 && await ev('__apx.mp.racing') === true && await ev('__apx.mp.finish.size') === 0, [t1, await ev('__apx.mp.startLocal')]);
await until("__apx.state === 'drive' && !__apx.warm", 30, 'the lights of the restarted race');
await ev("__apx.finish(); 1"); await sleep(800); host.send({ t: 'finish', time: 300 });
await until("__apx.state === 'results' || __apx.state === 'podium'", 30, 'the end of the race'); await ev("__apx.press('Enter'); 1"); await until("__apx.state === 'results'", 10, 'the result');
check('on the result a guest has no Race again', await shownBtn('[data-result=again]') === '' && await shownBtn('[data-result=room]') !== '', [await shownBtn('[data-result=again]'), await shownBtn('[data-result=room]')]);
host.ws.close(); await sleep(600); await ev("__apx.show('menu'); 1"); await sleep(300);

// as the host
await ev("if (__apx.mp) document.getElementById('mpLeave').click(); 1"); await sleep(400);
await ev("document.querySelector('#menuList [data-go=multi]').click(); 1"); await sleep(400);
await ev("document.getElementById('mpCreate').click(); 1"); await until('__apx.mp && __apx.mp.room && __apx.mp.host === __apx.mp.id', 20, 'a room of its own');
const guest = await player('Gus', await ev('__apx.mp.room')).ready;
await until('__apx.mp.players.length === 2', 20, 'the scripted guest'); await sleep(1200);
await ev("document.getElementById('mpStart').click(); 1"); await until("__apx.state === 'drive' && !__apx.warm", 90, 'the lights');
guest.clear(); const t2 = await ev('__apx.mp.startLocal');
await ev("__apx.press('Escape'); 1"); await sleep(400);
check('the host pauses: Restart race, for everyone in the room', /^Restart race From the grid, for everyone in the room$/i.test(await shownBtn('#pauseRestart')), await shownBtn('#pauseRestart'));
await ev("document.getElementById('pauseRestart').click(); 1");
await until("__apx.state === 'grid'", 30, 'the grid again');
check('pressed: the guest is sent a new start and the host is back on the grid', guest.seen('start').length === 1 && await ev('__apx.mp.startLocal') > t2 + 3000, [guest.got.map(m => m.t), t2, await ev('__apx.mp.startLocal')]);
await until("__apx.state === 'drive' && !__apx.warm", 30, 'the lights of the restarted race');
await ev("__apx.finish(); 1"); await sleep(800); guest.send({ t: 'finish', time: 300 });
await until("__apx.state === 'results' || __apx.state === 'podium'", 30, 'the end of the race'); await ev("__apx.press('Enter'); 1"); await until("__apx.state === 'results'", 10, 'the result');
check('on the result the host has Race again', /^Race again$/i.test(await shownBtn('[data-result=again]')), await shownBtn('[data-result=again]'));
guest.clear(); await ev("document.querySelector('[data-result=again]').click(); 1");
await until("__apx.state === 'grid'", 30, 'the grid a third time');
check('pressed: a new start for everyone', guest.seen('start').length === 1, guest.got.map(m => m.t));
check('no page errors', errs.length === 0, errs.slice(0, 4));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); guest.ws.close(); cdp.close(); chrome.kill(); process.exit(bad ? 1 : 0);
