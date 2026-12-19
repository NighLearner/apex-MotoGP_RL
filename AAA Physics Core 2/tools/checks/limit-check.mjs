// The day the server is full (src/busy.js). Cloudflare's free plan gives the game's server an allowance of requests a
// day; once it is used up Cloudflare answers in the server's place and refuses, while the game's own files are still
// served. This walks a first visit twice in a hidden Chrome:
//   1. the server answering as usual: no notice anywhere, and every answer of the server's own carries x-bgp;
//   2. every address of the server (/api, /t, /hb, /media, /mp) refused at the network, as Cloudflare does it (429, no
//      x-bgp), the film's still picture still served: the loading screen must finish, the notice must show with the
//      link, a race against AI must start, the notice must be out of the way in the race, the Multiplayer screen must
//      say why no room opens, and the leaderboard page must show the notice too.
//   node tools/checks/limit-check.mjs [folder for pictures]     BASE=http://localhost:8788/ (the Cloudflare version under wrangler dev)
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:8788/', OUT = process.argv[2]; if (OUT) mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms)), kids = [];
process.on('exit', () => { for (const k of kids) k.kill(); });
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const SERVER = /^\/(api\/|t$|hb$|media\/|mp$)/;
async function open(port, tag, refuse) {
  const prof = `${tmpdir()}/browser-gp-limit-${tag}`; rmSync(prof, { recursive: true, force: true });
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--hide-scrollbars', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' }); kids.push(chrome);
  await sleep(2500);
  let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const waiting = new Map(), errors = [], refused = new Set();
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = e => {
    const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 200));
    if (m.method === 'Fetch.requestPaused') {
      const path = new URL(m.params.request.url).pathname;
      if (refuse && SERVER.test(path) && path !== '/media/boot.jpg') { refused.add(path.replace(/^(\/api\/[a-z]+).*/, '$1')); cmd('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 429, responseHeaders: [{ name: 'content-type', value: 'text/plain; charset=UTF-8' }], body: Buffer.from('error code: 1027').toString('base64') }); }
      else cmd('Fetch.continueRequest', { requestId: m.params.requestId });
    }
  };
  const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(tag + ': ' + expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
  const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return true; await sleep(200); } throw new Error(tag + ': timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
  const shot = async name => { if (!OUT) return; const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 90 }); writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(r.result.data, 'base64')); };
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true }); await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await cmd('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  const go = url => cmd('Page.navigate', { url });
  return { ev, until, shot, go, errors, refused, close: () => { ws.close(); chrome.kill(); } };
}
const notice = "(() => { const b = document.getElementById('busy'); if (!b) return null; const r = b.getBoundingClientRect(), a = b.querySelector('a'); return { shown: !b.hidden && r.width > 0 && r.height > 0, text: b.textContent, link: a ? a.href : '', top: Math.round(r.top), h: Math.round(r.height) }; })()";
try {
  // 1. the server answering as usual
  const A = await open(9661, 'a', false);
  await A.go(BASE + '?mute&nostats&notutor&nodaily&circuit=monza&pr=0.5');
  await A.until(`window.__apx && window.__apx.state === 'title'`, 240, 'the game to load');
  const heads = await A.ev(`(async () => { const h = async (u, o) => { const r = await fetch(u, o); return [r.status, r.headers.get('x-bgp')]; }; return { config: await h('/api/config'), rooms: await h('/api/rooms'), t: await h('/t', { method: 'POST', body: '{}' }), film: await h('/media/boot.mp4', { headers: { range: 'bytes=0-99' } }), still: await h('/media/boot.jpg') }; })()`);
  check('the server marks its own answers: /api, and its own refusal of a bad report', heads.config[0] === 200 && heads.config[1] === '1' && heads.rooms[1] === '1' && heads.t[0] === 400 && heads.t[1] === '1', heads);
  check('a part of the film is still cut by the server (206), and the still picture is served', heads.film[0] === 206 && heads.still[0] === 200, heads);
  await A.ev(`document.getElementById('titleGo').click(); 1`); await sleep(3000);
  check('no notice on an ordinary visit (title, menu)', await A.ev(notice) === null, await A.ev(notice));
  await A.go(BASE + 'leaderboard?c=monza'); await A.until(`document.getElementById('sub') && !/Loading/.test(document.getElementById('sub').textContent)`, 30, 'the leaderboard page'); await sleep(500);
  check('no notice on the leaderboard page either', await A.ev(notice) === null, await A.ev(notice));
  check('no page errors on the ordinary visit', A.errors.length === 0, A.errors.slice(0, 3));
  A.close(); await sleep(800);

  // 2. the server refused, as on a day when the allowance is used up
  const B = await open(9662, 'b', true), t0 = Date.now();
  await B.go(BASE + '?mute&stats&notutor&nolineup&nopodium&circuit=monza&pr=0.5');
  await B.until(`window.__apx && window.__apx.state === 'title'`, 240, 'the game to load with the server refusing');
  console.log('     loaded in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s with the server refusing; refused: ' + [...B.refused].join(' '));
  await B.until(`(() => { const b = document.getElementById('busy'); return !!b && !b.hidden; })()`, 15, 'the notice (it waits for a second refused answer, about 4 s)').catch(() => {}); let n = await B.ev(notice);
  check('the notice is up on the title screen', !!n && n.shown, n);
  check('it says what works, when the rest is back, and links to X', !!n && /Racing against AI still works/.test(n.text) && /back at \d/.test(n.text) && n.link === 'https://x.com/gourav_io', n);
  await B.shot('limit-title');
  await B.ev(`document.getElementById('titleGo').click(); 1`); await sleep(1500); await B.shot('limit-menu');
  check('the menu opens', await B.ev('__apx.state') === 'menu', await B.ev('__apx.state'));
  await B.ev(`document.querySelector('#menuList [data-go=multi]').click(); 1`); await sleep(800);
  await B.ev(`document.getElementById('mpCreate').click(); 1`); await sleep(1200);
  const msg = await B.ev(`document.getElementById('mpMsg').textContent`);
  check('Multiplayer says why no room opens', /Multiplayer is resting/.test(msg) && /back at \d/.test(msg) && await B.ev('!__apx.mp'), msg);
  await B.shot('limit-multi');
  await B.ev(`__apx.press('Escape'); 1`); await sleep(500);
  await B.ev(`document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(500);
  await B.ev(`document.getElementById('toSetup').click(); 1`); await sleep(600); await B.ev(`document.getElementById('startRace').click(); 1`);
  await B.until(`['intro', 'grid', 'drive'].includes(__apx.state)`, 120, 'a race against AI to load'); await B.ev(`__apx.press('Enter'); 1`);
  await B.until(`__apx.state === 'grid' || __apx.state === 'drive'`, 20, 'the grid');
  await B.until(`__apx.state === 'drive'`, 40, 'the lights'); await B.ev(`__apx.key('ArrowUp', true); 1`); await sleep(4000);
  const kmh = await B.ev('Math.round(__apx.car.vx * 3.6)'); n = await B.ev(notice);
  check('a race against AI starts and the car drives (' + kmh + ' km/h after 4 s)', kmh > 60, kmh);
  check('the notice is out of the way during the race', !!n && !n.shown, n);
  await B.shot('limit-race'); await B.ev(`__apx.key('ArrowUp', false); 1`);
  await B.go(BASE + 'leaderboard?c=monza'); await B.until(`document.getElementById('sub') && /resting/.test(document.getElementById('sub').textContent)`, 20, 'the leaderboard page to say the boards are resting').catch(() => {}); await sleep(300);
  n = await B.ev(notice); const sub = await B.ev(`document.getElementById('sub').textContent`);
  check('the leaderboard page shows the notice and says the boards are resting', !!n && n.shown && /leaderboards are resting/.test(sub), [n, sub]);
  await B.shot('limit-leaderboard');
  check('no page errors with the server refusing', B.errors.length === 0, B.errors.slice(0, 3));
  B.close();
} catch (e) { check('the run finished', false, String(e.message || e)); }
console.log(bad ? 'FAILED: ' + bad : 'all passed'); process.exit(bad ? 1 : 0);
