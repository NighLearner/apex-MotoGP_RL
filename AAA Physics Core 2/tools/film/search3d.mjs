// The film about the lap search (tools/circuits/lap-search.mjs), made in the game itself on Harbor Ring. 35 seconds,
// 1920 x 1080, 60 frames a second, JPEG frames; labels and captions are drawn by the page over the picture.
//   node tools/film/search3d.mjs <outDir> <cache folder>
//     the cache folder holds: the stages' traces (snap-*.trace.json, from TRACE=<snapshot> node tools/circuits/lap-search.mjs harbor),
//     final.trace.json (the plan the game's Pro car drives) and duel.json (from tools/film/search-film-data.mjs)
//   STAGES=0,900,2700,8370,52290: which stages are shown.   AT=3.5: one frame at that second, to <outDir>/sample.jpg.
//   PROBE=1: every 30th frame (a quick look through the whole film).   FROM=12 TO=18: only that part.   BASE=http://localhost:5394/
// The parts (seconds of film):
//    0 - 12  the stages of the search, all driven at once from the same moment: see-through cars, the last one real
//   12 - 18  the first corner from above, each stage's path drawn on the road
//   18 - 27  a recorded one-on-one: the AI of that afternoon moving over for the player, then today's against the same drive
//   27 - 35  the finished lap, and the two lap times
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const E = process.env, OUT = resolve(process.argv[2] || 'search3d-out'), CACHE = resolve(process.argv[3] || 'tools/circuits/cache/film-harbor'), BASE = E.BASE || 'http://localhost:5394/', PORT = 9743, PROF = '/tmp/browser-gp-search3d-chrome';
const LEN = 35, FROM = +(E.FROM || 0), TO = +(E.TO || LEN), AT = E.AT !== undefined ? +E.AT : null, PROBE = !!E.PROBE, DIR = `${OUT}/${PROBE ? 'probe' : 'frames'}`;
const STAGES = (E.STAGES || '0,900,2700,8370,52290').split(',').map(Number), read = f => JSON.parse(readFileSync(`${CACHE}/${f}`, 'utf8'));
const stages = STAGES.map(n => read(`snap-${String(n).padStart(6, '0')}.trace.json`)), final = read('final.trace.json'), duel = read('duel.json');
const ME_BEST = +(E.ME_BEST || 52.98), TABLE = (E.TABLE || '0:54.81,300:53.95,900:52.77,2700:50.16,8370:46.66,30000:46.12,52290:46.12').split(',').map(x => x.split(':').map(Number)); // the counter's best lap at each number of tries
const CAPS = [[0.2, 3.3, 'i told claude “it is very easy to beat”'], [3.6, 7.3, 'no neural network. just 52,000 laps.'], [12.2, 14.9, 'the game’s physics runs 250x faster with no browser'], [15.1, 17.9, 'change the lap a little. keep it if it’s faster.'], [18.3, 22.6, 'it was letting me pass'], [23.0, 26.8, 'fixed. same drive, new AI.']];
mkdirSync(OUT, { recursive: true }); if (AT === null) { rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true }); } rmSync(PROF, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, '--use-angle=metal', '--hide-scrollbars', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());
await sleep(2500);
let t; for (let i = 0; i < 60 && !t; i++) { try { t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json(); } catch { await sleep(500); } }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) { errs.push(r.result.exceptionDetails.exception?.description || 'error in ' + expr.slice(0, 80)); return undefined; } return r.result?.result?.value; };
const until = async (expr, secs, what) => { for (let i = 0; i < secs * 5; i++) { if (await ev(expr)) return; await sleep(200); } console.log(JSON.stringify(errs)); throw new Error('timed out waiting for ' + what); };
await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
await cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{ let s = 2654435761 >>> 0; Math.random = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; try { localStorage.setItem('apex.set.rivals', '1'); localStorage.setItem('apex.set.level', '"hard"'); localStorage.setItem('apex.set.ghost', 'false'); localStorage.setItem('apex.set.line', 'false'); } catch {} }` });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nolineup&nopodium&nodaily&circuit=harbor&car=ferrari&pr=1.5' });
await until(`window.__apx && __apx.state === 'title' && __apx.S && document.getElementById('s-title').classList.contains('on')`, 240, 'the game to load');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(500);
await ev(`document.getElementById('toSetup').click(); 1`); await sleep(700); await ev(`document.getElementById('startRace').click(); 1`);
await until(`['intro', 'grid', 'drive'].includes(__apx.state) && !!(__apx.S.rivals && __apx.S.rivals.list[0].view)`, 120, 'the race to load');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); __apx.frames(30); 1`);

