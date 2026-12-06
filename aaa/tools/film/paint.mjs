// A clip of repainting a car on the Team Select screen, recorded frame by frame (exact 1/60 s steps) from the game:
// (A) the real screen: a pointer picks colours in the paint panel and the car changes, then sponsor logos go off;
// (B) the screen's words hidden: three close shots round the car in the room while its paint changes on a beat;
// (C) the real screen again: another team's car is drawn in and painted.
// Every colour change is a press on the panel's own buttons. The pointer is drawn by this script (a hidden Chrome has
// none), on top of real pointer moves so the buttons react as they do for a player.
//   node tools/film/paint.mjs <outDir>        then: ffmpeg -framerate 60 -i <outDir>/frames/f%04d.jpg ...
//   BASE=http://localhost:5391/  W=1280 H=720 DSF=1.5 (1920 x 1080 pictures)  ONLY=a|b|c for one part
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const OUT = resolve(process.argv[2] || 'film-out'), DIR = OUT + '/frames', PROF = OUT + '/chrome', PORT = +(process.env.PORT || 9623), W = +(process.env.W || 1280), H = +(process.env.H || 720);
const BASE = process.env.BASE || 'http://localhost:5391/', DSF = +(process.env.DSF || 1.5), PR = process.env.PR || String(2 * DSF), ONLY = process.env.ONLY || 'abc';
rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true }); rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || '').slice(0, 200)); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: false }); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nolineup&nopodium&nodaily&circuit=monza&car=mclaren&pr=' + PR });
await until(`window.__apx && window.__apx.state === 'title'`, 240, 'the game to load');
await ev(`document.getElementById('titleGo').click(); 1`); await sleep(500); await ev(`document.getElementById('mpTeam').click(); 1`);
await until(`__apx.state === 'team' && __apx.teamReady`, 60, 'Team Select');
// the second car is brought in before filming, so that in the film it is drawn in at once
const team = id => `#teamRow [data-team="${id}"]`;
await ev(`document.querySelector('${team('ferrari')}').focus(); 1`); await until('__apx.teamReady', 90, 'the Ferrari'); await sleep(3000);
await ev(`document.querySelector('${team('mclaren')}').focus(); 1`); await sleep(3000); await ev(`document.activeElement.blur(); 1`);
// from here every frame is one this script asks for
await ev(`(() => { __apx.renderer.setAnimationLoop(null);
  const st = document.createElement('style'); st.id = 'filmStyle'; st.textContent = '#hints{visibility:hidden} body.bare #s-team, body.bare #shade, body.bare #filmCur, body.bare #filmRing{visibility:hidden!important}'; document.head.append(st);
  const c = window.__cur = document.createElement('div'); c.id = 'filmCur'; c.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:22px;z-index:9999;pointer-events:none;will-change:transform';
  c.innerHTML = '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2 L3 17 L7.2 13.4 L10 19.6 L12.6 18.4 L9.8 12.4 L15.2 12.2 Z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>';
  const r = window.__ring = document.createElement('div'); r.id = 'filmRing'; r.style.cssText = 'position:fixed;left:-16px;top:-16px;width:32px;height:32px;border-radius:50%;border:2px solid #fff;z-index:9998;pointer-events:none;opacity:0';
  document.body.append(r, c); return 1; })()`);
let n = 0, px = W * 0.62, py = H * 0.5, ring = 0, cam = null;
const snap = async () => {
  await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py });
  await ev(`(() => { __cur.style.transform = 'translate(${px.toFixed(1)}px,${py.toFixed(1)}px)'; __ring.style.opacity = ${ring > 0 ? (ring / 12).toFixed(2) : 0}; __ring.style.transform = 'translate(${(px + 2).toFixed(1)}px,${(py + 2).toFixed(1)}px) scale(${(0.35 + (12 - ring) / 12 * 1.1).toFixed(2)})'; __apx.frames(1);
    ${cam ? `const c = __apx.camera; c.position.set(${cam.slice(0, 3).join()}); c.lookAt(${cam.slice(3, 6).join()}); c.updateMatrixWorld(); __apx.composer.render(0);` : ''} return 1; })()`);
  if (ring > 0) ring--;
  const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 95 }); writeFileSync(`${DIR}/f${String(n++).padStart(4, '0')}.jpg`, Buffer.from(r.result.data, 'base64'));
};
const ease = u => u * u * (3 - 2 * u), hold = async f => { for (let k = 0; k < f; k++) await snap(); };
const mid = sel => ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
// the pointer goes to the middle of a button over f frames, on a slightly bowed path
const glide = async (sel, f) => { const [tx, ty] = await mid(sel), x0 = px, y0 = py, bow = Math.hypot(tx - x0, ty - y0) * 0.08; for (let k = 1; k <= f; k++) { const u = ease(k / f); px = x0 + (tx - x0) * u; py = y0 + (ty - y0) * u - Math.sin(Math.PI * u) * bow; await snap(); } };
const press = async sel => { ring = 12; await snap(); await ev(`document.querySelector(${JSON.stringify(sel)}).click(); 1`); };
const chip = (zone, c) => `#paintRows button[data-zone="${zone}"][data-c="${c}"]`;
const scheme = s => ev(`(() => { for (const [k, c] of ${JSON.stringify(s.split('.').slice(0, 3).map((c, k) => [k, c]))}) { const b = document.querySelector('#paintRows button[data-zone="' + k + '"][data-c="' + c + '"]'); if (b && !b.classList.contains('sel')) b.click(); } return 1; })()`);
const marks = [], mark = what => marks.push({ what, at: +(n / 60).toFixed(2) });

