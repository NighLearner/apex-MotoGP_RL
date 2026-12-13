// The rules of scheduled open races (server/open.mjs), with scripted players against a room server whose races are a
// minute apart. Start one first, then point this at it:
//   SCHED_TEST_MS=60000 npx vite --port 5397 --strictPort         BASE=http://localhost:5397/ node tools/mp/sched-check.mjs
//   (the Cloudflare version: npx wrangler@4 dev --port 8788 --var SCHED_TEST_MS:60000, then BASE=http://localhost:8788/)
// About three minutes: it waits for two race times.
import { schedNext, schedCircuit, SCHED_LAPS, SCHED_GONE, SCHED_FULL, SCHED_ALONE } from '../../server/open.mjs';
const BASE = process.env.BASE || 'http://localhost:5397/', MS = 60000, sleep = ms => new Promise(r => setTimeout(r, ms));
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only'); process.exit(1); }
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
// a scripted player: every message it was sent, in order
function player(q) {
  const ws = new WebSocket(BASE.replace(/^http/, 'ws') + 'mp?' + new URLSearchParams({ name: 'Bot', team: 'ferrari', ...q }));
  const P = { ws, got: [], send: m => ws.readyState === 1 && ws.send(JSON.stringify(m)), last: t => [...P.got].reverse().find(m => m.t === t), has: t => P.got.some(m => m.t === t) };
  ws.onmessage = e => { try { P.got.push(JSON.parse(e.data)); } catch { /* not ours */ } };
  return P;
}
const until = async (f, secs) => { for (let i = 0; i < secs * 10; i++) { if (f()) return true; await sleep(100); } return false; };

let at = schedNext(Date.now(), MS); if (at - Date.now() < 25000) at += MS; // time to join before it starts
const a = player({ sched: at, k: 0 }); await until(() => a.has('hello'), 10);
const h = a.last('hello') || {};
check('the first player to ask makes the race\'s room: open, its circuit and laps, a code starting with O', h.sched === at && h.open && h.circuit === schedCircuit(at, MS) && h.laps === SCHED_LAPS && /^O[A-Z]{3}$/.test(h.room || ''), h);
a.send({ t: 'setup', circuit: 'spa', laps: 9, open: false }); a.send({ t: 'start' }); await sleep(800);
const r1 = a.last('room') || h;
check('nobody hosts it: a change of circuit, laps or privacy, or a start, does nothing', r1.circuit === h.circuit && r1.laps === SCHED_LAPS && r1.open && r1.state === 'lobby' && !a.has('start'), r1);
const b = player({ sched: at, k: 0 }); await until(() => b.has('hello'), 10);
check('a second player asking for the same race gets the same room', (b.last('hello') || {}).room === h.room && (b.last('hello') || {}).players.length === 2, b.last('hello'));
const list = await (await fetch(BASE + 'api/rooms')).json().catch(() => ({}));
const row = (list.rooms || []).find(r => r.code === h.room);
check('it is on the list of open rooms, marked as a scheduled race', !!row && row.sched === at, row || list);
// a full room: 14 in the race's second room, and the 15th is told it is full
const full = []; for (let i = 0; i < 14; i++) { const p = player({ sched: at, k: 1 }); full.push(p); await until(() => p.has('hello'), 10); }
check('the second room of the race is another room', full[0].last('hello') && full[0].last('hello').room !== h.room, full[0].last('hello'));
const extra = player({ sched: at, k: 1 }); await until(() => extra.has('bye'), 10);
check('the 15th player of a room is told it is full', (extra.last('bye') || {}).why === SCHED_FULL, extra.got);
const past = player({ sched: schedNext(Date.now(), MS) - MS, k: 0 }); /* the race time just gone */ await until(() => past.has('bye'), 10);
check('a race that has started already is refused', (past.last('bye') || {}).why === SCHED_GONE, past.got);
const odd = player({ sched: at + 1234, k: 0 }); await until(() => odd.has('bye'), 10);
check('a time that is not a race time is refused', (odd.last('bye') || {}).why === SCHED_GONE, odd.got);
// the race time: it starts by itself, nobody pressing anything
await sleep(Math.max(0, at - Date.now()));
const started = await until(() => a.has('start') && b.has('start'), 6);
const st = a.last('start') || {};
check('at its time the race starts by itself, with a warm-up, for both players', started && st.warm === true && st.circuit === h.circuit && st.laps === SCHED_LAPS && st.grid && st.grid.length === 2, st);
check('the full room starts too, all 14 on its grid', await until(() => full.every(p => p.has('start')), 6) && (full[0].last('start') || {}).grid.length === 14, (full[0].last('start') || {}).grid);
const late = player({ sched: at, k: 0 }); await until(() => late.has('bye'), 10);
check('a player who asks for it after the start is told to take the next one', (late.last('bye') || {}).why === SCHED_GONE, late.got);
// alone at the next race: moved on to the one after
const at2 = at + MS, solo = player({ sched: at2, k: 0 }); await until(() => solo.has('hello'), 10);
await sleep(Math.max(0, at2 - Date.now()));
await until(() => solo.has('moved'), 6);
check('a player alone at the race time is moved to the next race, and the room closes', (solo.last('moved') || {}).at === at2 + MS && (solo.last('bye') || {}).why === SCHED_ALONE && !solo.has('start'), solo.got.map(m => m.t));
for (const p of [a, b, solo, ...full]) p.send({ t: 'leave' });
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
