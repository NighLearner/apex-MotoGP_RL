// The 3D shots of the "how multiplayer works" film, made in the game itself: real cars, see-through "hologram" cars
// (what a browser knows of the other players), light pulses for the reports between them. Free camera, no on-screen
// display; 1920 x 1080, 30 frames a second, written as JPEG frames with a list of screen points for the labels.
//   node tools/film/mp3d.mjs <outDir> <shot>        shot: one (three cars, each real in its own browser), two (reports),
//                                                    three (straight to each other), road (a 0.1 s old report is 8 m behind;
//                                                    the browser carries the car on), touch (bumping a stand-in)
//   PROBE=1: every 10th frame, to look through a take.   BASE=http://localhost:5391/ (the dev server; three.js is taken from it)
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const OUT = resolve(process.argv[2] || 'mp3d-out'), SHOT = process.argv[3] || 'one', PROBE = !!process.env.PROBE, BASE = process.env.BASE || 'http://localhost:5391/', PORT = 9741, PROF = '/tmp/browser-gp-mp3d-chrome';
const LEN = { one: 5.8, two: 5.5, three: 6.5, road: 12.5, touch: 5.4 }[SHOT], CIRCUIT = SHOT === 'road' ? 'oval' : 'monza', DIR = `${OUT}/${SHOT}${PROBE ? '-probe' : ''}`;
rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true }); rmSync(PROF, { recursive: true, force: true });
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
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{ let s = 2654435761 >>> 0; Math.random = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; try { localStorage.setItem('apex.set.rivals', '${SHOT === 'road' ? 0 : 5}'); } catch {} }` });
await cmd('Page.navigate', { url: BASE + `?mute&nostats&notutor&nolineup&nopodium&circuit=${CIRCUIT}&car=mercedes&pr=1.5` });
await until(`window.__apx && __apx.state === 'title' && __apx.S && document.getElementById('s-title').classList.contains('on')`, 240, 'the game to load');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(500);
await ev(`document.getElementById('toSetup').click(); 1`); await sleep(700); await ev(`document.getElementById('startRace').click(); 1`);
await until(`['intro', 'grid'].includes(__apx.state)`, 120, 'the race to load');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); __apx.frames(30); 1`);
if (SHOT === 'road') { // away, and up to speed: the oval is flat out all the way round
  await ev('__apx.auto(true); 1');
  for (let k = 0; k < 900 && (await ev(`document.querySelectorAll('#lights .on').length`)) < 5; k++) await ev('__apx.frames(1); 1');
  await ev('__apx.frames(38); __apx.lightsOut(); 1'); for (let k = 0; k < 13; k++) await ev('__apx.frames(120); 1'); // 26 s of driving
}

