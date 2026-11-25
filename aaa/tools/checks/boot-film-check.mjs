// The film on the first loading screen (public/media/boot.mp4), in a hidden copy of the built game: it plays without
// sound while the game loads, plays on behind the title screen, the button turns its sound on and off, Enter ends it,
// and later loading screens are plain. It also prints how long the load took and how much came down.
//   node tools/checks/boot-film-check.mjs <folder for pictures>     needs the play copy on port 5392 (or BASE=...)
//   KBPS=500 holds the line to 500 KB a second; NOFILM=1 blocks the film's file (to time the load without it);
//   NOUNZIP=1 takes DecompressionStream away, as in an old browser (the plain sky and car files are used).
import { spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
const PORT = 9677, PROF = '/tmp/browser-gp-film-chrome', OUT = process.argv[2], BASE = process.env.BASE || 'http://localhost:5392/', KBPS = +process.env.KBPS || 0;
mkdirSync(OUT, { recursive: true }); rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [], urls = new Map(), bytes = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.method === 'Network.responseReceived') urls.set(m.params.requestId, m.params.response.url); if (m.method === 'Network.dataReceived') { const u = urls.get(m.params.requestId) || ''; const k = /boot\.mp4/.test(u) ? 'film' : /packed|\/assets\/|\/cars\//.test(u) ? 'game files' : 'other'; bytes[k] = (bytes[k] || 0) + (m.params.encodedDataLength || m.params.dataLength); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 60)); return undefined; } return r.result?.result?.value; };
const shot = async name => { const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Network.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
if (KBPS) await cmd('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: KBPS * 1024, uploadThroughput: 200 * 1024 });
if (process.env.NOFILM) await cmd('Network.setBlockedURLs', { urls: ['*boot.mp4*'] });
if (process.env.NOUNZIP) await cmd('Page.addScriptToEvaluateOnNewDocument', { source: 'delete window.DecompressionStream;' });
const film = () => ev(`(() => { const v = document.getElementById('bootShot'), b = document.getElementById('s-boot'), s = document.getElementById('bootSound'); return { cls: b.className, t: +v.currentTime.toFixed(2), paused: v.paused, muted: v.muted, src: v.getAttribute('src') || '', buffered: v.buffered.length ? +v.buffered.end(v.buffered.length - 1).toFixed(1) : 0, sound: s.classList.contains('hidden') ? null : s.textContent, pct: document.getElementById('bootPct').textContent, msg: document.getElementById('bootMsg').textContent, state: window.__apx ? __apx.state : 'loading' }; })()`);
const t0 = Date.now(); let seenFilm = null, shotLoading = false;
await cmd('Page.navigate', { url: BASE + '?nostats&notutor&circuit=monza' });
for (let i = 0; i < 1200; i++) {
  await sleep(250); const f = await film(); if (!f) continue;
  if (!seenFilm && f.t > 0.2) seenFilm = (Date.now() - t0) / 1000;
  if (!shotLoading && f.t > 4 && f.state === 'loading') { shotLoading = true; await shot('1-loading'); console.log('while loading:', JSON.stringify(f)); }
  if (f.state === 'title') break;
}
const loadS = (Date.now() - t0) / 1000, atTitle = await film();
console.log(JSON.stringify({ KBPS, film: !process.env.NOFILM, secondsToTitle: +loadS.toFixed(1), filmStartedAt: seenFilm, atTitle, MB: Object.fromEntries(Object.entries(bytes).map(([k, v]) => [k, +(v / 1048576).toFixed(2)])) }));
if (!process.env.NOFILM) {
  check('the film was playing during loading, without sound', !!seenFilm && atTitle.muted, [seenFilm, atTitle]);
  await sleep(1500); const h = await film();
  check('at the title: the film plays on behind it, the loading bar is gone', /held/.test(h.cls) && !h.paused && h.t !== atTitle.t && await ev(`getComputedStyle(document.getElementById('bootFoot')).display`) === 'none' && await ev(`getComputedStyle(document.getElementById('titleGo')).display`) !== 'none', h);
  check('the title\'s button is on top (a click there reaches it)', await ev(`(() => { const b = document.getElementById('titleGo').getBoundingClientRect(); return document.elementFromPoint(b.left + 5, b.top + 5).id; })()`) === 'titleGo', 0);
  await shot('2-title');
  check('the sound button is on top too', await ev(`(() => { const b = document.getElementById('bootSound').getBoundingClientRect(); return document.elementFromPoint(b.left + 5, b.top + 5).id; })()`) === 'bootSound', 0);
  const sb = await ev(`(() => { const b = document.getElementById('bootSound').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
  const click = async () => { for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x: sb[0], y: sb[1], button: 'left', clickCount: 1 }); await sleep(300); };
  await click(); const s1 = await film();
  check('Turn sound on: the film has sound, and the button now turns it off', !s1.muted && s1.sound === 'Turn sound off' && !s1.paused, s1);
  await click(); const s2 = await film();
  check('pressed again: no sound', s2.muted && s2.sound === 'Turn sound on', s2);
  await ev(`__apx.press('Enter'); 1`); await sleep(600); const m = await film();
  check('Enter: the menu, the film gone and stopped, the sound button gone', m.state === 'menu' && !/on|shot|held/.test(m.cls) && m.paused && !m.src && m.sound === null, m);
  await shot('3-menu');
  // a later loading screen is plain
  await ev(`(document.querySelector('#menuList [data-go=single]')).click(); 1`); await sleep(400);
  const later = await ev(`(async () => { const seen = []; const p = __apx.swapCircuit(__apx.circuits.find(c => c.id === 'spa')); for (let i = 0; i < 40; i++) { const b = document.getElementById('s-boot'); if (/\\bon\\b/.test(b.className)) seen.push(b.className + '|' + document.getElementById('bootSound').classList.contains('hidden')); await new Promise(r => setTimeout(r, 50)); } await p; return seen; })()`);
  check('a later loading screen has no film and no sound button', !!later && later.length > 0 && later.every(c => !/shot|held/.test(c) && /true$/.test(c)), later && later.slice(0, 3));
}
check('no page errors', errs.length === 0, errs.slice(0, 3));
console.log(bad ? `FAILED: ${bad}` : 'all passed'); ws.close(); chrome.kill(); process.exit(bad ? 1 : 0);
