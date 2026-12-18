// A dropped connection to the room. First the rules, with scripted players: a player whose connection closes keeps the
// seat for 20 s and may come back to it with its number and key; saying "leave" frees it at once; a wrong key is refused.
// Then one real copy of the game (hidden Chrome) in a race: its connection is cut, it stays in the race, shows a note,
// comes back by itself, tells the room again that it finished, and gives up cleanly when the room no longer has its seat.
//   node tools/mp/blip-check.mjs        needs the dev server on port 5391 (or BASE=https://f1.honkpop.com/); about 1.5 minutes
//   RULES=1 node tools/mp/blip-check.mjs   the rules only, no hidden game
// A race begins with a warm-up (warm-check.mjs): a scripted player says it is ready as soon as it is told of the start.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws') + 'mp', FAR = /^https:/.test(BASE) ? 4 : 1;
const wait = ms => new Promise(r => setTimeout(r, ms)), sleep = ms => wait(ms * (ms < 1000 ? FAR : 1));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
function player(name, room, extra = '') {
  const ws = new WebSocket(`${WS}?name=${name}&team=mclaren${room ? '&room=' + room : ''}${extra}`), p = { ws, got: [], id: 0, room: '', name, key: '', closed: false };
  ws.onclose = () => { p.closed = true; };
  p.ready = new Promise(res => { ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t !== 'pose' && m.t !== 'pong') p.got.push(m); if (m.t === 'start' && m.warm) ws.send(JSON.stringify({ t: 'ready' })); if (m.t === 'hello') { p.id = m.id; p.room = m.room; p.key = m.key; p.hello = m; res(p); } if (m.t === 'bye') res(p); }; });
  p.send = m => ws.send(JSON.stringify(m)); p.seen = t => p.got.filter(m => m.t === t); p.clear = () => { p.got.length = 0; };
  return p;
}
const names = m => m ? m.players.map(p => p.name).join(',') : '';

// ── the rules ──
{
  const a = await player('Ann').ready, b = await player('Bob', a.room).ready; await sleep(300);
  check('a seat comes with a key', typeof b.key === 'string' && b.key.length >= 16 && b.key !== a.key, [a.key && a.key.length, b.key && b.key.length]);
  a.clear(); b.ws.close(); await sleep(600);
  check('Bob\'s connection closes: the room keeps his seat (nobody is told he left)', !a.seen('room').some(m => m.players.length === 1), a.seen('room').map(names));
  const wrong = await player('Bob', a.room, `&back=${b.id}&key=nope`).ready;
  check('coming back with the wrong key is refused', wrong.seen('bye').length === 1 && !wrong.id, wrong.got);
  const b2 = await player('Bob', a.room, `&back=${b.id}&key=${b.key}`).ready; await sleep(300);
  check('with the right key he is back in the same seat', b2.id === b.id && b2.hello.back === true && b2.hello.players.length === 2, b2.hello);
  a.send({ t: 'start' }); await sleep(300);
  const st = b2.seen('start')[0], lit = b2.seen('go')[0]; // both are ready at once, so the warm-up ends: "go" brings the time for the lights
  check('and is part of the race the host then starts', !!st && st.grid.includes(b.id) && !!lit, b2.got.map(m => m.t));
  b2.ws.close(); await sleep(400); a.clear();
  const b3 = await player('Bob', a.room, `&back=${b.id}&key=${b.key}`).ready; await sleep(300);
  check('dropped mid-race and back: he is told which race is on (the same start)', b3.id === b.id && b3.hello.state === 'race' && !!b3.hello.start && !!lit && b3.hello.start.warm === false && b3.hello.start.at === lit.at, b3.hello);
  b3.send({ t: 'finish', time: 91.5 }); await sleep(300);
  check('and his finish counts', a.seen('finish').some(m => m.id === b.id && m.time === 91.5), a.got.map(m => m.t));
  b3.ws.close(); await sleep(300); a.send({ t: 'restart' }); await sleep(300);
  const b4 = await player('Bob', a.room, `&back=${b.id}&key=${b.key}`).ready; await sleep(300);
  check('the host restarts while he is away (the warm-up does not wait for him): on coming back he is given the new start', !!b4.hello.start && !!lit && b4.hello.start.at > lit.at, [lit, b4.hello.start]);
  a.clear(); b4.send({ t: 'leave' }); await sleep(500);
  check('"leave" frees the seat at once: the host sees one player', a.seen('room').some(m => m.players.length === 1), a.seen('room').map(names));
  const late = await player('Bob', a.room, `&back=${b.id}&key=${b.key}`).ready;
  check('and that seat cannot be come back to', late.seen('bye').length === 1, late.got);
  a.send({ t: 'lobby' }); await sleep(300);
  const c = await player('Cy', a.room).ready; await sleep(300); a.clear(); c.ws.close();
  console.log('     (waiting 21 s for a kept seat to run out)'); await wait(21500);
  check('a seat nobody comes back to is given up after 20 s', a.seen('room').some(m => m.players.length === 1), a.seen('room').map(names));
  a.ws.close(); await sleep(300);
}
if (process.env.RULES) { console.log(bad ? `FAILED: ${bad}` : 'all passed (the rules only)'); process.exit(bad ? 1 : 0); }