// ── the kit, inside the page ──
const ready = await ev(`(async () => {
  const url = performance.getEntriesByType('resource').map(e => e.name).find(n => /deps\\/three\\.js/.test(n)); if (!url) return 'three.js not found among the loaded files';
  const THREE = await import(url), S = __apx.S, scene = S.world.scene, cam = __apx.camera, V = (x, y, z) => new THREE.Vector3(x, y, z);
  const lens = __apx.composer.passes[1]; if (lens && lens.uniforms && lens.uniforms.amt) lens.uniforms.amt.value = 0; // no speed blur: the camera is not the car's
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), sm = (t, a, b) => { const u = clamp((t - a) / (b - a)); return u * u * (3 - 2 * u); };
  // a see-through copy of a car in one colour, with its edges drawn. The rigged driver is left out (a copy of him stays with the real car).
  const hologram = (root, color) => {
    const g = root.clone(true); g.traverse(m => { if (/^(driver|helmet|ground-shade)/.test(m.name)) m.visible = false; });
    const fill = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }), wire = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, wireframe: true, blending: THREE.AdditiveBlending });
    const extra = []; g.traverse(m => { if (m.isMesh && m.visible) { m.material = fill; m.castShadow = false; m.receiveShadow = false; const w = new THREE.Mesh(m.geometry, wire); extra.push([m, w]); } }); for (const [m, w] of extra) m.add(w);
    g.userData = { fill, wire }; scene.add(g); return g;
  };
  const glow = (g, k) => { g.userData.fill.opacity = 0.1 * k; g.userData.wire.opacity = 0.2 * k; g.visible = k > 0.01; };
  // a real car that can be "built" from tail to nose: its materials get a cutting plane of their own
  const buildable = root => { const plane = new THREE.Plane(V(0, 0, -1), 1e6); root.traverse(m => { if (!m.isMesh) return; const one = x => { const c = x.clone(); c.onBeforeCompile = x.onBeforeCompile; if (x.customProgramCacheKey) c.customProgramCacheKey = x.customProgramCacheKey; c.clippingPlanes = [plane]; c.clipShadows = true; return c; }; m.material = Array.isArray(m.material) ? m.material.map(one) : one(m.material); }); return plane; };
  const place = (root, p, h) => { root.position.copy(p); root.rotation.set(0, h, 0); root.updateMatrixWorld(true); };
  // pulses: small bright balls, kept in a pool
  const ballG = new THREE.SphereGeometry(0.2, 12, 10), pool = [];
  const balls = { n: 0, start() { this.n = 0; }, put(p, color, a = 1) { let b = pool[this.n]; if (!b) { b = new THREE.Mesh(ballG, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); scene.add(b); pool.push(b); } b.material.color.set(color); b.material.opacity = a; b.position.copy(p); b.scale.setScalar(0.6 + 0.9 * a); b.visible = true; this.n++; }, end() { for (let k = this.n; k < pool.length; k++) pool[k].visible = false; } };
  const arc = (a, b, lift, u) => V(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u + lift * 4 * u * (1 - u), a.z + (b.z - a.z) * u);
  const stream = (t, a, b, lift, color, o = {}) => { const every = o.every || 0.1, speed = o.speed || 0.7, from = o.from || 0, to = o.to == null ? 1e9 : o.to; for (let k = Math.max(0, Math.floor((t - speed - from) / every)); k <= (t - from) / every; k++) { const born = from + k * every; if (born > to) continue; const u = (t - born) / speed; if (u < 0 || u > 1) continue; balls.put(arc(a, b, lift, u), color, Math.sin(u * Math.PI) ** 0.5 * (o.a == null ? 1 : o.a)); } };
  const line = (color) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(31 * 3), 3)); const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false })); l.frustumCulled = false; scene.add(l); return l; };
  const setLine = (l, a, b, lift, opacity) => { const p = l.geometry.attributes.position; for (let i = 0; i <= 30; i++) { const q = arc(a, b, lift, i / 30); p.setXYZ(i, q.x, q.y, q.z); } p.needsUpdate = true; l.material.opacity = opacity; l.visible = opacity > 0.005; };
  // the camera on a path of keys [time, [along, across, up], [look along, across, up]] in the stage's own frame
  const path = (keys, time, O, f, r) => { let i = 0; while (i < keys.length - 2 && time > keys[i + 1][0]) i++; const a = keys[i], b = keys[i + 1], p = keys[Math.max(0, i - 1)], n = keys[Math.min(keys.length - 1, i + 2)], d = b[0] - a[0], u = clamp((time - a[0]) / d), h = [2 * u ** 3 - 3 * u ** 2 + 1, u ** 3 - 2 * u ** 2 + u, -2 * u ** 3 + 3 * u ** 2, u ** 3 - u ** 2];
    const mix = k => [0, 1, 2].map(c => h[0] * a[k][c] + h[1] * (b[k][c] - p[k][c]) / Math.max(1e-6, b[0] - p[0]) * d + h[2] * b[k][c] + h[3] * (n[k][c] - a[k][c]) / Math.max(1e-6, n[0] - a[0]) * d);
    const W = v => O.clone().addScaledVector(f, v[0]).addScaledVector(r, v[1]).setY(O.y + v[2]); return [W(mix(1)), W(mix(2))]; };
  const shoot = (pos, look, fov) => { cam.position.copy(pos); cam.fov = fov || 40; cam.updateProjectionMatrix(); cam.lookAt(look); cam.updateMatrixWorld(); S.world.follow(look.x, look.y, look.z); __apx.composer.render(1 / 30); return __apx.renderer.domElement.toDataURL('image/jpeg', ${PROBE ? 0.8 : 0.93}); };
  const screen = p => { const q = p.clone().project(cam); return [+((q.x + 1) / 2).toFixed(4), +((1 - q.y) / 2).toFixed(4), q.z < 1 ? 1 : 0]; };
  const scan = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.15), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); scan.visible = false; scene.add(scan);
  const rim = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(2.3, 1.15)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true })); scan.add(rim);
  const edge = (p, h, a) => { scan.visible = a > 0.01; scan.material.opacity = 0.22 * a; rim.material.opacity = a; if (p) { scan.position.copy(p); scan.position.y += 0.6; scan.rotation.set(0, h, 0); } };
  window.K = { THREE, S, scene, cam, V, clamp, sm, hologram, glow, buildable, place, balls, stream, arc, line, setLine, path, shoot, screen, edge };
  return 'ok';
})()`);
if (ready !== 'ok') { console.log('kit:', ready, JSON.stringify(errs)); process.exit(1); }

