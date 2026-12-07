// Shots for the film about the lap search (tools/circuits/lap-search.mjs), made in the game itself on Harbor Ring:
// the lap as the search had it at several stages, all driven at once from the same moment at the line. The earlier
// stages are see-through cars in one colour each; the last stage is the real car. Labels and captions are drawn by the
// page over the picture. 1920 x 1080, 60 frames a second, JPEG frames.
//   node tools/film/search3d.mjs <outDir> <shot> <trace.json> [<trace.json> ...]
//     shot: gens (the stages side by side from the line; FROM=0 TO=12 seconds of it)
//     traces: written by TRACE=<snapshot> node tools/circuits/lap-search.mjs harbor, earliest stage first
//   AT=3.5: one frame at that second (a sample), written to <outDir>/sample.jpg.   BASE=http://localhost:5394/
//   CAPTIONS='[[0,4,"words"],...]': a caption from..to seconds.   COUNT=1: the counter of tries and the best lap, top right.
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
const E = process.env, OUT = resolve(process.argv[2] || 'search3d-out'), SHOT = process.argv[3] || 'gens', files = process.argv.slice(4), BASE = E.BASE || 'http://localhost:5394/', PORT = 9743, PROF = '/tmp/browser-gp-search3d-chrome';
const FROM = +(E.FROM || 0), TO = +(E.TO || 12), AT = E.AT !== undefined ? +E.AT : null, DIR = `${OUT}/${SHOT}`, CAPTIONS = E.CAPTIONS ? JSON.parse(E.CAPTIONS) : [];
if (!files.length) { console.log('give the trace files, earliest stage first'); process.exit(1); }
const traces = files.map(f => JSON.parse(readFileSync(f, 'utf8')));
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
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `{ let s = 2654435761 >>> 0; Math.random = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; try { localStorage.setItem('apex.set.rivals', '0'); localStorage.setItem('apex.set.ghost', 'false'); localStorage.setItem('apex.set.line', 'false'); } catch {} }` });
await cmd('Page.navigate', { url: BASE + '?mute&nostats&notutor&nolineup&nopodium&nodaily&circuit=harbor&car=' + (E.CAR || 'ferrari') + '&pr=1.5' });
await until(`window.__apx && __apx.state === 'title' && __apx.S && document.getElementById('s-title').classList.contains('on')`, 240, 'the game to load');
await ev(`document.getElementById('titleGo').click(); document.querySelector('#menuList [data-go=single]').click(); 1`); await sleep(500);
await ev(`document.getElementById('toSetup').click(); 1`); await sleep(700); await ev(`document.getElementById('startRace').click(); 1`);
await until(`['intro', 'grid'].includes(__apx.state)`, 120, 'the race to load');
await ev(`__apx.renderer.setAnimationLoop(null); __apx.startGrid(); __apx.frames(30); 1`);

