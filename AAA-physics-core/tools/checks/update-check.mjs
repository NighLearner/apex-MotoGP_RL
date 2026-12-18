// An update, as a player sees it (src/busy.js). Against the Cloudflare version under wrangler dev (npm run build first):
//   1. nothing announced: no notice, and the server's answers carry the version the page has;
//   2. an update is announced (tools/deploy/announce.mjs does the same call): the next check-in brings the countdown up,
//      and taking the announcement back is honoured;
//   3. the server answers with a newer version than the page's (made here at the network): the reload notice shows with
//      its button, and Multiplayer says to reload first.
//   node tools/checks/update-check.mjs [folder for pictures]        BASE=http://localhost:8788/
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:8788/', OUT = process.argv[2], PORT = 9667, PROF = `${tmpdir()}/browser-gp-update`; if (OUT) mkdirSync(OUT, { recursive: true });
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only: it announces an update'); process.exit(1); }
const KEY = (/ADMIN_KEY=(.+)/.exec(readFileSync(new URL('../../.dev.vars', import.meta.url), 'utf8')) || [])[1].trim();
const announce = m => fetch(`${BASE}admin/api/soon?minutes=${m}`, { method: 'POST', headers: { Authorization: 'Bearer ' + KEY } }).then(r => r.status);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
rmSync(PROF, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill()); await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0, newer = false; const waiting = new Map(), errors = [];
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = e => {
  const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 200));
  if (m.method === 'Fetch.requestPaused') { // once `newer` is set, the check-in is answered as a server one version on would
    if (newer) cmd('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 204, responseHeaders: [{ name: 'x-bgp', value: '1' }, { name: 'x-bgp-v', value: '9999-01-01T00:00:00Z' }] });
    else cmd('Fetch.continueRequest', { requestId: m.params.requestId });
  }
};
const ev = async x => { const r = await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(x.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
const until = async (x, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(x)) return true; await sleep(200); } console.log('     (timed out waiting for ' + what + ')'); return false; };
const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
const note = "(() => { const b = document.getElementById('update'); if (!b) return null; const r = b.getBoundingClientRect(); return { shown: !b.hidden && r.width > 0, text: b.textContent, button: !!b.querySelector('button') }; })()";
const checkIn = "document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); 1"; // the page checks in when it comes into view, as it does every 30 s
try {
  await announce(0);
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true }); await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await cmd('Fetch.enable', { patterns: [{ urlPattern: '*/hb' }] });
  await cmd('Page.navigate', { url: BASE + '?mute&stats&notutor&nodaily&nolineup&nopodium&circuit=monza&pr=0.5' });
  await until(`window.__apx && window.__apx.state === 'title'`, 240, 'the game to load');
  const v = await ev(`fetch('/api/config').then(r => r.headers.get('x-bgp-v'))`);
  check('the server stamps its answers with a version', /^\d{4}-\d\d-\d\dT/.test(v || ''), v);
  await ev(`document.getElementById('titleGo').click(); 1`); await sleep(800); await ev(checkIn); await sleep(1500);
  check('nothing announced: no notice', await ev(note) === null, await ev(note));
  check('the announcement is taken with the key', await announce(2) === 200, 0);
  await ev(checkIn); await until(`!!document.getElementById('update')`, 8, 'the countdown'); let n = await ev(note);
  check('announced: the countdown is up on the next check-in, and says what will happen', !!n && n.shown && /Update in [12]:\d\d\./.test(n.text) && /finish this one/.test(n.text) && !n.button, n);
  await shot('update-coming-menu');
  const a = n && n.text; await sleep(2100); n = await ev(note); check('it counts down', !!n && n.text !== a, [a, n && n.text]);
  await ev(`document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(500); await ev(`document.getElementById('toSetup').click(); 1`); await sleep(600); await ev(`document.getElementById('startRace').click(); 1`);
  await until(`['intro', 'grid', 'drive'].includes(__apx.state)`, 120, 'a race to load'); await ev(`__apx.press('Enter'); 1`); await until(`__apx.state === 'grid' || __apx.state === 'drive'`, 20, 'the grid'); await sleep(800);
  n = await ev(note); check('in a race it stays up, in its short form', !!n && n.shown && /This race ends then/.test(n.text), n);
  await shot('update-coming-race');
  newer = true; await ev(checkIn); await sleep(1500); n = await ev(note);
  check('the server on a newer version: in a race the reload notice waits', !!n && !n.shown && n.button, n);
  await ev(`__apx.press('Escape'); 1`); await sleep(600); await ev(`document.querySelector('[data-pause=quit]').click(); 1`); await until(`__apx.state === 'menu'`, 10, 'the menu');
  n = await ev(note); check('back in the menu it shows: updated, reload, with a button', !!n && n.shown && /was just updated/.test(n.text) && n.button, n);
  await shot('update-reload');
  await ev(`document.querySelector('#menuList [data-go=multi]').click(); 1`); await sleep(700); await ev(`document.getElementById('mpCreate').click(); 1`); await sleep(900);
  const msg = await ev(`document.getElementById('mpMsg').textContent`);
  check('Multiplayer says to reload first, and opens no room', /Reload the page/.test(msg) && await ev('!__apx.mp'), msg);
  check('no page errors', errors.length === 0, errors.slice(0, 3));
} catch (e) { check('the run finished', false, String(e.message || e)); }
await announce(0);
console.log(bad ? 'FAILED: ' + bad : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