// ── the stage: three players' cars on the Monza start straight (ZACKY's Mercedes, PRISMO's Ferrari, Gourav_Dev's Red Bull) ──
const stage = `(() => {
  const { S, V, hologram, buildable, place } = K, car = S.car, f = V(Math.sin(car.h), 0, Math.cos(car.h)), r = V(f.z, 0, -f.x), O = __apx.view.root.position.clone().addScaledVector(f, 70);
  const get = id => S.rivals.list.find(x => x.id === id), roots = [__apx.view.root, get('ferrari').view.root, get('red-bull-racing').view.root];
  for (const x of S.rivals.list) if (!roots.includes(x.view.root)) x.view.root.visible = false;
  const spots = [[-1.6, -3.3], [1.8, 0], [-3.4, 3.3]].map(([a, c]) => O.clone().addScaledVector(f, a).addScaledVector(r, c)), COL = [0x27f4d2, 0xff2a48, 0x4f8dff];
  const cars = roots.map((root, i) => { place(root, spots[i], car.h); return { root, p: spots[i], plane: buildable(root), holo: hologram(root, COL[i]), col: COL[i] }; });
  for (const c of cars) place(c.holo, c.p, car.h);
  window.ST = { O, f, r, h: car.h, cars, COL };
  return 'ok';
})()`;
// how each car shows at a moment: real (0..1 built from tail to nose) and its hologram's strength
const SHOW = `const show = (c, built, holo) => { const { f } = ST, s = -3.2 + 6.6 * built, d = f.dot(c.p) + s; c.plane.normal.copy(f).negate(); c.plane.constant = built >= 1 ? 1e6 : built <= 0 ? -1e6 : d; c.root.visible = built > 0; K.glow(c.holo, holo); return c.p.clone().addScaledVector(f, s); };`;

