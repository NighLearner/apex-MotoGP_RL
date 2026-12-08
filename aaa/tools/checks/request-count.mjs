// How many requests one visit asks of the server (everything that is not one of the game's own files costs a Worker
// request, and most also a Durable Object request). The same walk every time, in a hidden Chrome against the
// Cloudflare version under wrangler dev: load, menu, look at eight circuit cards, a race of DRIVE seconds, the
// leaderboards screen, then the Multiplayer screen for ROOMS seconds. Prints the counts by kind.
//   node tools/checks/request-count.mjs        BASE=http://localhost:8788/  DRIVE=70  ROOMS=24
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:8788/', DRIVE = +(process.env.DRIVE || 70), ROOMS = +(process.env.ROOMS || 24), PORT = 9669, PROF = `${tmpdir()}/browser-gp-requests`;
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only: its visit would be counted'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
rmSync(PROF, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill()); await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), n = {}, errors = [];
const kind = (method, p) => p === '/hb' ? 'check-in (/hb)' : p === '/t' ? 'play counts (/t)' : p === '/__perf' ? 'frame-time report (/__perf)' : /^\/sound\/radio\/.*\.wav$/.test(p) ? 'radio sound files (missing)' : p.startsWith('/media/') ? (method === 'HEAD' ? 'loading film probes' : p.endsWith('.jpg') ? null : 'loading film') : p === '/api/board' ? 'leaderboard, one circuit (/api/board)' : p === '/api/boards' ? 'leaderboards, all circuits (/api/boards)' : p === '/api/rooms' ? 'open rooms list (/api/rooms)' : p.startsWith('/api/daily') ? "today's track (/api/daily)" : p.startsWith('/api/') ? 'other /api' : p === '/mp' ? 'room connection' : null;
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = e => {
  const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 160));
  if (m.method === 'Network.requestWillBeSent') { const u = new URL(m.params.request.url); if (u.origin + '/' !== BASE) return; const k = kind(m.params.request.method, u.pathname); if (k) n[k] = (n[k] || 0) + 1; }
};
const ev = async x => { const r = await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(x.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
const until = async (x, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(x)) return; await sleep(200); } throw new Error('timed out waiting for ' + what + '\n' + errors.join('\n')); };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Network.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Page.navigate', { url: BASE + '?mute&stats&notutor&nolineup&nopodium&circuit=monza&pr=0.5' });
await until(`window.__apx && window.__apx.state === 'title'`, 240, 'the game to load'); await sleep(1500);
await ev(`document.getElementById('titleGo').click(); 1`); await sleep(1500);
await ev(`document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(1200);
for (let k = 0; k < 8; k++) { await ev(`(() => { const b = document.querySelectorAll('#circuitList button')[${k}]; if (b) b.dispatchEvent(new Event('mouseenter')); })()`); await sleep(700); } // a player looking along the circuit cards
await ev(`document.querySelectorAll('#circuitList button')[0].dispatchEvent(new Event('mouseenter')); 1`); await sleep(500);
await ev(`document.getElementById('toSetup').click(); 1`); await sleep(600); await ev(`document.getElementById('startRace').click(); 1`);
await until(`['intro', 'grid', 'drive'].includes(__apx.state)`, 120, 'a race to load'); await ev(`__apx.press('Enter'); 1`); await until(`__apx.state === 'drive'`, 60, 'the lights');
await ev(`__apx.auto(true); 1`); await sleep(DRIVE * 1000);
await ev(`__apx.press('Escape'); 1`); await sleep(600); await ev(`document.querySelector('[data-pause=quit]').click(); 1`); await until(`__apx.state === 'menu'`, 10, 'the menu');
await ev(`document.querySelector('#menuList [data-go=board]').click(); 1`); await sleep(2500); await ev(`__apx.press('Escape'); 1`); await sleep(600);
await ev(`document.querySelector('#menuList [data-go=multi]').click(); 1`); await sleep(ROOMS * 1000);
const total = Object.values(n).reduce((a, b) => a + b, 0);
console.log(JSON.stringify({ walk: `load, menu, 8 circuit cards, ${DRIVE} s race, leaderboards, ${ROOMS} s on Multiplayer`, total, byKind: Object.fromEntries(Object.entries(n).sort((a, b) => b[1] - a[1])), errors: errors.slice(0, 2) }, null, 1));
ws.close(); chrome.kill(); process.exit(0);