// ── the kit, inside the page ──
await ev(`window.TR = ${JSON.stringify(traces.map(tr => ({ lap: tr.lap, tries: tr.tries, hz: tr.hz, poses: tr.poses })))}; window.CAPS = ${JSON.stringify(CAPTIONS)}; window.COUNT = ${E.COUNT ? 1 : 0}; 1`);
const ready = await ev(`(async () => {
  const url = performance.getEntriesByType('resource').map(e => e.name).find(n => /deps\\/three\\.js/.test(n)); if (!url) return 'three.js not found among the loaded files';
  const THREE = await import(url), S = __apx.S, T = S.T, scene = S.world.scene, cam = __apx.camera, V = (x, y, z) => new THREE.Vector3(x, y, z);
  const lens = __apx.composer.passes[1]; if (lens && lens.uniforms && lens.uniforms.amt) lens.uniforms.amt.value = 0; // no speed blur: the camera is not the car's
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), sm = (t, a, b) => { const u = clamp((t - a) / (b - a)); return u * u * (3 - 2 * u); };
  // everything the game draws over its picture goes; the film's own labels come in its place
  const canvas = __apx.renderer.domElement; for (const el of document.body.children) if (el !== canvas && !el.contains(canvas)) el.style.display = 'none';
  const css = document.createElement('style'); css.textContent = '#film{position:fixed;inset:0;z-index:99;pointer-events:none;font-family:Archivo,sans-serif;color:#fff;font-stretch:100%}#film .fxtag{position:absolute;transform:translate(-50%,-100%);text-align:center;white-space:nowrap;text-shadow:0 2px 10px rgba(0,0,0,.75)}#film .fxtag b{display:block;font-weight:800;font-size:21px;letter-spacing:.02em;line-height:1.05}#film .fxtag i{display:block;font-style:normal;font-weight:600;font-size:14px;opacity:.92;font-variant-numeric:tabular-nums}#film .fxtag s{display:block;width:2px;height:16px;margin:4px auto 0;background:currentColor;opacity:.8}#film .fxcap{position:absolute;left:54px;bottom:50px;font-weight:700;font-size:34px;letter-spacing:-.01em;text-shadow:0 3px 18px rgba(0,0,0,.8);max-width:900px;line-height:1.12}#film .fxcount{position:absolute;right:46px;top:38px;text-align:right;text-shadow:0 2px 12px rgba(0,0,0,.8);font-variant-numeric:tabular-nums}#film .fxcount b{display:block;font-weight:800;font-size:44px;line-height:1}#film .fxcount i{display:block;font-style:normal;font-weight:600;font-size:16px;opacity:.85;margin-top:2px}#film .fxcount em{display:block;font-style:normal;font-weight:800;font-size:30px;margin-top:10px;color:#7dffb0}';
  document.head.appendChild(css); const film = document.createElement('div'); film.id = 'film'; document.body.appendChild(film);
  // a see-through copy of the car in one colour, with its edges drawn
  const hologram = (root, color) => {
    const g = root.clone(true); g.traverse(m => { if (/^(driver|helmet|ground-shade)/.test(m.name)) m.visible = false; });
    const fill = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }), wire = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false, wireframe: true, blending: THREE.AdditiveBlending });
    const extra = []; g.traverse(m => { if (m.isMesh && m.visible) { m.material = fill; m.castShadow = false; m.receiveShadow = false; extra.push([m, new THREE.Mesh(m.geometry, wire)]); } }); for (const [m, w] of extra) m.add(w);
    scene.add(g); return g;
  };
  const N = T.N, ride = __apx.view.root.position.y - T.y[S.car.idx];
  // where a stage's car is at a moment: between two of its recorded places
  const at = (tr, time) => { const f = clamp(time * tr.hz, 0, tr.poses.length - 1.001), i = Math.floor(f), u = f - i, a = tr.poses[i], b = tr.poses[i + 1]; let dh = b[2] - a[2]; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); let s = a[4] + (((b[4] - a[4]) % T.len + T.len * 1.5) % T.len - T.len * 0.5) * u; const idx = ((Math.round(s / T.ds) % N) + N) % N;
    return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, h: a[2] + dh * u, v: a[3] + (b[3] - a[3]) * u, idx, y: T.y[idx] + ride, turn: dh * tr.hz }; };
  const fmt = s => Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0'), COL = ['#ff4d5e', '#ff9a3d', '#ffd84a', '#63e6ff', '#ffffff'];
  const cars = TR.map((tr, k) => { const last = k === TR.length - 1, col = last ? '#ffffff' : COL[Math.min(COL.length - 2, Math.round(k * (COL.length - 2) / Math.max(1, TR.length - 2)))];
    const tag = document.createElement('div'); tag.className = 'fxtag'; tag.style.color = col; tag.innerHTML = '<b>' + (tr.tries ? 'try ' + tr.tries.toLocaleString('en-US') : 'try 0') + '</b><i>' + fmt(tr.lap) + '</i><s></s>'; film.appendChild(tag);
    return { tr, last, tag, holo: last ? null : hologram(__apx.view.root, new THREE.Color(col)), wrot: 0 }; });
  const cap = document.createElement('div'); cap.className = 'fxcap'; film.appendChild(cap);
  const count = document.createElement('div'); count.className = 'fxcount'; film.appendChild(count); if (!COUNT) count.style.display = 'none';
  const screen = p => { const q = p.clone().project(cam); return [(q.x + 1) / 2 * innerWidth, (1 - q.y) / 2 * innerHeight, q.z < 1]; };
  const real = Object.create(S.car); let prevT = null;
  // every car to its place at a moment of the film; gives where each is
  const pose = time => { const dt = prevT === null ? 0 : time - prevT; prevT = time; const out = [];
    for (const c of cars) { const p = at(c.tr, time); out.push(p);
      if (c.last) { c.wrot += p.v * dt / 0.33; Object.assign(real, { x: p.x, z: p.z, y: p.y, h: p.h, roll: 0, pitch: 0, vx: p.v, vy: 0, ax: 0, ay: 0, delta: Math.atan(3.5 * p.turn / Math.max(p.v, 5)), idx: p.idx, wrot: [c.wrot, c.wrot, c.wrot, c.wrot], wsteer: [0, 0, 0, 0], wz: [0, 0, 0, 0] }); __apx.view.update(real, T, Math.max(dt, 1 / 60)); }
      else { c.holo.position.set(p.x, p.y, p.z); c.holo.rotation.set(0, p.h, 0); c.holo.updateMatrixWorld(true); } }
    return out; };
  const shoot = (pos, look, fov) => { cam.position.copy(pos); cam.fov = fov || 40; cam.updateProjectionMatrix(); cam.lookAt(look); cam.updateMatrixWorld(); S.world.follow(look.x, look.y, look.z); __apx.composer.render(1 / 60); };
  const labels = (ps, time) => { const taken = [];
    cars.forEach((c, k) => { const p = ps[k], q = screen(V(p.x, p.y + 1.55, p.z)); let y = q[1]; for (const o of taken) if (Math.abs(o[0] - q[0]) < 96 && Math.abs(o[1] - y) < 46) y = o[1] - 48; taken.push([q[0], y]); // tags of cars that lie over each other are stacked
      c.tag.style.display = q[2] && q[0] > -60 && q[0] < innerWidth + 60 ? '' : 'none'; c.tag.style.left = q[0].toFixed(1) + 'px'; c.tag.style.top = y.toFixed(1) + 'px'; c.tag.querySelector('s').style.height = (16 + q[1] - y).toFixed(0) + 'px'; });
    const c = CAPS.find(x => time >= x[0] && time < x[1]); cap.textContent = c ? c[2] : ''; cap.style.opacity = c ? Math.min(1, (time - c[0]) / 0.25, (c[1] - time) / 0.25).toFixed(2) : 0; };
  window.K = { THREE, S, T, V, clamp, sm, cars, pose, shoot, labels, count, fmt };
  return 'ok';
})()`);
if (ready !== 'ok') { console.log('kit:', ready, JSON.stringify(errs)); process.exit(1); }

