// Scheduled open races in the game (server/open.mjs): two real copies press the main menu's Open race card, land in the
// same room with no host and a countdown, and the race starts by itself at its time; a third copy, alone at the next
// race, is moved on to the one after. Needs a room server whose races are a minute apart:
//   SCHED_TEST_MS=60000 npx vite --port 5397 --strictPort        node tools/mp/sched-game-check.mjs [folder for pictures]
//   (the Cloudflare version: npx wrangler@4 dev --port 8788 --var SCHED_TEST_MS:60000 [--var FORGET:1] after npm run build, then BASE=http://localhost:8788/)
// About three minutes.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5397/', SECS = +(process.env.SECS || 40), LAG = +(process.env.LAG || 0), JIT = +(process.env.JIT || 0), LOSS = +(process.env.LOSS || 0);
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
process.on('exit', () => { for (const k of kids) k.kill(); });
async function open(port, tag, extra = '') {
  const prof = `${tmpdir()}/browser-gp-sched-${tag}`; rmSync(prof, { recursive: true, force: true });
  kids.push(spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=640,360', 'about:blank'], { stdio: 'ignore' }));
  await sleep(2500);
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map(), errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 160)); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(tag + ': ' + expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
  const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error(tag + ': timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
  await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cmd('Page.navigate', { url: BASE + `?mute&nostats&notutor&nodaily&schedms=60000` + (process.env.RELAY ? '&relay' : '') + extra });
  await until(`window.__apx && (window.__apx.state === 'title' || window.__apx.state === 'multi')`, 240, 'the game to load');
  return { ev, until, errors, tag };
}
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const OUT = process.argv[2];
const A = await open(9701, 'a'), B = await open(9702, 'b');
const both = f => Promise.all([f(A), f(B)]);
await both(P => P.ev(`__apx.press('Enter'); 1`)); await both(P => P.until(`__apx.state === 'menu'`, 30, 'the menu'));
const card = await A.ev(`(() => { const e = document.getElementById('menuOpen'); return { shown: e.checkVisibility(), text: e.textContent, at: +e.dataset.at }; })()`);
check('the main menu shows the next open race with a countdown', card.shown && /Open race/i.test(card.text) && /starts in \d+:\d\d/.test(card.text), card);
if (card.at - Date.now() < 30000) await new Promise(r => setTimeout(r, card.at - Date.now() + 1500)); // too close to the start for the test: the next one
await both(P => P.ev(`document.getElementById('menuOpen').click(); 1`));
await both(P => P.until(`__apx.mp && __apx.mp.room && __apx.mp.players.length === 2`, 30, 'both in one room'));
const st = await both(P => P.ev(`({ room: __apx.mp.room, sched: __apx.mp.sched, host: __apx.mp.host, start: document.getElementById('mpStart').checkVisibility(), note: document.getElementById('mpNote').textContent })`));
check('both players are in the same open race room, with no host and no Start button', st[0].room === st[1].room && /^O/.test(st[0].room) && st[0].sched > 0 && st.every(s => !s.host && !s.start), st);
check('the room says when the race starts by itself', /starts by itself in \d+:\d\d/.test(st[0].note), st[0].note);
await new Promise(r => setTimeout(r, Math.max(0, st[0].sched - Date.now())));
await both(P => P.until(`__apx.state === 'drive' || __apx.state === 'grid'`, 60, 'the race').catch(() => {}));
const went = await both(P => P.ev(`__apx.state`));
check('at its time the race starts by itself for both, nobody pressing anything', went.every(s => s === 'drive' || s === 'grid'), went);
await both(P => P.until(`__apx.state === 'drive' && !__apx.warm`, 60, 'the lights'));
check('the warm-up ends and the race is on', await A.ev(`__apx.state === 'drive' && !__apx.warm`), await A.ev(`__apx.state`));
// a third player, alone at the race after: moved on to the one after that
const C = await open(9703, 'c'); await C.ev(`__apx.press('Enter'); 1`); await C.until(`__apx.state === 'menu'`, 30, 'the menu');
const at2 = await C.ev(`+document.getElementById('menuOpen').dataset.at`);
await C.ev(`document.getElementById('menuOpen').click(); 1`); await C.until(`__apx.mp && __apx.mp.room`, 30, 'a room');
const r2 = await C.ev(`__apx.mp.room`);
await new Promise(r => setTimeout(r, Math.max(0, at2 - Date.now()) + 1500));
const moved = await C.until(`__apx.mp && __apx.mp.room && __apx.mp.room !== '${r2}'`, 20, 'the next race').then(() => true, () => false);
const c2 = await C.ev(`({ room: __apx.mp && __apx.mp.room, sched: __apx.mp && __apx.mp.sched, chat: document.getElementById('mpChat').textContent })`);
check('alone at its race time, a player is moved to the next race and told why', moved && c2.sched === at2 + 60000 && /moved to the next one/.test(c2.chat), { at2, sched: c2.sched, room: c2.room, told: /moved to the next one/.test(c2.chat) });
check('no errors on the pages', ![...A.errors, ...B.errors, ...C.errors].length, [...A.errors, ...B.errors, ...C.errors].slice(0, 3));
for (const P of [A, B, C]) await P.ev(`__apx.mp && document.getElementById('mpLeave') && document.getElementById('mpLeave').click(); 1`).catch(() => {});
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