if (ONLY.includes('a')) { // the real screen: colours picked one by one, then the logos go
  mark('screen'); await hold(34);
  await glide(chip(0, '1b4fd8'), 44); await press(chip(0, '1b4fd8')); mark('main blue'); await hold(24);
  await glide(chip(0, '00a19b'), 14); await press(chip(0, '00a19b')); mark('main teal'); await hold(28);
  await glide(chip(2, 'ff2d8d'), 24); await press(chip(2, 'ff2d8d')); mark('third pink'); await hold(28);
  await glide(chip(1, 'f2f2f2'), 20); await press(chip(1, 'f2f2f2')); mark('second white'); await hold(22);
  await glide(chip(1, '101010'), 16); await press(chip(1, '101010')); mark('second black'); await hold(24);
  await glide('#paintLogos', 26); await press('#paintLogos'); mark('logos off'); await hold(46);
} else { await scheme('00a19b.101010.ff2d8d'); await ev(`document.getElementById('paintLogos').click(); 1`); }

if (ONLY.includes('b')) { // close shots, the words hidden: [frames, camera from, camera to, look at, [frame, colours] ...]
  await ev(`document.body.classList.add('bare'); 1`);
  const SHOTS = [
    [100, [6.3, 0.5, 3.4], [5.3, 0.72, 4.7], [0.9, 0.5, 0], [[34, 'ffd400.101010.e8112d'], [67, 'f2f2f2.1b4fd8.e8112d']]],
    [100, [-6.0, 1.55, 3.2], [-5.0, 1.25, 4.6], [-0.5, 0.5, 0], [[0, '7a1fd1.101010.3ccf4e'], [50, 'e8112d.f2f2f2.101010']]],
    [92, [-1.7, 5.4, 2.9], [1.5, 5.4, 2.9], [0, 0.3, 0.1], [[0, '1b4fd8.f2f2f2.ffd400'], [31, 'ff6400.101010.00a19b'], [62, '00a19b.101010.ff2d8d']]],
  ];
  for (const [f, a, b, look, changes] of SHOTS) {
    mark('close shot');
    for (let k = 0; k < f; k++) { const c = changes.find(e => e[0] === k); if (c) { await scheme(c[1]); mark(c[1]); } const u = k / (f - 1); cam = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, ...look]; await snap(); }
  }
  cam = null; await ev(`document.body.classList.remove('bare'); 1`);
}

if (ONLY.includes('c')) { // the real screen: another team's car is drawn in, and painted
  mark('screen again'); await hold(26);
  await glide(team('ferrari'), 30); await ev(`document.querySelector('${team('ferrari')}').focus(); 1`); mark('ferrari'); await hold(84);
  await glide(chip(0, '1b4fd8'), 30); await press(chip(0, '1b4fd8')); mark('ferrari blue'); await hold(28);
  await glide(chip(1, 'ffd400'), 20); await press(chip(1, 'ffd400')); mark('ferrari yellow'); await hold(30);
  px += 60; py -= 40; await hold(70);
}
writeFileSync(OUT + '/marks.json', JSON.stringify({ fps: 60, frames: n, seconds: +(n / 60).toFixed(2), marks, errors }, null, 1));
console.log(n, 'frames,', (n / 60).toFixed(1), 's', errors.length ? '\nERRORS: ' + errors.join('\n') : '');
ws.close(); chrome.kill(); process.exit(0);
