// Pictures of the game for judging its look: one circuit, the car on auto drive alone, taken at given seconds of the
// lap, with the same "random" numbers every run so that two runs of the same code give the same pixels.
//   node tools/look/stills.mjs <outDir> [circuit=suzuka] [seconds, comma separated]
// Settings (environment):
//   Q='&look2'        extra flags for the game's address
//   CAM=far-chase     the camera; W, H, DSF = window size and pixels per point (1280 x 720 at 1.5 by default)
//   GRID=1            also a picture on the grid before the lights
//   VIEWS='s,d,h,ts,td,th;...'  free-camera pictures: stand at s metres round the lap, d to the left, h up; look at ts, td, th
//   TOP='760,3050'    pictures from above at those metres round the lap
//   PLAN='x,z,size;...'  straight down, north up, centred on game x, z, `size` metres across (for laying beside a map)
//   RUN=1             four frames one after another at the end, as PNG, to look for surfaces that flicker
//   COVER=1           the nothing-on-or-over-the-road test (the car itself shows up as one item where it stands)
//   PROBE=1           set the car down 6 m beyond the left edge at 760 m and say what its wheels are on
//   CAR=mclaren       the player's car (ferrari by default)
//   SHARP=1           swap the half-size ground pictures and sky for the full ones before the pictures (Q='&halfonly' keeps the half-size ones, Q='&fullfirst' loads the full ones from the start)
//   BASE=https://f1.honkpop.com/   another copy of the game (the address always carries nostats; nothing is sent or saved)
//   CARV='3.2,2.6,1.3;...'  pictures of the car standing on the grid: the camera that many metres ahead of it, to its left and up
// Prints what one frame costs at the end: draw calls, triangles, milliseconds.
import { spawn } from 'node:child_process'; import { rmSync, writeFileSync, mkdirSync } from 'node:fs';
const OUT = process.argv[2], CIRCUIT = process.argv[3] || 'suzuka', TIMES = (process.argv[4] || '5,11,33,60').split(',').map(Number);
const PORT = 9711, PROF = '/tmp/browser-gp-look-chrome', W = +(process.env.W || 1280), H = +(process.env.H || 720), DSF = +(process.env.DSF || 1.5), CAM = process.env.CAM || 'far-chase', Q = process.env.Q || '', CAR = process.env.CAR || 'ferrari';
mkdirSync(OUT, { recursive: true }); rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errs.push('console.error: ' + m.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 200));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errs.push('log: ' + m.params.entry.text.slice(0, 200));
  if (m.method === 'Runtime.exceptionThrown') errs.push((m.params.exceptionDetails.exception?.description || '').slice(0, 200));
};
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => (await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name, format = 'jpeg') => { const r = await cmd('Page.captureScreenshot', format === 'png' ? { format } : { format, quality: 92 }); writeFileSync(`${OUT}/${name}`, Buffer.from(r.result.data, 'base64')); };
await cmd('Runtime.enable'); await cmd('Log.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: false });
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{ let s = 7 * 2654435761 >>> 0; Math.random = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; } try { localStorage.setItem('apex.set.rivals', '0'); localStorage.setItem('apex.set.camera', ${JSON.stringify(JSON.stringify(CAM))}); } catch {}` });
await cmd('Page.navigate', { url: `${process.env.BASE || 'http://localhost:5391/'}?mute&nostats&notutor&nolineup&nopodium&nodaily&circuit=${CIRCUIT}&car=${CAR}&pr=${DSF}${Q}` });
for (let i = 0; i < 900 && !(await ev("!!(window.__apx && window.__apx.state === 'title')")); i++) await sleep(200);
await ev("document.getElementById('titleGo').click(); 1"); await sleep(400);
if (process.env.SHARP) await ev('__apx.sharp()'); // the full-size ground pictures and sky put in place first (src/world.js)
await ev("__apx.renderer.setAnimationLoop(null); const st = document.createElement('style'); st.textContent = '#autoTag,#hints,#camName,#flag{display:none!important}'; document.head.append(st); __apx.startGrid(); 1");
if (process.env.GRID) { await ev('__apx.frames(40); 1'); await shot(`${CIRCUIT}-grid.jpg`); console.log('grid picture saved'); }
if (process.env.CARV) { // the car at rest on the grid, seen from places given in its own frame
  await ev('__apx.frames(40); 1');
  if (process.env.PRE) await ev(process.env.PRE + '; 1'); // something to run in the page first, for example PRE='__apx.paint(null)'
  for (const [n, v] of process.env.CARV.split(';').entries()) {
    const [f, l, u] = v.split(',').map(Number);
    await ev(`(() => { const c = __apx.car, cam = __apx.camera, sh = Math.sin(c.h), ch = Math.cos(c.h);
      if (!document.getElementById('noHud')) { const st = document.createElement('style'); st.id = 'noHud'; st.textContent = '#hud,#lights{display:none!important}'; document.head.append(st); }
      cam.position.set(c.x + sh * ${f} + ch * ${l}, c.y + ${u}, c.z + ch * ${f} - sh * ${l}); cam.lookAt(c.x + sh * 0.2, c.y + 0.25, c.z + ch * 0.2); cam.updateMatrixWorld();
      __apx.S.world.follow(c.x, c.y, c.z); __apx.composer.render(0); __apx.composer.render(0); return 1; })()`);
    await shot(`${CAR}-car${n}.jpg`); console.log('car view', n, v);
  }
  if (process.env.CARONLY) { console.log('errors', JSON.stringify(errs.slice(0, 3))); ws.close(); chrome.kill(); process.exit(0); }
}
for (let k = 0; k < 80 && await ev('__apx.state') !== 'drive'; k++) await ev('__apx.frames(30); 1');
await ev('__apx.auto(true); 1');
let now = 0;
for (const at of TIMES) {
  while (now < at) { const n = Math.min(30, Math.round((at - now) * 60)); await ev(`__apx.frames(${n}); 1`); now += n / 60; }
  await ev('__apx.frames(1); 1');
  const name = `${CIRCUIT}-t${String(at).padStart(3, '0')}.jpg`; await shot(name);
  console.log(name, await ev("(() => { const c = __apx.car; return Math.round(c.vx * 3.6) + ' km/h, ' + Math.round(c.s) + ' m round the lap'; })()"));
}
if (process.env.RUN) for (let k = 0; k < 4; k++) { await ev('__apx.frames(1); 1'); await shot(`${CIRCUIT}-run${k}.png`, 'png'); }
// the free camera: P(metres round the lap, metres to the left, metres up) is a place in the world
const free = (from, to) => ev(`(() => { const T = __apx.S.T, P = (m, o, y) => { const j = ((Math.round(m / T.ds) % T.N) + T.N) % T.N; return [T.x[j] + T.nx[j] * o, T.y[j] + y, T.z[j] + T.nz[j] * o]; }, c = __apx.camera;
  if (!document.getElementById('noHud')) { const st = document.createElement('style'); st.id = 'noHud'; st.textContent = '#hud{display:none!important}'; document.head.append(st); }
  c.position.set(...P(${from})); c.lookAt(...P(${to})); c.updateMatrixWorld(); const t = P(${to}); __apx.S.world.follow(t[0], t[1], t[2]); __apx.composer.render(0); __apx.composer.render(0); return 1; })()`);
// straight down, north up: PLAN='x,z,size;...' = the middle in the game's x, z and the width of ground shown, in metres
if (process.env.PLAN) for (const [n, v] of process.env.PLAN.split(';').entries()) {
  const [x, z, size] = v.split(',').map(Number);
  await ev(`(() => { const c = __apx.camera, far = c.far, fov = c.fov, up = c.up.clone(), aspect = c.aspect, h = 1500, sc = __apx.S.world.scene, fog = sc.fog;
    if (!document.getElementById('noPlan')) { const st = document.createElement('style'); st.id = 'noPlan'; st.textContent = '#hud,#s-boot{display:none!important}'; document.head.append(st); }
    sc.fog = null;
    const near = c.near; c.near = h - 200; c.far = h + 400; c.fov = 2 * Math.atan(${size} / 2 / Math.max(1, aspect) / h) * 180 / Math.PI; c.updateProjectionMatrix(); c.up.set(0, 0, -1);
    c.position.set(${x}, h, ${z}); c.lookAt(${x}, 0, ${z}); c.updateMatrixWorld(); __apx.S.world.follow(${x}, 0, ${z}); __apx.composer.render(0); __apx.composer.render(0);
    sc.fog = fog; c.near = near; c.far = far; c.fov = fov; c.up.copy(up); c.updateProjectionMatrix(); return 1; })()`);
  await shot(`${CIRCUIT}-plan${n}.jpg`); console.log('plan', n, v);
}
if (process.env.VIEWS) for (const [n, v] of process.env.VIEWS.split(';').entries()) { const a = v.split(',').map(Number); await free(a.slice(0, 3).join(','), a.slice(3).join(',')); await shot(`${CIRCUIT}-view${n}.jpg`); console.log('view', n, v); }
if (process.env.TOP) for (const m of process.env.TOP.split(',').map(Number)) { await free(`${m - 90}, 30, 95`, `${m + 40}, 0, 0`); await shot(`${CIRCUIT}-top${m}.jpg`); console.log('from above at', m); }
if (process.env.PROBE) console.log('car set down 6 m beyond the left edge at 760 m, wheels are on:', await ev(`(() => { __apx.auto(false); const S = __apx.S; S.tc.place(760, S.T.halfW + 6); __apx.frames(20); return S.tc.sim.simu.wheel.map(w => w.trkPos.seg ? w.trkPos.seg.name : '?').join(',') + ' | off-road wheels ' + S.car.grassWheels + ' | dirt sound ' + S.car.off; })()`));
if (process.env.COVER) console.log('on or over the road:', JSON.stringify(await ev('__apx.covered()')).slice(0, 600));
const cost = await ev(`(() => { const R = __apx.renderer, gl = R.getContext(); R.info.autoReset = false; R.info.reset(); __apx.frames(1); const i = { calls: R.info.render.calls, tris: R.info.render.triangles, tex: R.info.memory.textures, geo: R.info.memory.geometries }; R.info.autoReset = true;
  gl.finish(); const t0 = performance.now(); __apx.frames(90); gl.finish(); i.ms = +((performance.now() - t0) / 90).toFixed(2); i.px = R.domElement.width + 'x' + R.domElement.height; return i; })()`);
console.log('one frame:', JSON.stringify(cost), '| errors', JSON.stringify(errs.slice(0, 3)));
ws.close(); chrome.kill(); process.exit(0);