// ── the kit, inside the page ──
const slim = tr => ({ lap: tr.lap, tries: tr.tries, hz: tr.hz, poses: tr.poses });
await ev(`window.TR = ${JSON.stringify(stages.map(slim))}; window.FIN = ${JSON.stringify(slim(final))}; window.DUEL = ${JSON.stringify(duel)}; window.CAPS = ${JSON.stringify(CAPS)}; window.TABLE = ${JSON.stringify(TABLE)}; window.ME_BEST = ${ME_BEST}; 1`);
const ready = await ev(`(async () => {
  const url = performance.getEntriesByType('resource').map(e => e.name).find(n => /deps\\/three\\.js/.test(n)); if (!url) return 'three.js not found among the loaded files';
  const THREE = await import(url), S = __apx.S, T = S.T, N = T.N, L = T.len, scene = S.world.scene, cam = __apx.camera, V = (x, y, z) => new THREE.Vector3(x, y, z);
  const lens = __apx.composer.passes[1]; if (lens && lens.uniforms && lens.uniforms.amt) lens.uniforms.amt.value = 0; // no speed blur: the camera is not the car's
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), sm = (t, a, b) => { const u = clamp((t - a) / (b - a)); return u * u * (3 - 2 * u); }, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  // everything the game draws over its picture goes; the film's own words come in its place
  const canvas = __apx.renderer.domElement; for (const el of document.body.children) if (el !== canvas && !el.contains(canvas)) el.style.display = 'none';
  const css = document.createElement('style'); css.textContent = '#film{position:fixed;inset:0;z-index:99;pointer-events:none;font-family:Archivo,sans-serif;color:#fff;font-stretch:100%}#film .fxtag{position:absolute;transform:translate(-50%,-100%);text-align:center;white-space:nowrap;text-shadow:0 2px 10px rgba(0,0,0,.8)}#film .fxtag b{display:block;font-weight:800;font-size:26px;letter-spacing:.01em;line-height:1.05}#film .fxtag i{display:block;font-style:normal;font-weight:700;font-size:18px;opacity:.97;font-variant-numeric:tabular-nums}#film .fxtag s{display:block;width:2px;margin:4px auto 0;background:currentColor;opacity:.8}#film .fxcap{position:absolute;left:54px;bottom:48px;font-weight:700;font-size:36px;letter-spacing:-.01em;text-shadow:0 3px 18px rgba(0,0,0,.85);max-width:1000px;line-height:1.12}#film .fxcount{position:absolute;right:46px;top:36px;text-align:right;text-shadow:0 2px 12px rgba(0,0,0,.85);font-variant-numeric:tabular-nums}#film .fxcount b{display:block;font-weight:800;font-size:46px;line-height:1}#film .fxcount i{display:block;font-style:normal;font-weight:600;font-size:16px;opacity:.85;margin-top:2px}#film .fxcount em{display:block;font-style:normal;font-weight:800;font-size:32px;margin-top:10px;color:#7dffb0}#film .fxend{position:absolute;left:54px;bottom:44px;text-shadow:0 3px 20px rgba(0,0,0,.9);font-variant-numeric:tabular-nums}#film .fxend div{font-weight:800;font-size:62px;line-height:1.08;letter-spacing:-.01em}#film .fxend div span{display:inline-block;width:230px;font-size:34px;font-weight:700;opacity:.9;letter-spacing:0}#film .fxend p{margin:14px 0 0;font-weight:800;font-size:44px;color:#7dffb0}';
  document.head.appendChild(css); const film = document.createElement('div'); film.id = 'film'; document.body.appendChild(film);
  const mk = cls => { const d = document.createElement('div'); d.className = cls; film.appendChild(d); return d; }, cap = mk('fxcap'), count = mk('fxcount'), end = mk('fxend');
  const fmt = s => Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0'), COL = ['#ff4d5e', '#ff9a3d', '#ffd84a', '#63e6ff', '#ffffff'];
  // the two real cars: the AI's (the opponent of the recorded race) and the player's
  const rv = S.rivals.list[0], AI = { view: rv.view, car: Object.create(rv.car), rot: 0 }, ME = { view: __apx.view, car: Object.create(S.car), rot: 0 }, ride = __apx.view.root.position.y - T.y[S.car.idx];
  const real = (c, p, dt) => { c.rot += p.v * dt / 0.33; Object.assign(c.car, { x: p.x, z: p.z, y: p.y, h: p.h, roll: 0, pitch: 0, vx: p.v, vy: 0, ax: 0, ay: 0, delta: p.delta || 0, idx: p.idx, wrot: [c.rot, c.rot, c.rot, c.rot], wsteer: [p.delta || 0, p.delta || 0, 0, 0], wz: [0, 0, 0, 0] }); c.view.update(c.car, T, Math.max(dt, 1 / 60)); c.view.root.visible = true; };
  // a see-through copy of the car in one colour, with its edges drawn
  const hologram = (root, color) => {
    const g = root.clone(true); g.traverse(m => { if (/^(driver|helmet|ground-shade)/.test(m.name)) m.visible = false; });
    const fill = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.17, depthWrite: false, blending: THREE.AdditiveBlending }), wire = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.32, depthWrite: false, wireframe: true, blending: THREE.AdditiveBlending });
    const extra = []; g.traverse(m => { if (m.isMesh && m.visible) { m.material = fill; m.castShadow = false; m.receiveShadow = false; extra.push([m, new THREE.Mesh(m.geometry, wire)]); } }); for (const [m, w] of extra) m.add(w);
    g.visible = false; scene.add(g); return g;
  };
  // a place on the road: s metres round the lap (any number), d metres to the left of its middle
  const road = (s, d) => { const f = (((s % L) + L) % L) / T.ds, i = Math.floor(f) % N, j = (i + 1) % N, u = f - Math.floor(f); return { x: (T.x[i] + T.nx[i] * d) * (1 - u) + (T.x[j] + T.nx[j] * d) * u, z: (T.z[i] + T.nz[i] * d) * (1 - u) + (T.z[j] + T.nz[j] * d) * u, y: T.y[i] * (1 - u) + T.y[j] * u + ride, th: T.th[i] + wrap(T.th[j] - T.th[i]) * u, idx: i }; };
  // where a stage's car is at a moment of its lap: between two of its recorded places
  const at = (tr, time) => { const f = clamp(time * tr.hz, 0, tr.poses.length - 1.001), i = Math.floor(f), u = f - i, a = tr.poses[i], b = tr.poses[i + 1], dh = wrap(b[2] - a[2]), s = a[4] + (((b[4] - a[4]) % L + L * 1.5) % L - L * 0.5) * u, idx = ((Math.round(s / T.ds) % N) + N) % N;
    return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, h: a[2] + dh * u, v: a[3] + (b[3] - a[3]) * u, idx, y: T.y[idx] + ride, s, delta: Math.atan(3.5 * dh * tr.hz / Math.max(a[3], 5)) }; };
  // a car of the recorded race at a moment: rows of [time, distance, d, speed, ...]
  const row = (a, time) => { let lo = 0, hi = a.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m][0] <= time) lo = m; else hi = m; } const p = a[lo], q = a[hi], u = clamp((time - p[0]) / Math.max(1e-6, q[0] - p[0])); return p.map((x, k) => x + (q[k] - x) * u); };
  const raced = (a, time, yawCol) => { const p = row(a, time), q = row(a, time + 0.12), o = row(a, time - 0.12), w = road(p[1], p[2]), yaw = yawCol ? p[yawCol] : Math.atan2((q[2] - o[2]) / 0.24, Math.max(p[3], 5)); return { x: w.x, z: w.z, y: w.y, h: w.th + yaw, v: p[3], idx: w.idx, s: p[1], d: p[2], row: p }; };
  const stageCars = TR.map((tr, k) => { const last = k === TR.length - 1, col = last ? '#ffffff' : COL[Math.min(COL.length - 2, Math.round(k * (COL.length - 2) / Math.max(1, TR.length - 2)))]; return { tr, last, col, holo: last ? null : hologram(rv.view.root, new THREE.Color(col)) }; });
  // each stage's path through the first corner, as a strip of its colour lying on the road
  const strips = stageCars.map(c => { const pts = c.tr.poses.filter(p => p[4] > 470 && p[4] < 1180), pos = new Float32Array(pts.length * 6), idx = [];
    pts.forEach((p, i) => { const nx = Math.cos(p[2]), nz = -Math.sin(p[2]), w = c.last ? 0.36 : 0.26, y = T.y[((Math.round(p[4] / T.ds) % N) + N) % N] + 0.07 + 0.01 * stageCars.indexOf(c); pos.set([p[0] + nx * w, y, p[1] + nz * w, p[0] - nx * w, y, p[1] - nz * w], i * 6); if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c.col, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 })); m.frustumCulled = false; m.renderOrder = 3; m.visible = false; scene.add(m); return m; });
  const shoot = (pos, look, fov) => { cam.position.copy(pos); cam.fov = fov || 40; cam.updateProjectionMatrix(); cam.lookAt(look); cam.updateMatrixWorld(); S.world.follow(look.x, look.y, look.z); __apx.composer.render(1 / 60); };
  // the labels over the cars: asked for by name every frame; those not asked for are hidden; ones that would lie over each other are stacked
  const tags = new Map(); let used = new Set(), taken = [];
  const tagsBegin = () => { used = new Set(); taken = []; };
  const tag = (name, p, html, col, lift = 1.5) => { let el = tags.get(name); if (!el) { el = document.createElement('div'); el.className = 'fxtag'; film.appendChild(el); tags.set(name, el); } used.add(name);
    const q = V(p.x, p.y + lift, p.z).project(cam), x = (q.x + 1) / 2 * innerWidth, y0 = (1 - q.y) / 2 * innerHeight; let y = y0; for (let pass = 0; pass < 6; pass++) for (const o of taken) if (Math.abs(o[0] - x) < 128 && Math.abs(o[1] - y) < 56) y = o[1] - 58; taken.push([x, y]);
    el.style.display = q.z < 1 && x > -80 && x < innerWidth + 80 && y > 40 ? '' : 'none'; el.style.color = col; el.style.left = x.toFixed(1) + 'px'; el.style.top = y.toFixed(1) + 'px'; if (el.dataset.h !== html) { el.innerHTML = html + '<s></s>'; el.dataset.h = html; } el.lastChild.style.height = (14 + y0 - y).toFixed(0) + 'px'; };
  const tagsEnd = () => { for (const [name, el] of tags) if (!used.has(name)) el.style.display = 'none'; };
  const hideAll = () => { for (const c of stageCars) if (c.holo) c.holo.visible = false; for (const m of strips) m.visible = false; AI.view.root.visible = false; ME.view.root.visible = false; count.style.display = 'none'; end.style.display = 'none'; };
  const F = h => V(Math.sin(h), 0, Math.cos(h)), LEFT = h => V(Math.cos(h), 0, -Math.sin(h)), P = p => V(p.x, p.y, p.z);
  let prev = null;
  window.K = { THREE, S, T, V, clamp, sm, fmt, AI, ME, real, at, raced, road, stageCars, strips, shoot, tagsBegin, tag, tagsEnd, hideAll, F, LEFT, P, cap, count, end, dt: time => { const d = prev === null ? 1 / 60 : clamp(time - prev, 0, 0.1); prev = time; return d; } };
  return 'ok';
})()`);
if (ready !== 'ok') { console.log('kit:', ready, JSON.stringify(errs)); process.exit(1); }

