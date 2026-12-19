// Pictures of the room and the warm-up panel, for looking at: as the host and as a guest, with scripted players.
//   node tools/mp/room-look.mjs <folder>      BASE=http://localhost:5391/   PHONE=1 for a phone held sideways
// Local servers only: it makes rooms.
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', WS = BASE.replace(/^http/, 'ws') + 'mp', OUT = process.argv[2], PHONE = process.env.PHONE === '1';
if (!OUT || !/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('give a folder; local servers only'); process.exit(1); }
mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const prof = `${tmpdir()}/apex-room-look`; rmSync(prof, { recursive: true, force: true });
const kid = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=9652', `--user-data-dir=${prof}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => kid.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch('http://127.0.0.1:9652/json/new?about:blank', { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async x => (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
const until = async (x, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(x)) return; await sleep(200); } throw new Error('timed out waiting for ' + what); };
const size = (w, h) => cmd('Emulation.setDeviceMetricsOverride', PHONE ? { width: 844, height: 390, deviceScaleFactor: 2, mobile: true } : { width: w, height: h, deviceScaleFactor: 1, mobile: false });
const shot = async name => { await sleep(500); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86 }); writeFileSync(`${OUT}/${PHONE ? 'phone-' : ''}${name}.jpg`, Buffer.from(r.result.data, 'base64')); console.log('saved', name); };
const go = async (extra = '') => { await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nodaily&circuit=monza&pr=0.5' + (PHONE ? '&phone' : '') + extra }); await until(`window.__apx && (window.__apx.state === 'title' || window.__apx.state === 'multi')`, 180, 'the game'); };
const player = (name, team, room) => new Promise(res => {
  const s = new WebSocket(`${WS}?name=${name}&team=${team}` + (room ? `&room=${room}` : '')), p = { s, room: '', send: o => s.send(JSON.stringify(o)) };
  s.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'hello') { p.room = m.room; res(p); } if (m.t === 'ping') s.send(JSON.stringify({ t: 'pong', c: m.c, s: Date.now() })); };
});
await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
if (PHONE) { await cmd('Emulation.setTouchEmulationEnabled', { enabled: true }); await cmd('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }); }
await size(1280, 633);

// as the host, with five scripted players
await go(); await ev(`localStorage.setItem('apex.set.name', '"Gourav"'); 1`); await go();
await ev(`document.getElementById('mpCreate').click(); 1`); await until(`__apx.mp && __apx.mp.room`, 20, 'a room');
const code = await ev(`__apx.mp.room`), names = [['Lando_N', 'mclaren'], ['Kazu27', 'mercedes'], ['apexHunter', 'red-bull-racing'], ['Mira', 'williams'], ['oldTyres', 'haas']], others = [];
for (const [n, team] of names) { others.push(await player(n, team, code)); await sleep(150); }
await sleep(1500); others[1].send({ t: 'chat', q: 0 }); await sleep(1300); others[3].send({ t: 'chat', text: 'which track?' }); await sleep(600);
await shot('1-host-1280x633');
if (!PHONE) { await size(1440, 810); await shot('1-host-1440x810'); await size(1280, 633); }
await ev(`document.getElementById('mpBots').click(); 1`); await sleep(500); await ev(`document.querySelector('#mpRules [data-d="-1"]').click(); 1`); await sleep(700);
if (!PHONE) { await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 640, y: 345 }); await sleep(400); }
await shot('2-host-ai-and-rules');
if (PHONE) { await ev(`document.getElementById('s-multi').scrollTop = 260; 1`); await shot('2b-host-scrolled'); await ev(`document.getElementById('s-multi').scrollTop = 0; 1`); }
if (PHONE) { for (const tab of ['drivers', 'chat']) { await ev(`document.querySelector('#mpTabs [data-tab=${tab}]').click(); 1`); await shot('2c-tab-' + tab); } await ev(`document.querySelector('#mpTabs [data-tab=side]').click(); 1`); }
// the warm-up as the host: nobody else has loaded
await ev(`document.getElementById('mpStart').click(); 1`); await until(`__apx.warm && __apx.state === 'drive'`, 90, 'the warm-up'); others[0].send({ t: 'ready' }); others[2].send({ t: 'ready' }); await sleep(1500);
await shot('3-warm-host');
await ev(`__apx.toRoom(); 1`); await sleep(600); await ev(`__apx.mp.ws.send(JSON.stringify({ t: 'leave' })); __apx.mp.ws.close(); 1`); await sleep(800); for (const o of others) o.s.close();

// as a guest of a scripted host
const host = await player('Kazu27', 'mercedes'); const more = [];
for (const [n, team] of names.slice(2)) { more.push(await player(n, team, host.room)); await sleep(150); }
host.send({ t: 'setup', laps: 5, drive: 'standard', reset: true });
await go('&room=' + host.room); await until(`__apx.mp && __apx.mp.players.length === 5`, 30, 'the room as a guest'); await sleep(1200);
await shot('4-guest');
host.send({ t: 'start' }); await until(`__apx.warm && __apx.state === 'drive'`, 90, 'the warm-up as a guest'); host.send({ t: 'ready' }); more[0].send({ t: 'ready' }); await sleep(1500);
await shot('5-warm-guest');
process.exit(0);