const SHOTS = {
  // The stages cross the line together and the later ones pull away. The camera starts close behind them, rises and
  // drops back as they spread, always looking at the middle of the field.
  gens: `(t) => { const { V, sm, clamp, cars, pose, shoot, labels, count, fmt } = K, ps = pose(t), lead = ps[ps.length - 1], tail = ps[0];
    const f = V(Math.sin(tail.h), 0, Math.cos(tail.h)), r = V(f.z, 0, -f.x), spread = Math.hypot(lead.x - tail.x, lead.z - tail.z);
    const mid = V((lead.x * 0.6 + tail.x * 0.4), tail.y + 0.8, (lead.z * 0.6 + tail.z * 0.4));
    const back = 6.5 + spread * 0.16, up = 1.9 + spread * 0.05 + 0.5 * sm(t, 0, 3), side = 2.4 - 4.8 * sm(t, 5, 10);
    const pos = V(tail.x, tail.y, tail.z).addScaledVector(f, -back).addScaledVector(r, side).setY(tail.y + up);
    shoot(pos, mid, 50 - 6 * sm(t, 0, 4)); labels(ps, t);
    if (COUNT) { const u = clamp(t / ${TO}), first = cars[0].tr, end = cars[cars.length - 1].tr, e = Math.pow(u, 2.2), tries = Math.round(end.tries * e); let lapNow = first.lap; for (const c of cars) if (c.tr.tries <= tries) lapNow = c.tr.lap;
      count.innerHTML = '<b>' + tries.toLocaleString('en-US') + '</b><i>laps tried</i><em>' + fmt(lapNow) + '</em><i>best lap</i>'; }
    return { spread: +spread.toFixed(1), kmh: Math.round(lead.v * 3.6) }; }`
};
await ev(`window.SHOT = ${SHOTS[SHOT]}; 1`);
await ev(`document.fonts && document.fonts.ready.then(() => 1)`);
const snap = async file => { const r = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 94 }); writeFileSync(file, Buffer.from(r.result.data, 'base64')); };
if (AT !== null) {
  await ev(`SHOT(${Math.max(0, AT - 0.05).toFixed(4)}); 1`); const info = await ev(`JSON.stringify(SHOT(${AT.toFixed(4)}))`); await sleep(300); await snap(`${OUT}/sample.jpg`);
  console.log('sample at', AT, 's', info, errs.length ? 'ERRORS ' + JSON.stringify(errs.slice(0, 3)) : '', '->', `${OUT}/sample.jpg`);
} else {
  const n0 = Math.round(FROM * 60), n1 = Math.round(TO * 60); let last = '';
  for (let n = n0; n < n1; n++) { last = await ev(`JSON.stringify(SHOT(${(n / 60).toFixed(4)}))`); if (!last) { console.log('frame', n, 'failed', JSON.stringify(errs.slice(-2))); break; } await snap(`${DIR}/f${String(n - n0).padStart(4, '0')}.jpg`); }
  console.log(SHOT, n1 - n0, 'frames', last, errs.length ? 'ERRORS ' + JSON.stringify(errs.slice(0, 3)) : '');
}
ws.close(); chrome.kill(); process.exit(0);