await ev(`window.FILM = (t) => { const { V, clamp, sm, fmt, AI, ME, real, at, raced, road, stageCars, strips, shoot, tagsBegin, tag, tagsEnd, hideAll, F, LEFT, P, cap, count, end } = K, dt = K.dt(t); hideAll(); tagsBegin(); let info = '';
  const kmh = v => Math.round(v * 3.6), place = (ps) => stageCars.forEach((c, k) => { const p = ps[k]; if (c.last) real(AI, p, dt); else { c.holo.visible = true; c.holo.position.set(p.x, p.y, p.z); c.holo.rotation.set(0, p.h, 0); c.holo.updateMatrixWorld(true); } });
  const names = (ps) => stageCars.forEach((c, k) => tag('s' + k, ps[k], '<b>try ' + c.tr.tries.toLocaleString('en-US') + '</b><i>' + fmt(c.tr.lap) + '</i>', c.col));
  if (t < 12) {
    // the stages, from 5.5 s into their laps: four camera places, cut between
    const lapT = 5.5 + t, ps = stageCars.map(c => at(c.tr, lapT)), lead = ps[ps.length - 1], tail = ps[0], mid = ps[Math.min(2, ps.length - 1)]; place(ps);
    if (t < 3.4) { const p = P(tail).addScaledVector(F(tail.h), -6.4).addScaledVector(LEFT(tail.h), 1.7).setY(tail.y + 1.55 + 0.5 * sm(t, 0, 3.4)); shoot(p, P(lead).lerp(P(tail), 0.45).setY(lead.y + 0.7), 54); }
    else if (t < 7.4) { const p = P(lead).addScaledVector(F(lead.h), 12.5 - 0.9 * (t - 3.4)).addScaledVector(LEFT(lead.h), 2.6 - 1.2 * sm(t, 3.4, 7.4)).setY(lead.y + 1.25); shoot(p, P(lead).lerp(P(mid), 0.3).setY(lead.y + 0.6), 36); }
    else if (t < 9.0) { // from one place beside the road, turning to each car as it goes by
      if (!window.PAN) { const l0 = at(stageCars[stageCars.length - 1].tr, 5.5 + 7.4), w = road(l0.s + 46, -(K.T.halfW + 4.2)); window.PAN = V(w.x, w.y + 0.75, w.z); }
      let sum = V(0, 0, 0), tot = 0; for (const q of ps) { const k = Math.exp(-Math.hypot(q.x - PAN.x, q.z - PAN.z) / 20) + 1e-6; sum.addScaledVector(P(q), k); tot += k; } sum.multiplyScalar(1 / tot); shoot(PAN, sum.setY(sum.y + 0.4), 46); }
    else { const p = P(lead).addScaledVector(F(lead.h), 15).addScaledVector(LEFT(lead.h), 5.5).setY(lead.y + 8.5); shoot(p, P(lead).lerp(P(mid), 0.35).setY(lead.y + 0.3), 42); }
    names(ps);
    if (t >= 3.4) { count.style.display = ''; const tries = Math.round(TABLE[TABLE.length - 1][0] * Math.pow(clamp((t - 3.4) / 7.8), 2.4)); let lap = TABLE[0][1]; for (const r of TABLE) if (r[0] <= tries) lap = r[1]; count.innerHTML = '<b>' + tries.toLocaleString('en-US') + '</b><i>laps tried</i><em>' + fmt(lap) + '</em><i>best lap</i>'; }
    info = 'gap ' + Math.round(Math.hypot(lead.x - tail.x, lead.z - tail.z)) + ' m';
  } else if (t < 18) {
    // the first corner from above, each stage's path drawn on the road, the cars coming through
    const u = t - 12, lapT = 6.6 + u * 0.95, ps = stageCars.map(c => at(c.tr, lapT)), lead = ps[ps.length - 1]; place(ps); strips.forEach((m, k) => { m.visible = true; m.material.opacity = (k === strips.length - 1 ? 1 : 0.85) * sm(u, 0, 0.5); });
    const a = road(745 + 45 * sm(u, 0, 6), -2), c = road(700, 0), p = V(c.x, c.y, c.z).addScaledVector(LEFT(c.th), 17 - 3 * sm(u, 0, 6)).addScaledVector(F(c.th), -30 + 12 * sm(u, 0, 6)).setY(c.y + 13 - 2.5 * sm(u, 0, 6)); shoot(p, V(a.x, a.y, a.z), 44);
    names(ps); info = 'lead at ' + Math.round(lead.s) + ' m';
  } else if (t < 27) {
    // the recorded one-on-one: first as it happened, then the same drive against today's AI
    const first = t < 22.8, rt = first ? 10.3 + (t - 18) : 10.7 + (t - 22.8), me = raced(DUEL.him, rt, 4), ai = raced(first ? DUEL.aiOld : DUEL.aiNew, rt, first ? 0 : 4); me.delta = me.row[5]; real(ME, me, dt); real(AI, ai, dt);
    const back = me.s < ai.s ? me : ai, front = me.s < ai.s ? ai : me, a = P(me).lerp(P(ai), 0.5), gap = Math.hypot(me.x - ai.x, me.z - ai.z), p = P(back).addScaledVector(F(back.h), -7.2 - gap * 0.22).addScaledVector(LEFT(back.h), 1.9).setY(back.y + 3.5 + gap * 0.1); shoot(p, a.clone().lerp(P(front), 0.25).setY(a.y + 0.4), 48);
    const off = first ? Math.abs(ai.row[4]) : 0;
    tag('ai', ai, '<b>' + (first ? 'AI' : 'new AI') + '</b><i>' + kmh(ai.v) + ' km/h</i>' + (off >= 1 ? '<i>' + off.toFixed(0) + ' m off its line</i>' : ''), first ? (ai.v < 70 ? '#ff4d5e' : '#ffd84a') : '#7dffb0'); tag('me', me, '<b>me</b><i>' + kmh(me.v) + ' km/h</i>', '#ffffff');
    info = (first ? 'old' : 'new') + ' AI ' + kmh(ai.v) + ', me ' + kmh(me.v) + ', AI ahead ' + (ai.s - me.s).toFixed(1) + ' m';
  } else {
    // the finished lap: behind the car, a low look from the front, behind again for the two lap times
    const u = t - 27, p = at(FIN, 30.6 + u), f = F(p.h), l = LEFT(p.h); real(AI, p, dt);
    if (u < 3.4) shoot(P(p).addScaledVector(f, -6.2).addScaledVector(l, 0.9 - 1.8 * sm(u, 0, 3.4)).setY(p.y + 1.6), P(p).addScaledVector(f, 7).setY(p.y + 0.8), 62);
    else if (u < 5.9) shoot(P(p).addScaledVector(f, 9.5 - 1.6 * (u - 3.4)).addScaledVector(l, -3.1).setY(p.y + 0.75), P(p).setY(p.y + 0.55), 40);
    else shoot(P(p).addScaledVector(f, -7.4).addScaledVector(l, -2.2).setY(p.y + 2.0), P(p).addScaledVector(f, 6).setY(p.y + 0.9), 56);
    if (u < 5.9) tag('fin', p, '<b>' + kmh(p.v) + ' km/h</b>', '#ffffff');
    else { end.style.display = ''; end.style.opacity = sm(u, 5.9, 6.2).toFixed(2); end.innerHTML = '<div><span>AI</span>' + fmt(FIN.lap) + '</div><div><span>my best</span>' + fmt(ME_BEST) + '</div><p>can you beat it?</p>'; }
    info = 'final ' + kmh(p.v) + ' km/h at ' + Math.round(p.s) + ' m';
  }
  tagsEnd(); const c = CAPS.find(x => t >= x[0] && t < x[1]); cap.textContent = c ? c[2] : ''; cap.style.opacity = c ? Math.min(1, (t - c[0]) / 0.2, (c[1] - t) / 0.2).toFixed(2) : 0;
  return info; }; 1`);
