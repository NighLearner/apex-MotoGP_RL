// What each graphics step (STEPS in src/main.js) costs: a hidden Chrome on this Mac's graphics chip drives Monza with
// ten AI cars, and the frame rate is taken at every step in turn, round after round, so each step sees the same stretch.
//   node tools/checks/gfx-cost.mjs        BASE=http://localhost:5391/  SIZE=3840,2160 (a big window makes the chip the limit)  DPR=1  ROUNDS=4
//   RACE=1: a race against ten AI cars from the menus (their physics runs on the processor)   CPU=4: the processor slowed four times
import { spawn } from 'node:child_process'; import { rmSync } from 'node:fs'; import { tmpdir } from 'node:os';
const BASE = process.env.BASE || 'http://localhost:5391/', SIZE = process.env.SIZE || '3840,2160', DPR = process.env.DPR || '1', ROUNDS = +(process.env.ROUNDS || 4), port = 9473;
const sleep = ms => new Promise(r => setTimeout(r, ms)), prof = `${tmpdir()}/apex-gfx-cost`; rmSync(prof, { recursive: true, force: true });
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--use-angle=metal', '--disable-frame-rate-limit', '--disable-gpu-vsync', `--window-size=${SIZE}`, `--force-device-scale-factor=${DPR}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
await cmd('Runtime.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Page.navigate', { url: 'about:blank' }); await sleep(300);
await cmd('Page.navigate', { url: `${BASE}?mute&nostats&notutor&circuit=monza` });
await sleep(1500); await ev(`localStorage.setItem('apex.set.gfx', JSON.stringify('low')); 1`); // no stepping by itself while measuring
await cmd('Page.navigate', { url: `${BASE}?mute&nostats&notutor&circuit=monza` });
for (let i = 0; i < 900 && !(await ev(`!!(window.__apx && window.__apx.state === 'title')`)); i++) await sleep(200);
const RACE = !!process.env.RACE, CPU = +(process.env.CPU || 1);
if (RACE) {
  await ev(`localStorage.setItem('apex.set.rivals', '10'); document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(400);
  await ev(`document.getElementById('toSetup').click(); 1`); await sleep(400); await ev(`document.getElementById('startRace').click(); 1`);
  for (let i = 0; i < 900 && !(await ev(`__apx.state === 'grid' || __apx.state === 'drive'`)); i++) { await ev(`__apx.press && __apx.press('Enter'); 1`).catch(() => {}); await sleep(300); }
}
if (CPU > 1) await cmd('Emulation.setCPUThrottlingRate', { rate: CPU });
const res = await ev(`(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms)), n = __apx.quality.steps.length;
  if (!${RACE}) __apx.startGrid(); await sleep(800); __apx.auto(true); __apx.lightsOut(); await sleep(5000);
  const count = ms => new Promise(r => { let k = 0; const t0 = performance.now(), f = () => { k++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else r(k * 1000 / (performance.now() - t0)); }; requestAnimationFrame(f); });
  const got = Array.from({ length: n }, () => []);
  for (let r = 0; r < ${ROUNDS}; r++) for (let s = 0; s < n; s++) { __apx.step(s); await sleep(400); got[s].push(await count(1200)); }
  const cv = __apx.renderer.domElement;
  return { window: innerWidth + 'x' + innerHeight, steps: __apx.quality.steps.map((st, s) => ({ ...st, fps: Math.round(got[s].reduce((a, b) => a + b, 0) / got[s].length), lowest: Math.round(Math.min(...got[s])) })), kmh: Math.round(__apx.car.vx * 3.6), rivals: __apx.S.rivals ? __apx.S.rivals.list.length : 0 };
})()`);
console.log(JSON.stringify({ window: res.window, kmh: res.kmh, rivals: res.rivals }));
if (process.env.DRAWS) { // draw calls and triangles in one frame at each step (shadow pass included)
  console.log('DRAWS', JSON.stringify(await ev(`(async () => { const out = []; const r = __apx.renderer; r.info.autoReset = false; for (let s = 0; s < __apx.quality.steps.length; s++) { __apx.step(s); await new Promise(f => setTimeout(f, 300)); r.info.reset(); await new Promise(f => requestAnimationFrame(f)); out.push({ step: s, draws: r.info.render.calls, triangles: r.info.render.triangles }); } r.info.autoReset = true; return out; })()`)));
}
if (process.env.CARS) { // how many meshes each car is drawn with, and how far each AI car is from the player
  console.log('CARS', JSON.stringify(await ev(`(() => { const meshes = o => { let n = 0; o.traverse(m => { if (m.isMesh && m.visible) n++; }); return n; }, c = __apx.car, R = __apx.S.rivals;
    return { player: meshes(__apx.view.root), rivals: R.list.map(r => ({ meshes: r.view ? meshes(r.view.root) : null, metres: Math.round(Math.hypot(r.car.x - c.x, r.car.z - c.z)) })) }; })()`)));
}
if (process.env.METRICS) { // the browser's own counters over 4 s: layouts, style recalculations and where the time went
  await cmd('Performance.enable'); const get = async () => Object.fromEntries((await cmd('Performance.getMetrics')).result.metrics.map(m => [m.name, m.value]));
  const a = await get(); await sleep(4000); const b = await get(), d = k => +(b[k] - a[k]).toFixed(3);
  console.log('METRICS over 4 s', JSON.stringify({ frames: d('Frames'), layouts: d('LayoutCount'), styleRecalcs: d('RecalcStyleCount'), layoutS: d('LayoutDuration'), styleS: d('RecalcStyleDuration'), scriptS: d('ScriptDuration'), taskS: d('TaskDuration') }));
}
if (process.env.PROFILE) { // PROFILE=6: where the processor's time goes at that step, by function (self time)
  await ev(`__apx.step(${+process.env.PROFILE}); 1`); await sleep(800);
  await cmd('Profiler.enable'); await cmd('Profiler.setSamplingInterval', { interval: 200 }); await cmd('Profiler.start'); await sleep(4000);
  const { result: { profile: P } } = await cmd('Profiler.stop'), self = new Map(), dt = P.timeDeltas, byId = new Map(P.nodes.map(n => [n.id, n]));
  const hits = new Map(); P.samples.forEach((sid, k) => hits.set(sid, (hits.get(sid) || 0) + (dt[k] || 0)));
  let all = 0; for (const [nid, us] of hits) { const n = byId.get(nid), f = n.callFrame, key = (f.functionName || '(anon)') + ' ' + f.url.replace(/^.*\//, '').replace(/\?.*$/, '') + ':' + (f.lineNumber + 1); self.set(key, (self.get(key) || 0) + us); all += us; }
  console.log('PROFILE (share of time, self)'); for (const [k, us] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log((100 * us / all).toFixed(1).padStart(5) + '%', k);
}
for (const [i, s] of res.steps.entries()) console.log(String(i).padStart(2), `pr ${s.pr} aa ${s.aa} shadow ${s.shadow} trees-shadow ${s.treeShadow} far ${s.far}`.padEnd(62), String(s.fps).padStart(5), 'fps  (lowest', s.lowest + ')');
process.exit(0);
