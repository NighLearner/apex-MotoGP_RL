// Records the start of a race against the AI cars, frame by frame (exact 1/60 s steps, on-screen display included),
// from the built play copy (npm run build; npx vite preview, port 5392), into <outDir>/frames/f0000.jpg ...
//   node tools/film/race.mjs <outDir> [circuit] [team]      then: ffmpeg -framerate 60 -i <outDir>/frames/f%04d.jpg ...
//   W=720 H=900 DSF=1.5 gives 1080 x 1350; W=1280 H=720 DSF=1.5 gives 1920 x 1080. The film is two cuts: the last red lights and A seconds of the
//   start, then from B0 to B1 seconds after the lights went out (Monza: the pack braking into the first chicane).
//   PROBE=1: every 20th frame only, small, to look through a take before recording it.  SEED=n: another take.
// The player's car is driven by the game's own Auto drive (its notice is hidden); it starts last, behind ten cars.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2), OUT = resolve(args[0] || 'film-out'), CIRCUIT = args[1] || 'monza', TEAM = args[2] || 'ferrari';
const PROBE = !!process.env.PROBE, DIR = OUT + (PROBE ? '/probe' : '/frames'), PROF = OUT + '/chrome', PORT = +(process.env.PORT || 9631), W = +(process.env.W || 720), H = +(process.env.H || 900);
const BASE = process.env.BASE || 'http://localhost:5392/', DSF = PROBE ? 0.5 : +(process.env.DSF || 1.5), PR = process.env.PR || String(PROBE ? 1 : 2 * DSF), A = +(process.env.A || 2.4), B0 = +(process.env.B0 || 13.5), B1 = +(process.env.B1 || 24.5), SEED = +(process.env.SEED || 1), CAM = process.env.CAM || 'chase', LEVEL = process.env.LEVEL || 'normal', RIVALS = +(process.env.RIVALS || 10); // LEVEL: the opponents' level (easy, normal, hard)
rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true }); rmSync(PROF, { recursive: true, force: true });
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
const until = async (expr, secs, what, tick) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; if (tick) await ev(tick); await sleep(200); } throw new Error('timed out waiting for ' + what + (errors.length ? '\n' + errors.join('\n') : '')); };
await cmd('Runtime.enable'); await cmd('Page.enable');
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: false });
await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
// the same "random" numbers every take, so a take looked through with PROBE=1 is the take that is then recorded
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{ let s = ${SEED} * 2654435761 >>> 0; Math.random = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; localStorage.setItem('apex.set.camera', ${JSON.stringify(JSON.stringify(CAM))}); localStorage.setItem('apex.set.level', ${JSON.stringify(JSON.stringify(LEVEL))}); localStorage.setItem('apex.set.rivals', '${RIVALS}'); }` });
await cmd('Page.navigate', { url: BASE + `?mute&nostats&notutor&circuit=${CIRCUIT}&car=${TEAM}&pr=${PR}${process.env.Q || ""}` });
await until(`window.__apx && window.__apx.state === 'title'`, 180, 'the game to load');
console.log('loaded; graphics:', await ev(`(() => { const gl = __apx.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; })()`), '| camera', await ev(`localStorage.getItem('apex.set.camera')`));
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
await ev(`document.getElementById('toSetup').click(); 1`); await until(`__apx.state === 'setup'`, 20, 'the set-up screen');
await ev(`document.getElementById('startRace').click(); 1`);
await until(`__apx.state === 'intro' || __apx.state === 'grid'`, 180, 'the cars to reach the grid');
// the game's own clock off: from here every frame is one we ask for
await ev(`__apx.renderer.setAnimationLoop(null); const st = document.createElement('style'); st.textContent = '#autoTag,#hints,#camName,#flag{display:none!important}'; document.head.append(st); __apx.auto(true); __apx.startGrid(); 1`);
const lights = () => ev(`document.querySelectorAll('#lights .on').length`);
let n = 0, shot = 0;
const shoot = async frames => { for (let k = 0; k < frames; k++) { if (PROBE) { const m = Math.min(20, frames - k); await ev(`__apx.frames(${m}); 1`); n += m; k += m - 1; } else { await ev('__apx.frames(1); 1'); n++; } const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: PROBE ? 80 : 92 }); writeFileSync(`${DIR}/f${String(shot++).padStart(4, '0')}.jpg`, Buffer.from(r.result.data, 'base64')); } };
const marks = {};
// BOOT=seconds: the film opens on the game's own loading screen, its bar run from 0 to 100 in that time, then cuts to the grid.
// L0=n: filming starts when the nth red light comes on (4 unless given).
const BOOT = +(process.env.BOOT || 0), L0 = +(process.env.L0 || 4);
if (BOOT) {
  await ev(`(() => { const $ = id => document.getElementById(id); $('bootBar').style.transition = 'none'; $('bootBig').textContent = 'Browser GP'; $('bootTitle').textContent = 'Loading the game'; $('s-boot').classList.add('on'); })()`);
  const F = Math.round(BOOT * 60), HOLD = 18, step = PROBE ? 20 : 1;
  for (let k = 0; k < F + HOLD; k += step) {
    const u = Math.min(1, k / (F - 1)), p = u < 0.7 ? 72 * Math.pow(u / 0.7, 0.9) : 72 + 28 * (u - 0.7) / 0.3;
    const msg = p < 72 ? `Downloading · ${Math.round(31 * p / 72)} of 31 MB` : p < 80 ? 'Unpacking textures' : p < 86 ? 'Unpacking the car' : p < 100 ? 'Building the circuit' : 'Ready';
    await ev(`document.getElementById('bootBar').style.width = '${p.toFixed(2)}%'; document.getElementById('bootPct').textContent = '${Math.round(p)}%'; document.getElementById('bootMsg').textContent = ${JSON.stringify(msg)}; 1`);
    const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: PROBE ? 80 : 92 }); writeFileSync(`${DIR}/f${String(shot++).padStart(4, '0')}.jpg`, Buffer.from(r.result.data, 'base64')); n += step;
  }
  await ev(`document.getElementById('s-boot').classList.remove('on'); 1`); marks.bootEnd = +(n / 60).toFixed(2);
}
for (let k = 0; k < 600 && await lights() < L0; k++) await ev('__apx.frames(1); 1');     // unfilmed, to the first light that is filmed
for (let k = 0; k < 400 && await lights() < 5; k++) await shoot(1);                    // the fifth
await shoot(38); await ev('__apx.lightsOut(); 1'); marks.lightsOut = +(n / 60).toFixed(2);
const facts = [], note = t => ev(`(() => { const c = __apx.car, R = __apx.S.rivals; let near = 1e9; for (const r of R.list) near = Math.min(near, Math.hypot(r.car.x - c.x, r.car.z - c.z)); return { t: ${t}, kmh: Math.round(c.vx * 3.6), s: Math.round(c.s), nearest: +near.toFixed(1), place: document.getElementById('posT').textContent }; })()`);
await shoot(Math.round(A * 60)); marks.cut = +(n / 60).toFixed(2); facts.push(await note(A));
for (let k = Math.round(A * 60); k < Math.round(B0 * 60); k++) await ev('__apx.frames(1); 1'); // unfilmed
for (let t = B0; t < B1 - 1e-6; t = Math.min(B1, t + 1)) { await shoot(Math.round((Math.min(B1, t + 1) - t) * 60)); facts.push(await note(Math.min(B1, t + 1))); }
writeFileSync(OUT + (PROBE ? '/probe.json' : '/marks.json'), JSON.stringify({ fps: 60, frames: n, saved: shot, seconds: +(n / 60).toFixed(2), circuit: CIRCUIT, team: TEAM, camera: CAM, seed: SEED, level: LEVEL, rivals: RIVALS, cuts: [A, B0, B1], marks, facts, errors }, null, 1));
console.log(n, 'frames,', (n / 60).toFixed(1), 's;', shot, 'saved', errors.length ? '\nERRORS: ' + errors.join('\n') : '');
console.log(facts.map(f => `${f.t}s ${f.kmh} km/h, ${f.s} m, nearest car ${f.nearest} m, place ${f.place}`).join('\n'));
ws.close(); chrome.kill(); process.exit(0);