await ev(`document.fonts && document.fonts.ready.then(() => 1)`);
const snap = async file => { const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 94 }); writeFileSync(file, Buffer.from(r.result.data, 'base64')); };
if (AT !== null) {
  await ev(`FILM(${Math.max(0, AT - 1 / 60).toFixed(4)}); 1`); const info = await ev(`FILM(${AT.toFixed(4)})`); await sleep(300); await snap(`${OUT}/sample.jpg`);
  console.log('sample at', AT, 's:', info, errs.length ? 'ERRORS ' + JSON.stringify(errs.slice(0, 3)) : '', '->', `${OUT}/sample.jpg`);
} else {
  const n0 = Math.round(FROM * 60), n1 = Math.round(TO * 60), step = PROBE ? 30 : 1; let shot = 0;
  for (let n = n0; n < n1; n += step) { if (PROBE && n > n0) await ev(`FILM(${((n - 1) / 60).toFixed(4)}); 1`); const info = await ev(`FILM(${(n / 60).toFixed(4)})`); if (info === undefined) { console.log('frame', n, 'failed', JSON.stringify(errs.slice(-2))); break; } if (PROBE || n % 300 === 0) console.log((n / 60).toFixed(1) + ' s: ' + info); await snap(`${DIR}/f${String(shot++).padStart(4, '0')}.jpg`); }
  console.log(shot, 'frames in', DIR, errs.length ? 'ERRORS ' + JSON.stringify(errs.slice(0, 3)) : '');
}
ws.close(); chrome.kill(); process.exit(0);
