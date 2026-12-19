// Two real copies of the game in one room, each in its own hidden Chrome, to check contact between players.
//   node tools/mp/two-players.mjs [outFile.json]      BASE=http://localhost:5391/ (or the tunnel address) SECS=40
// Three checks: (1) one car drives into the back of a parked one, (2) two cars side by side and one turns into the other,
// (3) both drive themselves for SECS seconds while each browser's picture of the other car is compared with where that
// car really was at the same moment (both browsers are on this Mac, so they share one clock for the comparison).
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const BASE = process.env.BASE || 'http://localhost:5391/', SECS = +(process.env.SECS || 40), OUT = process.argv[2];
const sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
process.on('exit', () => { for (const k of kids) k.kill(); });
async function open(port, tag, extra = '') { // extra: more of the address, e.g. '&room=ABCD' as an invite link has
  const prof = `${tmpdir()}/apex-mp-${tag}`; rmSync(prof, { recursive: true, force: true });
  kids.push(spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=640,360', 'about:blank'], { stdio: 'ignore' }));
  await sleep(2500);
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map(), errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(tag + ': ' + expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
  const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error(tag + ': timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
  await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  // messages this browser sends to the room server (each is billed): counted, for roomMessagesPerSecond below
  await cmd('Page.enable'); await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{ const s = WebSocket.prototype.send; window.__roomSent = 0; WebSocket.prototype.send = function (d) { if (/\\/mp\\b/.test(this.url)) window.__roomSent++; return s.call(this, d); }; }` });
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'navigator.getGamepads = () => [];' }); // the Mac's real controllers are not the players'
  await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza&pr=0.5' + (process.env.RELAY ? '&relay' : '') + (process.env.Q || '') + extra }); // Q: more of the address for both, e.g. Q='&phys=libre' // RELAY=1: no direct links, everything through the room
  await until(`window.__apx && (window.__apx.state === 'title' || window.__apx.state === 'multi')`, 180, 'the game to load');
  return { ev, until, errors, tag };
}
// A makes a room; B arrives by A's invite link, as a friend would
const A = await open(9631, 'a');
await A.ev(`document.getElementById('${process.env.OPEN === '1' ? 'mpPublic' : 'mpCreate'}').click(); 1`); await A.until(`__apx.mp && __apx.mp.room`, 20, 'a room');
const code = await A.ev(`__apx.mp.room`);
await A.ev(`document.getElementById('mpInvite').click(); 1`); await sleep(400);
const invite = await A.ev(`(async () => { try { return await navigator.clipboard.readText(); } catch { return document.getElementById('mpInviteMsg').textContent; } })()`);
const B = await open(9632, 'b', '&room=' + code);
await A.until(`__apx.mp.players.length === 2`, 20, 'the second player'); await sleep(2500); // the clock messages
// WATCH=1 (with OPEN=1): a scripted spectator joins (tools/mp/spectate-check.mjs); while it watches, the two real players
// send their reports through the room as well as over their direct link, and it must hear both
const watcher = process.env.WATCH === '1' ? new WebSocket(BASE.replace(/^http/, 'ws') + 'mp?watch=1&room=' + code) : null, saw = new Map();
if (watcher) { watcher.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'pose') saw.set(m.id, (saw.get(m.id) || 0) + 1); }; await new Promise(r => { watcher.onopen = r; watcher.onerror = r; }); await sleep(500); }
// BOTS=3, 5 or 10: the host adds AI cars (its browser drives them; the other browser is told where they are)
// LEVEL=easy, hard or pro (with BOTS): the host also sets how hard they drive, from the room's Normal
// OPEN=1: a public room instead: players only, no AI cars (server/open.mjs)
const BOTS = process.env.OPEN === '1' ? 0 : +(process.env.BOTS || 0); if (process.env.OPEN !== '1') for (let k = 0; k < [0, 3, 5, 10].indexOf(BOTS); k++) { await A.ev(`document.getElementById('mpBots').click(); 1`); await sleep(500); }
if (BOTS && process.env.LEVEL && process.env.OPEN !== '1') for (let k = 0; k < ['normal', 'hard', 'pro', 'easy'].indexOf(process.env.LEVEL); k++) { await A.ev(`document.getElementById('mpLevel').click(); 1`); await sleep(500); }
// CONTACT=lap1|off and LINE=off: the host sets the room's new rules before the start (12 Dec)
if (process.env.CONTACT) for (let k = 0; k < 4 && await A.ev(`__apx.mp.contact`) !== process.env.CONTACT; k++) { await A.ev(`document.getElementById('mpContact').click(); 1`); await sleep(400); }
if (process.env.LINE === 'off') { await A.ev(`__apx.settings && 1; document.getElementById('mpLine').click(); 1`); await sleep(400); }
await A.ev(`document.getElementById('mpStart').click(); 1`);
await Promise.all([A.until(`__apx.state === 'drive' && !__apx.warm`, 60, 'the lights'), B.until(`__apx.state === 'drive' && !__apx.warm`, 60, 'the lights')]);
// every drawn frame: this Mac's clock, own car (x, z, heading, forward speed, bumps so far, distance round the lap, across the road), the other car as drawn
const LOG = `(() => { const L = window.__log = []; const f = () => { const c = __apx.car, r = [...__apx.mp.remotes.values()][0], o = r ? r.car : c; L.push([performance.timeOrigin + performance.now(), c.x, c.z, c.h, c.vx, c.bumped || 0, c.s, c.d, o.x, o.z]); requestAnimationFrame(f); }; f(); return 1; })()`;
await A.ev(LOG); await B.ev(LOG);
const sent0 = await Promise.all([A.ev('window.__roomSent'), B.ev('window.__roomSent')]), sentT0 = Date.now();
const take = async P => { const l = await P.ev(`(() => { const l = window.__log.slice(); window.__log.length = 0; return l; })()`); return l; };
const both = f => Promise.all([f(A), f(B)]);
const clocks = await both(P => P.ev(`({ offset: +__apx.mp.offset.toFixed(1), thereAndBack: +__apx.mp.rtt.toFixed(1) })`));
const links = async () => both(P => P.ev(`[...__apx.mp.links.values()].map(L => ({ open: L.open, state: L.pc.connectionState, ping: +L.ping.toFixed(1) }))`));
const res = { base: BASE, inviteButtonGave: String(invite).replace(code, 'XXXX'), joinedByLink: await B.ev(`!!(__apx.mp && __apx.mp.room === '${code}') && __apx.state !== 'title' && !location.search.includes('room')`), clocks, directLinksAtStart: await links() }, logs = {};
const keysOff = P => P.ev(`for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) __apx.key(k, false); __apx.auto(false); 1`);
// where the other car really was at time t, from its own log
const at = (log, t) => { let i = 1; while (i < log.length - 1 && log[i][0] < t) i++; const a = log[i - 1], b = log[i], u = Math.min(1.5, Math.max(-0.5, (t - a[0]) / (b[0] - a[0] || 1))); return a.map((v, k) => v + (b[k] - v) * u); };

// 0. AI cars: for 10 s from the start, where the host's browser has each AI car against where the other browser draws it
if (BOTS) {
  await A.ev(`(() => { const L = window.__bl = []; const f = () => { if (!window.__bl) return; L.push([performance.timeOrigin + performance.now(), ...__apx.S.rivals.list.flatMap(r => [r.car.x, r.car.z, r.car.vx])]); requestAnimationFrame(f); }; f(); return 1; })()`);
  await B.ev(`(() => { const L = window.__bl = []; const f = () => { if (!window.__bl) return; L.push([performance.timeOrigin + performance.now(), ...[...__apx.mp.remotes.values()].filter(r => r.bot).sort((a, b) => a.id - b.id).flatMap(r => [r.car.x, r.car.z, r.car.vx])]); requestAnimationFrame(f); }; f(); return 1; })()`);
  await sleep(10000);
  const [a, b] = await both(P => P.ev(`(() => { const l = window.__bl; window.__bl = null; return l; })()`)), err = []; let top = 0;
  for (const r of b) { if (r[0] < a[0][0] || r[0] > a[a.length - 1][0]) continue; const o = at(a, r[0]); for (let k = 0; k < BOTS; k++) { err.push(Math.hypot(r[1 + 3 * k] - o[1 + 3 * k], r[2 + 3 * k] - o[2 + 3 * k])); top = Math.max(top, o[3 + 3 * k]); } }
  err.sort((x, y) => x - y); const q = p => +err[Math.min(err.length - 1, Math.floor(err.length * p))].toFixed(2);
  res.aiCars = { level: await A.ev(`__apx.mp.level`), levelOnOther: await B.ev(`__apx.mp.level`), onThePractisedPlan: await A.ev(`!!__apx.S.rivals && !!__apx.S.rivals.pro && __apx.S.rivals.list.every(r => r.pro)`), paceShare: await A.ev(`__apx.S.rivals ? __apx.S.rivals.level : 0`), namesOnHost: await A.ev(`__apx.S.rivals ? __apx.S.rivals.list.map(r => r.name) : []`), namesOnOther: await B.ev(`[...__apx.mp.remotes.values()].filter(r => r.bot).sort((a, b) => a.id - b.id).map(r => r.name)`), tagsOnOther: await B.ev(`document.getElementById('tags').textContent`), asked: BOTS, onHost: await A.ev(`__apx.S.rivals ? __apx.S.rivals.list.length : 0`), onOther: await B.ev(`[...__apx.mp.remotes.values()].filter(r => r.bot).length`), towerOther: await B.ev(`document.getElementById('posT').textContent`), topSpeed: +top.toFixed(0), drawnErrorMetres: { middle: q(0.5), p95: q(0.95), worst: q(0.999) }, aiBumpsOnHost: await A.ev(`__apx.S.rivals.list.reduce((n, r) => n + (r.car.bumped || 0), 0)`) };
}
// 1. A is parked on the straight, B drives into its back
await A.ev(`__apx.S.tc.place(420, 0, 0, 0); 1`); await B.ev(`__apx.S.tc.place(330, 0, 0, 0); 1`); await sleep(1200); await both(take);
await B.ev(`__apx.key('ArrowUp', true); 1`); await sleep(5500); await both(keysOff);
{ const [a, b] = await both(take); logs.rear = { a, b }; const hitB = b.findIndex(r => r[5] > b[0][5]), hitA = a.findIndex(r => r[5] > a[0][5]);
  res.rear = { carBehindBumped: hitB >= 0, parkedCarBumped: hitA >= 0 };
  if (hitB > 0) Object.assign(res.rear, { speedBefore: +b[hitB - 1][4].toFixed(1), speedBehindAfter02s: +at(b, b[hitB][0] + 200)[4].toFixed(1), gapNoseToTailAtContact: +(Math.hypot(b[hitB][1] - at(a, b[hitB][0])[1], b[hitB][2] - at(a, b[hitB][0])[2])).toFixed(2) });
  if (hitA > 0) Object.assign(res.rear, { parkedCarSpeedAfter02s: +at(a, a[hitA][0] + 200)[4].toFixed(1), parkedCarFeltItAfterMs: hitB > 0 ? Math.round(a[hitA][0] - b[hitB][0]) : null });
  let closest = 1e9; for (const r of b) { const o = at(a, r[0]); closest = Math.min(closest, Math.hypot(r[1] - o[1], r[2] - o[2])); } res.rear.closestCentres = +closest.toFixed(2);
}
// 2. side by side from a standing start, 3.2 m between centres, A pointed a little towards B: they must touch and must not pass through each other
for (const sign of [-1, 1]) {
  await A.ev(`__apx.S.tc.place(120, 1.6, ${sign * 0.04}, 0); 1`); await B.ev(`__apx.S.tc.place(120, -1.6, 0, 0); 1`); await sleep(1200); await both(take);
  await both(P => P.ev(`__apx.key('ArrowUp', true); 1`)); await sleep(4500); await both(keysOff);
  const [a, b] = await both(take); logs['side' + sign] = { a, b };
  let closest = 1e9, speed = 0; for (const r of a) { const o = at(b, r[0]); if (Math.abs(r[6] - o[6]) < 4 && Math.abs(r[7] - o[7]) < closest) { closest = Math.abs(r[7] - o[7]); speed = r[4]; } }
  const bumpsA = a[a.length - 1][5] - a[0][5], bumpsB = b[b.length - 1][5] - b[0][5];
  if (bumpsA || bumpsB || sign === 1) { res.side = { bumpStepsA: bumpsA, bumpStepsB: bumpsB, closestCentresAcrossRoadWhileAlongside: +closest.toFixed(2), atSpeed: +speed.toFixed(0), endAcrossA: +a[a.length - 1][7].toFixed(2), endAcrossB: +b[b.length - 1][7].toFixed(2), endHeadingsDiffer: +Math.abs(a[a.length - 1][3] - b[b.length - 1][3]).toFixed(2) }; break; }
}
// 3. both drive themselves; how far is each browser's picture of the other car from where that car really was?
await A.ev(`__apx.S.tc.place(140, 0, 0, 0); __apx.auto(true); 1`); await B.ev(`__apx.S.tc.place(60, 0, 0, 0); __apx.auto(true); 1`); await sleep(1500); await both(take);
await sleep(SECS * 1000);
{ const [a, b] = await both(take), err = [], along = [];
  for (const [mine, theirs] of [[a, b], [b, a]]) for (const r of mine) { if (r[0] < theirs[0][0] || r[0] > theirs[theirs.length - 1][0]) continue; const o = at(theirs, r[0]), dx = r[8] - o[1], dz = r[9] - o[2]; err.push(Math.hypot(dx, dz)); along.push(dx * Math.sin(o[3]) + dz * Math.cos(o[3])); }
  err.sort((x, y) => x - y); const q = p => +err[Math.min(err.length - 1, Math.floor(err.length * p))].toFixed(2);
  res.picture = { seconds: SECS, samples: err.length, framesPerSecondA: +(a.length / SECS).toFixed(0), framesPerSecondB: +(b.length / SECS).toFixed(0), topSpeed: +Math.max(...a.map(r => r[4])).toFixed(0), errorMetres: { middle: q(0.5), p95: q(0.95), worst: q(0.999) }, aheadOrBehindMetres: +(along.reduce((x, y) => x + y, 0) / along.length).toFixed(2), bumpsWhileDriving: [a[a.length - 1][5] - a[0][5], b[b.length - 1][5] - b[0][5]] };
  logs.picture = { a, b }; if (OUT) writeFileSync(OUT, JSON.stringify({ res, logs }));
}
if (watcher) { res.spectatorHeard = Object.fromEntries(saw); res.spectatorHeardBoth = saw.size === 2 && [...saw.values()].every(n => n > 100); watcher.close(); }
res.rules = { contact: await B.ev(`__apx.mp.contact`), line: await B.ev(`__apx.mp.line`), lineDrawnA: await A.ev(`__apx.S.lineView.mesh.visible`), lineDrawnB: await B.ev(`__apx.S.lineView.mesh.visible`), lapA: await A.ev(`__apx.race && __apx.race.crossings`) };
res.directLinksAtEnd = await links(); res.onScreen = await A.ev(`document.getElementById('towerNet').innerText`);
res.errors = [...A.errors, ...B.errors];
{ const n = await Promise.all([A.ev('window.__roomSent'), B.ev('window.__roomSent')]), secs = (Date.now() - sentT0) / 1000; res.roomMessagesPerSecond = { host: +((n[0] - sent0[0]) / secs).toFixed(1), guest: +((n[1] - sent0[1]) / secs).toFixed(1), seconds: Math.round(secs) }; }
console.log(JSON.stringify(res, null, 1));
process.exit(0);