const SHOTS = {
  // each browser: its own car real, built from tail to nose; the other two only holograms. ZACKY's, then PRISMO's, then Gourav_Dev's.
  one: `(t) => { ${SHOW} const { cars, O, f, r } = ST, { sm, balls } = K; balls.start();
    const who = t < 2.1 ? 0 : t < 3.9 ? 1 : 2, t0 = [0.35, 2.15, 3.95][who], b = sm(t, t0, t0 + 1.05), out = { who, edge: null };
    K.edge(null, 0, 0); cars.forEach((c, i) => { const e = show(c, i === who ? b : 0, i === who ? 1 - b : 1); if (i === who && b > 0 && b < 1) K.edge(e, ST.h, Math.min(1, 6 * b, 6 * (1 - b))); });
    balls.end(); const [p, l] = K.path([[0, [11.5, -4.2, 2.6], [-0.8, -0.6, 0.5]], [2.1, [12.0, -1.6, 2.4], [-0.8, 0, 0.5]], [3.9, [12.0, 1.8, 2.4], [-1.0, 0.4, 0.5]], [5.8, [11.0, 4.2, 2.6], [-1.2, 0.8, 0.5]]], t, O, f, r);
    return { png: K.shoot(p, l, 36), pts: { car: K.screen(cars[who].p.clone().setY(cars[who].p.y + 1.5)), who } }; }`,
  // ZACKY's browser: his car reports out 30 times a second; the others' reports come in and set their holograms
  two: `(t) => { ${SHOW} const { cars, O, f, r } = ST, { V, balls, stream } = K; balls.start();
    cars.forEach((c, i) => show(c, i === 0 ? 1 : 0, i === 0 ? 0 : 0.85 + 0.35 * Math.max(0, Math.sin(t * 30))));
    const sky = O.clone().addScaledVector(f, -1).setY(O.y + 5.2), top = c => c.p.clone().setY(c.p.y + 1.0);
    stream(t, top(cars[0]), sky, 2.5, 0x27f4d2, { from: 0.5, every: 0.1, speed: 0.65 });
    stream(t, sky, top(cars[1]), 2.5, 0xff2a48, { from: 0.9, every: 0.1, speed: 0.65 }); stream(t, sky, top(cars[2]), 2.5, 0x4f8dff, { from: 1.05, every: 0.1, speed: 0.65 });
    K.edge(null, 0, 0); balls.end(); const [p, l] = K.path([[0, [11.0, 4.2, 2.6], [-1.2, 0.8, 0.5]], [2.5, [12.0, 1.5, 3.0], [-1.0, 0, 1.6]], [5.5, [12.5, -2.0, 3.2], [-1.0, 0, 1.8]]], t, O, f, r);
    return { png: K.shoot(p, l, 38), pts: {} }; }`,
  // first by way of a server above, then straight from car to car: all three real (three browsers)
  three: `(t) => { ${SHOW} const { cars, O, f, r } = ST, { V, sm, balls, stream, setLine, line, THREE, scene } = K; balls.start();
    cars.forEach(c => show(c, 1, 0));
    if (!ST.srv) { ST.srv = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.7, 1.3, 2, 3, 2), new THREE.MeshBasicMaterial({ color: 0x9aa0b4, transparent: true, wireframe: true })); scene.add(ST.srv); ST.lines = [line(0xff3a52), line(0xff3a52), line(0xff3a52)]; }
    const sp = O.clone().addScaledVector(f, -1).setY(O.y + 5.2), via = 1 - sm(t, 2.3, 3.0), top = c => c.p.clone().setY(c.p.y + 1.0);
    ST.srv.position.copy(sp); ST.srv.rotation.y = t * 0.6; ST.srv.material.opacity = 0.25 + 0.75 * via; ST.srv.visible = true;
    cars.forEach((c, i) => { stream(t, top(c), sp, 0.8, c.col, { from: 0.3, to: 2.4, every: 0.12, speed: 0.6, a: via }); stream(t, sp, top(cars[(i + 1) % 3]), 0.8, c.col, { from: 0.9, to: 2.9, every: 0.12, speed: 0.6, a: via }); });
    [[0, 1], [1, 2], [0, 2]].forEach(([i, j], k) => { const a = top(cars[i]), b = top(cars[j]), on = sm(t, 2.6 + k * 0.15, 3.3 + k * 0.15); setLine(ST.lines[k], a, b, 0.5, 0.9 * on); if (on > 0) { stream(t, a, b, 0.5, 0xffffff, { from: 3.1, every: 0.16, speed: 0.5 }); stream(t, b, a, 0.5, 0xffffff, { from: 3.18, every: 0.16, speed: 0.5 }); } });
    K.edge(null, 0, 0); balls.end(); const [p, l] = K.path([[0, [12.5, -2.0, 3.2], [-1.0, 0, 1.8]], [2.4, [13.5, 0, 3.6], [-1.0, 0, 2.0]], [4.2, [12.0, 2.0, 3.0], [-1.0, 0, 1.0]], [6.5, [10.5, 3.6, 2.5], [-1.0, 0.2, 0.7]]], t, O, f, r);
    return { png: K.shoot(p, l, 40), pts: { srv: K.screen(sp) } }; }`,
  // bumping: in ZACKY's browser his real car bumps PRISMO's stand-in; then PRISMO's browser, the other way round
  touch: `(t) => { ${SHOW} const { cars, O, f, r, h } = ST, { sm, balls, place } = K; balls.start(); cars[2].root.visible = false; K.glow(cars[2].holo, 0);
    const A = O.clone().addScaledVector(r, -1.02), B = O.clone().addScaledVector(r, 1.02), who = t < 2.7 ? 0 : 1, lt = who ? t - 2.7 : t, bump = Math.max(0, Math.sin((lt - 0.9) * Math.PI / 0.5)) * (lt > 0.9 && lt < 1.4 ? 1 : 0) + 0.5 * Math.max(0, Math.sin((lt - 1.4) * Math.PI / 0.6)) * (lt > 1.4 && lt < 2.0 ? 1 : 0), near = sm(lt, 0.2, 0.9);
    const off = (0.9 - 0.9 * near) + bump * 0.55; // the real car closes in, touches, is knocked back
    const pa = A.clone().addScaledVector(r, who === 0 ? -off : 0), pb = B.clone().addScaledVector(r, who === 1 ? off : 0);
    cars[0].p = pa; cars[1].p = pb; place(cars[0].root, pa, h + (who === 0 ? bump * 0.05 : 0)); place(cars[1].root, pb, h - (who === 1 ? bump * 0.05 : 0)); place(cars[0].holo, pa, h); place(cars[1].holo, pb, h);
    show(cars[0], who === 0 ? 1 : 0, who === 0 ? 0 : 1); show(cars[1], who === 1 ? 1 : 0, who === 1 ? 0 : 1);
    if (bump > 0.3 && lt < 1.4) for (let k = 0; k < 7; k++) balls.put(O.clone().addScaledVector(f, (k - 3) * 0.55).setY(O.y + 0.35 + 0.25 * Math.sin(k * 2.1 + lt * 40)), 0xffd338, bump);
    K.edge(null, 0, 0); balls.end(); const [p, l] = K.path([[0, [9.5, -3.6, 2.1], [0, 0, 0.5]], [2.7, [10.0, -0.8, 1.9], [0, 0, 0.5]], [5.4, [9.5, 3.4, 2.1], [0, 0, 0.5]]], t, O, f, r);
    return { png: K.shoot(p, l, 36), pts: { who, a: K.screen(pa.clone().setY(pa.y + 1.5)), b: K.screen(pb.clone().setY(pb.y + 1.5)) } }; }`,
  // at full speed: the hologram is the car's place 0.1 s ago (what the last report says); then carried on to 20 cm behind
  road: `(t) => { const { S, V, sm, hologram, glow, place } = K, car = S.car;
    __apx.frames(2); const lens = __apx.composer.passes[1]; if (lens.uniforms && lens.uniforms.amt) lens.uniforms.amt.value = 0;
    if (!window.RD) window.RD = { hist: [], holo: hologram(__apx.view.root, 0x35f6ff), s: 0 };
    const root = __apx.view.root, now = { p: root.position.clone(), h: car.h, q: root.quaternion.clone(), v: car.vx }; RD.hist.push(now); if (RD.hist.length > 12) RD.hist.shift();
    const f = V(Math.sin(car.h), 0, Math.cos(car.h)), r = V(f.z, 0, -f.x);
    const lag = 0.1 * (1 - sm(t, 4.6, 6.1)) + (0.2 / Math.max(20, car.vx)) * sm(t, 4.6, 6.1), back = lag * 30, n = RD.hist.length - 1, i0 = Math.max(0, n - Math.floor(back)), i1 = Math.max(0, i0 - 1), u = back - Math.floor(back), a = RD.hist[i0], b = RD.hist[i1];
    RD.holo.position.copy(a.p).lerp(b.p, u); RD.holo.quaternion.copy(a.q).slerp(b.q, u); RD.holo.updateMatrixWorld(true); glow(RD.holo, sm(t, 0.9, 1.3) * (1.5 - 0.8 * sm(t, 5.4, 6.4))); // dimmer once it lies over the real car, so the car shows through
    const gap = RD.holo.position.distanceTo(root.position), mid = root.position.clone().addScaledVector(f, -4.4 + 3.4 * sm(t, 6.4, 8.4));
    const side = -10.6 + 3.2 * sm(t, 6.4, 8.8), pos = mid.clone().addScaledVector(r, side).addScaledVector(f, -6.0 + 2.6 * sm(t, 6.4, 8.8)).setY(root.position.y + 2.7 - 0.6 * sm(t, 6.4, 8.8)), look = mid.clone().setY(root.position.y + 0.55);
    const png = K.shoot(pos, look, 40), g = p => K.screen(p.clone().addScaledVector(r, -1.5).setY(root.position.y + 0.05));
    return { png, pts: { real: K.screen(root.position.clone().setY(root.position.y + 1.55)), holo: K.screen(RD.holo.position.clone().setY(root.position.y + 1.55)), a: g(RD.holo.position), b: g(root.position), gap: +gap.toFixed(2), kmh: Math.round(car.vx * 3.6) } }; }`
};
if (SHOT !== 'road') { const s = await ev(stage); if (s !== 'ok') { console.log('stage:', s, JSON.stringify(errs)); process.exit(1); } }
await ev(`window.SHOT = ${SHOTS[SHOT]}; 1`);
const N = Math.round(LEN * 30), pts = [];
for (let n = 0; n < N; n++) {
  if (PROBE && n % 10 && SHOT !== 'road') continue;
  const r = await ev(`JSON.stringify(SHOT(${(n / 30).toFixed(4)}))`); if (!r) { console.log('frame', n, 'failed', JSON.stringify(errs.slice(-2))); break; }
  const o = JSON.parse(r); pts.push({ n, ...o.pts });
  if (!PROBE || n % 10 === 0) writeFileSync(`${DIR}/f${String(PROBE ? n / 10 : n).padStart(4, '0')}.jpg`, Buffer.from(o.png.split(',')[1], 'base64'));
}
writeFileSync(`${DIR}/points.json`, JSON.stringify({ shot: SHOT, fps: 30, frames: N, pts }));
console.log(SHOT, pts.length, 'frames', errs.length ? 'ERRORS ' + JSON.stringify(errs.slice(0, 3)) : '', SHOT === 'road' ? JSON.stringify(pts.filter((_, i) => i % 60 === 0).map(p => [p.n, p.gap, p.kmh])) : '');
ws.close(); chrome.kill(); process.exit(0);
