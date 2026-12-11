// The warm-up and the host's rules, in the real game: hidden copies of the game in one room, with a scripted player.
//   node tools/mp/warm-ui-check.mjs [folder for pictures]      BASE=http://localhost:5391/
// 1. Race start "When everyone is in": the game drives round while a scripted player is still loading, the small panel
//    says who is in, and the race starts when the last one is in. Then again with a player who never loads: after 30 s.
// 2. Two real copies, Race start "When the host says", with the host's rules (Pro for all, no Back on the road, no
//    contact): the tiles as a guest sees them, the warm-up on both, Start now, and each rule in the race.
// Takes about 2 minutes. Local servers only: it makes rooms.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws') + 'mp', OUT = process.argv[2];
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only'); process.exit(1); }
if (OUT) mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
process.on('exit', () => { for (const k of kids) k.kill(); });
let bad = 0;
const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' -> ' + JSON.stringify(got))); if (!ok) bad++; };

async function open(port, tag, extra = '') {
  const prof = `${tmpdir()}/apex-warm-${tag}`; rmSync(prof, { recursive: true, force: true });
  kids.push(spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' }));
  await sleep(2500);
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map(), errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(tag + ': ' + expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
    return r.result?.result?.value;
  };
  const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error(tag + ': timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
  const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
  await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nodaily&circuit=monza&pr=0.5' + extra });
  await until(`window.__apx && (window.__apx.state === 'title' || window.__apx.state === 'multi')`, 180, 'the game to load');
  return { ev, until, errors, tag, shot };
}
// a scripted player: joins the room, and says it has loaded only when told to
function player(name, room) {
  const ws = new WebSocket(`${WS}?name=${name}&team=mclaren&room=${room}`), p = { ws, got: [], id: 0 };
  ws.onmessage = e => { const m = JSON.parse(e.data); p.got.push(m); if (m.t === 'hello') p.id = m.id; if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong', c: m.c, s: Date.now() })); };
  p.send = o => ws.send(JSON.stringify(o)); p.seen = t => p.got.filter(m => m.t === t);
  return new Promise(r => { ws.onopen = () => r(p); });
}
const txt = (P, id) => P.ev(`document.getElementById('${id}').textContent`);
const shown = (P, id) => P.ev(`!document.getElementById('${id}').classList.contains('hidden') && getComputedStyle(document.getElementById('${id}')).display !== 'none'`);
const click = (P, id) => P.ev(`document.getElementById('${id}').click(); 1`);
const rows = P => P.ev(`[...document.querySelectorAll('#mpWarmList li')].map(li => li.textContent + (li.classList.contains('in') ? ' in' : ' loading'))`);

// ── 1. one real copy as host, one scripted player; Race start = When everyone is in ──
const A = await open(9641, 'a');
await click(A, 'mpCreate'); await A.until(`__apx.mp && __apx.mp.room`, 20, 'a room'); const code = await A.ev(`__apx.mp.room`);
check('a new room: the rules are the driver\'s choice, and the race starts by itself when everyone is in',
  await txt(A, 'mpRulesV') === 'Driver\'s choice' && await A.ev(`__apx.mp.wait === 'auto' && __apx.mp.contact === true && __apx.mp.reset === true && !__apx.mp.drive`), await txt(A, 'mpRulesV'));
// the room's "still there?" (server/open.mjs), as if it had just arrived
await A.ev(`window.__sent = []; const s = __apx.mp.ws.send.bind(__apx.mp.ws); __apx.mp.ws.send = x => { __sent.push(x); s(x); }; __apx.press('KeyC'); __apx.mp.ws.onmessage({ data: JSON.stringify({ t: 'idle', secs: 60 }) }); 1`);
check('asked "still there?" just after a key press: the game answers for the player', await A.ev(`__sent.filter(x => /"here"/.test(x)).length`) === 1, await A.ev(`__sent`));
const bob = await player('Bob', code); await A.until(`__apx.mp.players.length === 2`, 20, 'the scripted player'); await sleep(1500);
await click(A, 'mpStart');
await A.until(`__apx.warm && __apx.state === 'drive'`, 90, 'the warm-up');
await sleep(600); await A.shot('1-warm-waiting');
check('the host has loaded and Bob has not: the game is on the driving screen, in the warm-up, with no race yet', await A.ev(`__apx.state === 'drive' && __apx.warm && !__apx.race`), await A.ev(`[__apx.state, __apx.warm]`));
check('the small panel is up and counts down to the start', await shown(A, 'mpWarm') && /^Warm-up · race starts in 0:[0-2]\d$/.test(await txt(A, 'mpWarmT')), await txt(A, 'mpWarmT'));
const list1 = await rows(A);
check('it lists who is in and who is still loading', list1.length === 2 && list1.some(r => / in$/.test(r) && !/^Bob/.test(r)) && list1.includes('Bob loading'), list1);
check('the host has a Start now button', await shown(A, 'mpWarmGo'));
check('the position tower and the lights are not shown', !(await shown(A, 'tower')) && !(await shown(A, 'lights')));
await A.ev(`__apx.key('ArrowUp', true); 1`); await sleep(3000);
const v1 = await A.ev(`Math.hypot(__apx.car.vx, __apx.car.vy) * 3.6`);
check('the car drives in the warm-up', v1 > 40, v1);
check('no lap is being timed', await txt(A, 'lapT') === '0:00.000', await txt(A, 'lapT'));
check('the scripted player is told where the car is (others see it driving)', bob.seen('pose').length > 10, bob.seen('pose').length);
await A.ev(`__apx.key('ArrowUp', false); __apx.S.tc.place(__apx.car.s, 3); 1`); await sleep(300); await A.ev(`__apx.press('KeyR'); 1`); await sleep(300);
check('R does not put the car back in a room (Gourav, 12 Dec), and says so', Math.abs(await A.ev(`__apx.car.d`)) > 2 && /does not work in multiplayer rooms/.test(await txt(A, 'backTag')), [await A.ev(`__apx.car.d`), await txt(A, 'backTag')]);
const t0 = Date.now(); bob.send({ t: 'ready' });
await A.until(`!__apx.warm && __apx.state === 'lineup'`, 10, 'the starting grid cards');
check('when Bob is in, the starting grid cards show, the car on the grid behind them', Date.now() - t0 < 3000 && await A.ev(`Math.hypot(__apx.car.vx, __apx.car.vy) < 1`), Date.now() - t0);
await sleep(700); await A.shot('2-room-cards');
check('the cards name the room\'s drivers: Bob among them', /Bob|BOB/.test(await A.ev(`document.getElementById('luSlots').textContent + document.getElementById('s-lineup').textContent`)) || await A.ev(`__apx.state !== 'lineup'`), await A.ev(`document.getElementById('luSlots').textContent`));
await A.until(`__apx.state === 'grid'`, 10, 'the grid');
const tg = Date.now() - t0;
check('the grid takes over about 6 s before the lights', tg > 4000 && tg < 7500, tg);
check('the panel is gone and the tower is back', !(await shown(A, 'mpWarm')) && await shown(A, 'tower'));
await A.until(`__apx.state === 'drive' && !__apx.warm`, 15, 'the lights');
check('the lights go out about 12 s after everyone is in', Date.now() - t0 > 10500 && Date.now() - t0 < 14500, Date.now() - t0);
check('the race is on', await A.ev(`!!__apx.race && !__apx.warm`));

// the same race again, and this time Bob never loads: the race starts by itself after 30 s
bob.got.length = 0; await A.ev(`__apx.mp.ws.send(JSON.stringify({ t: 'restart' })); 1`); const t1 = Date.now();
await A.until(`__apx.warm && __apx.state === 'drive'`, 30, 'the warm-up of the restarted race');
await sleep(12000);
check('12 s on, still waiting for Bob', await A.ev(`__apx.warm`) && /0:1\d$/.test(await txt(A, 'mpWarmT')), await txt(A, 'mpWarmT'));
await A.until(`!__apx.warm`, 25, 'the 30 s to run out');
check('after 30 s the race starts without him', Date.now() - t1 > 28000 && Date.now() - t1 < 33000, Date.now() - t1);
await A.until(`__apx.state === 'drive' && !__apx.warm`, 20, 'the lights');

// ── 2. two real copies; the host decides, and sets the rules ──
bob.send({ t: 'leave' }); bob.ws.close();
await A.ev(`__apx.toRoom(); 1`); await A.until(`__apx.state === 'multi' && __apx.mp.lobby`, 10, 'the room');
const B = await open(9642, 'b', '&room=' + code);
await A.until(`__apx.mp.players.length === 2`, 30, 'the second copy'); await sleep(2500);
// the Rules tile, stepped back once from the driver's choice: No assists, no reset. The two settings with no tile (the host
// decides the start, no contact) are sent as the host's browser would send them.
await A.ev(`document.querySelector('#mpRules [data-d="-1"]').click(); 1`); await sleep(400);
await A.ev(`__apx.mp.ws.send(JSON.stringify({ t: 'setup', wait: 'host', contact: false })); 1`); await sleep(1200);
check('the host sets the rules', await txt(A, 'mpRulesV') === 'No assists, no reset', await txt(A, 'mpRulesV'));
check('the guest reads the same rules', await txt(B, 'mpRulesV') === 'No assists, no reset', await txt(B, 'mpRulesV'));
check('and cannot change them', await B.ev(`['mpRules', 'mpLaps', 'mpOpen'].every(i => document.getElementById(i).disabled)`));
await A.shot('2-room-host'); await B.shot('2-room-guest');
check('the guest\'s own assists are still all on', await B.ev(`__apx.astNow`) === '{"steer":1,"brake":3,"abs":1,"tc":1,"back":1,"grass":1}', await B.ev(`__apx.astNow`));
await click(A, 'mpStart');
await Promise.all([A.until(`__apx.warm && __apx.state === 'drive'`, 90, 'the warm-up'), B.until(`__apx.warm && __apx.state === 'drive'`, 90, 'the warm-up')]);
await sleep(5000);
check('both have loaded and 5 s have gone: still the warm-up, because the host decides', await A.ev(`__apx.warm`) && await B.ev(`__apx.warm`));
check('the host reads "start when you are ready" and has the button', /start when you are ready$/.test(await txt(A, 'mpWarmT')) && await shown(A, 'mpWarmGo'), await txt(A, 'mpWarmT'));
check('the guest reads that the host starts the race, and has no button', /starts the race$/.test(await txt(B, 'mpWarmT')) && !(await shown(B, 'mpWarmGo')), await txt(B, 'mpWarmT'));
check('both are listed as in', (await rows(A)).every(r => / in$/.test(r)) && (await rows(B)).length === 2, await rows(A));
await A.shot('3-warm-host'); await B.shot('3-warm-guest');
await A.ev(`document.getElementById('mpWarmGo').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); 1`);
await Promise.all([A.until(`__apx.state === 'drive' && !__apx.warm`, 22, 'the lights'), B.until(`__apx.state === 'drive' && !__apx.warm`, 22, 'the lights')]);
check('Start now: both are in the race', await A.ev(`!!__apx.race`) && await B.ev(`!!__apx.race`));
check('everyone drives with the assists the host set', await A.ev(`__apx.astNow`) === '{"steer":0,"brake":0,"abs":1,"tc":1,"back":0,"grass":0}' && await B.ev(`__apx.astNow`) === '{"steer":0,"brake":0,"abs":1,"tc":1,"back":0,"grass":0}', [await A.ev(`__apx.astNow`), await B.ev(`__apx.astNow`)]);
await B.ev(`__apx.S.tc.place(__apx.car.s + 60, 3); 1`); await sleep(400); await B.ev(`__apx.press('KeyR'); 1`); await sleep(300);
check('Back on the road is refused, and the game says why', Math.abs(await B.ev(`__apx.car.d`) - 3) < 0.8 && await shown(B, 'backTag') && /does not work in multiplayer rooms/.test(await txt(B, 'backTag')), [await B.ev(`__apx.car.d`), await txt(B, 'backTag')]);
await B.shot('4-race-guest-reset-off');
// contact off: the host's car starts 14 m behind the guest's parked car and drives straight on through it
const [sB, dB] = await B.ev(`[__apx.car.s, __apx.car.d]`);
await A.ev(`__apx.S.tc.place(${sB - 14}, ${dB}); 1`); await sleep(600); await A.ev(`__apx.key('ArrowUp', true); 1`); await sleep(3500); await A.ev(`__apx.key('ArrowUp', false); 1`);
const sA = await A.ev(`__apx.car.s`), bumps = [await A.ev(`__apx.car.bumped || 0`), await B.ev(`__apx.car.bumped || 0`)];
check('contact off: a car drives through another and neither is bumped', sA > sB + 4 && bumps[0] === 0 && bumps[1] === 0, [sB, sA, bumps]);
check('no errors on either page', !A.errors.length && !B.errors.length, [...A.errors, ...B.errors]);
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
