// Records the Team Select screen frame by frame (exact 1/60 s steps, on-screen text included) from the built play copy
// (npm run build; npx vite preview, port 5392), into <outDir>/frames/f0000.jpg ...
//   node tools/film/team-select.mjs <outDir> [team ...]        then: ffmpeg -framerate 60 -i <outDir>/frames/f%04d.jpg ...
// The cars' downloads are held back and fed in step with the film, so each car's glowing stand-in fills at a set pace.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2), OUT = resolve(args[0] || 'film-out'), TEAMS = args.slice(1).length ? args.slice(1) : ['mclaren', 'mercedes', 'red-bull-racing', 'aston-martin'];
const DIR = OUT + '/frames', PROF = OUT + '/chrome', PORT = +(process.env.PORT || 9621), W = +(process.env.W || 1280), H = +(process.env.H || 720);
// The page is laid out at W x H and captured at DSF times that, so text is larger in the picture: 1280 x 720 at 1.5 gives 1920 x 1080.
const BASE = process.env.BASE || 'http://localhost:5392/', DSF = +(process.env.DSF || 1.5), PR = process.env.PR || String(2 * DSF);
const HOLD0 = 26, FILL = 52, BUILD = 7, HOLD = 68, TAIL = 40; // frames: first car, a download, "building", the real car, the end
rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true }); rmSync(PROF, { recursive: true, force: true }); // a fresh profile: no old build, no saved team
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--enable-unsafe-swiftshader', '--hide-scrollbars', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(expr.slice(0, 90) + ' -> ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)); return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } throw new Error('timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
await cmd('Runtime.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: false });
await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&circuit=monza&car=ferrari&pr=' + PR });
await until(`window.__apx && window.__apx.state === 'title'`, 120, 'the game to load');
console.log('loaded; graphics:', await ev(`(() => { const gl = __apx.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; })()`));
// the game's own clock off: from here every frame is one we ask for
await ev(`__apx.renderer.setAnimationLoop(null); document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`);
await sleep(300); await ev(`document.querySelector('#optList [data-opt=team]').click(); 1`);
await until(`__apx.state === 'team'`, 10, 'the team screen');
// hold the car files: each is fetched in full first, then handed to the game a slice at a time (window.__feed)
await ev(`(async () => { const real = window.fetch, held = window.__held = {};
  for (const id of ${JSON.stringify(TEAMS)}) held[id] = new Uint8Array(await (await real('/cars/' + id + '.glb')).arrayBuffer());
  window.__feed = {};
  window.fetch = async (u, o) => { const url = typeof u === 'string' ? u : u.url, m = /\\/cars\\/([\\w-]+)\\.glb/.exec(url); if (!m || !held[m[1]]) return real(u, o);
    const buf = held[m[1]]; let at = 0, ctrl; const stream = new ReadableStream({ start(c) { ctrl = c; } });
    window.__feed[m[1]] = share => { const to = Math.min(buf.length, Math.round(buf.length * share)); if (to > at) { ctrl.enqueue(buf.slice(at, to)); at = to; } if (at >= buf.length && ctrl) { ctrl.close(); ctrl = null; } };
    return new Response(stream, { status: 200, headers: { 'content-type': 'model/gltf-binary' } }); }; })()`);
let n = 0;
const shoot = async (frames, each) => { for (let k = 0; k < frames; k++) { if (each) await each(k); await ev('__apx.frames(1); 1'); const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 95 }); writeFileSync(`${DIR}/f${String(n++).padStart(4, '0')}.jpg`, Buffer.from(r.result.data, 'base64')); } };
const marks = [];
await ev('__apx.frames(30); 1'); await shoot(HOLD0);
for (const team of TEAMS) {
  marks.push({ team, glowAt: +(n / 60).toFixed(2) });
  await ev(`document.querySelector('#teamRow [data-team=${team}]').focus(); 1`);
  await until(`!!window.__feed['${team}']`, 15, team + "'s download to start");
  await shoot(FILL, k => ev(`window.__feed['${team}'](${(0.5 - 0.5 * Math.cos(Math.PI * (k + 1) / FILL)) * 0.999}); new Promise(r => setTimeout(r, 15))`));
  await ev(`window.__feed['${team}'](1); new Promise(r => setTimeout(r, 30))`); await shoot(BUILD);
  await until('__apx.teamReady', 30, team + "'s car to be built");
  marks[marks.length - 1].carAt = +(n / 60).toFixed(2);
  await shoot(HOLD);
}
await shoot(TAIL);
writeFileSync(OUT + '/marks.json', JSON.stringify({ fps: 60, frames: n, seconds: +(n / 60).toFixed(2), marks, errors }, null, 1));
console.log(n, 'frames,', (n / 60).toFixed(1), 's', errors.length ? '\nERRORS: ' + errors.join('\n') : '');
ws.close(); chrome.kill(); process.exit(0);