// ── the real game ──
const prof = `${tmpdir()}/browser-gp-blip`; fs.rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=9659', `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await wait(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch('http://127.0.0.1:9659/json/new?about:blank', { method: 'PUT' })).json(); } catch { await wait(500); } }
const cdp = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => cdp.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
cdp.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); cdp.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(expr.slice(0, 70) + ' -> ' + (r.result.exceptionDetails.exception?.description || '')); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await wait(200); } check('waited for ' + what, false, await ev('__apx.state')); return false; };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza&pr=0.6&relay' });
await until("window.__apx && window.__apx.state === 'title'", 180, 'the game to load');
await ev("document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=multi]').click(); 1"); await sleep(300);
const host = await player('Hana').ready;
await ev(`document.getElementById('mpCode').value = '${host.room}'; document.getElementById('mpJoin').click(); 1`);
await until('__apx.mp && __apx.mp.players && __apx.mp.players.length === 2', 20, 'the game to join the room');
const me = await ev('__apx.mp.id'), away = () => ev("getComputedStyle(document.getElementById('mpAway')).display !== 'none'");
host.send({ t: 'start' }); await until("__apx.state === 'drive' && !__apx.warm", 90, 'the lights');
// the note may be up for a fraction of a second only (on this computer the game is back at once): a watcher notes that it was shown
await ev("window.__sawAway = false; new MutationObserver(() => { if (!document.getElementById('mpAway').classList.contains('hidden')) window.__sawAway = true; }).observe(document.getElementById('mpAway'), { attributes: true }); 1");
host.clear(); await ev('window.__old = __apx.mp.ws; __apx.mp.ws.close(); 1'); await wait(400);
check('the connection is cut mid-race: the game stays in the race and says it is reconnecting', await ev('__apx.state') === 'drive' && await ev('!!__apx.mp && __apx.mp.racing') && await ev('window.__sawAway'), [await ev('__apx.state'), await ev('window.__sawAway')]);
await until('__apx.mp && __apx.mp.ws !== window.__old && __apx.mp.ws.readyState === 1 && !__apx.mp.back', 10, 'the game to come back');
check('it comes back by itself, in the same seat, and the note goes', await ev('__apx.mp.id') === me && !(await away()) && await ev('__apx.state') === 'drive', [await ev('__apx.mp.id'), me, await away()]);
check('the host never saw it leave', !host.seen('room').some(m => m.players.length === 1), host.seen('room').map(names));
await ev('window.__old = __apx.mp.ws; __apx.mp.ws.close(); __apx.finish(); 1'); // the flag is taken while the connection is down
await until('__apx.mp && __apx.mp.ws !== window.__old && __apx.mp.ws.readyState === 1 && !__apx.mp.back', 10, 'the game to come back again'); await sleep(500);
check('it took the flag while cut off: back on, the room is told, and the host sees the finish', host.seen('finish').some(m => m.id === me), host.got.map(m => m.t));
host.send({ t: 'restart' }); await until("__apx.state === 'grid'", 30, 'the restart to reach the game');
check('the connection it came back on is a working one: the host\'s restart reaches it', await ev('__apx.state') === 'grid', await ev('__apx.state'));
await until("__apx.state === 'drive' && !__apx.warm", 30, 'the lights');
await ev("__apx.mp.key = 'not-the-key'; __apx.mp.ws.close(); 1"); // the room will refuse this seat
await until("__apx.state === 'multi'", 15, 'the game to give up');
check('when the room no longer has its seat, the game goes back to the Multiplayer screen and says why', await ev('!__apx.mp') && /seat/i.test(await ev("document.getElementById('mpMsg').textContent") || '') && !(await away()), await ev("document.getElementById('mpMsg').textContent"));
check('no page errors', errs.length === 0, errs.slice(0, 4));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); host.ws.close(); cdp.close(); chrome.kill(); process.exit(bad ? 1 : 0);
