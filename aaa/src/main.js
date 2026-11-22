import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HARBOR, buildTrack, speedProfile, wrapPi } from './track.js';
import { CAR, kDown, newCar, placeCar, stepCar, autoDrive } from './car.js';
import { buildWorld } from './world.js';
import { loadCar } from './carview.js';
import * as audio from './audio.js';

const $ = id => document.getElementById(id), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const Q = new URLSearchParams(location.search);
const fmt = t => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3); };

// ── renderer and picture finishing ──
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.78;
const camera = new THREE.PerspectiveCamera(55, 1, 0.15, 9000);
const T = buildTrack(HARBOR);
const [world, view] = await Promise.all([buildWorld(renderer, T), loadCar()]);
world.scene.add(view.root);

const PR = Math.min(devicePixelRatio, +Q.get('pr') || 1.5);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(world.scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.7, 1.0); composer.addPass(bloom);
const lens = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, amt: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float amt; varying vec2 vUv;
    void main(){ vec2 c = vUv - vec2(0.5, 0.56); float r2 = dot(c, c); vec3 col = vec3(0.0); float w = amt * smoothstep(0.03, 0.4, r2) * 0.16;
      for (int i = 0; i < 10; i++) col += texture2D(tDiffuse, vUv - c * w * float(i) / 9.0).rgb;
      col *= 0.1 * (1.0 - r2 * 0.6); gl_FragColor = vec4(col, 1.0); }`
});
composer.addPass(lens); composer.addPass(new OutputPass());
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(PR); renderer.setSize(w, h, false); composer.setPixelRatio(PR); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

// ── state ──
const car = newCar(); placeCar(car, T, T.len - 26, 2.2);
const prof = speedProfile(T, CAR.mu, kDown, 100);
let driving = false, auto = Q.has('auto'), camMode = 0, soundOn = true, raceT = 0, lapStart = -1, best = 0, lastLap = 0;
const inp = { thr: 0, brk: 0, steer: 0 }, keys = {};
addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return; keys[e.code] = true;
  if (!driving) { if (e.code === 'Enter' || e.code === 'Space') $('go').click(); return; }
  if (e.code === 'KeyC') camMode = (camMode + 1) % 2;
  if (e.code === 'KeyM') { soundOn = !soundOn; audio.setOn(soundOn); }
  if (e.code === 'KeyR') { const s = car.s; placeCar(car, T, s, 0); }
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
let kSteer = 0;
function readInput(dt) {
  let thr = keys.ArrowUp || keys.KeyW ? 1 : 0, brk = keys.ArrowDown || keys.KeyS || keys.Space ? 1 : 0;
  const st = (keys.ArrowLeft || keys.KeyA ? 1 : 0) - (keys.ArrowRight || keys.KeyD ? 1 : 0);
  const sp = Math.abs(car.vx); // keys are all-or-nothing, so feed the steering in more gently the faster the car goes
  const rate = st === 0 ? 5.5 : Math.sign(st) !== Math.sign(kSteer) && kSteer !== 0 ? 8 : 3.0 / (1 + sp / 38);
  kSteer += clamp(st - kSteer, -rate * dt, rate * dt);
  let steer = kSteer;
  const pad = navigator.getGamepads ? [...navigator.getGamepads()].find(p => p) : null;
  if (pad) {
    const b = pad.buttons, ax = pad.axes[0] || 0;
    if (b[7] && b[7].value > 0.03) thr = Math.max(thr, b[7].value);
    if (b[6] && b[6].value > 0.03) brk = Math.max(brk, b[6].value);
    if (Math.abs(ax) > 0.06) steer = -Math.sign(ax) * Math.pow((Math.abs(ax) - 0.06) / 0.94, 1.4);
  }
  inp.thr = thr; inp.brk = brk; inp.steer = steer;
}

// ── camera ──
const cam = { h: car.h, dist: 6.4, fov: 55, pos: new THREE.Vector3(), look: new THREE.Vector3(), t: 0 };
function updateCamera(dt, snap) {
  const sp = Math.hypot(car.vx, car.vy), s01 = clamp(sp / 95, 0, 1);
  cam.t += dt;
  if (!driving) { // slow walk around the parked car
    const a = cam.t * 0.16 + 2.4, r = 6.6;
    camera.position.set(car.x + Math.sin(car.h + a) * r, car.y + 1.25 + Math.sin(cam.t * 0.11) * 0.35, car.z + Math.cos(car.h + a) * r);
    camera.lookAt(car.x, car.y + 0.55, car.z); camera.fov = 36; camera.updateProjectionMatrix(); return;
  }
  const drift = sp > 6 ? Math.atan2(car.vy, Math.abs(car.vx)) : 0;
  const wantH = car.h + drift * 0.55, k = snap ? 1 : Math.min(1, dt * (camMode ? 40 : 5.5));
  cam.h += wrapPi(wantH - cam.h) * k;
  const fx = Math.sin(cam.h), fz = Math.cos(cam.h);
  const shake = (s01 * s01 * 0.035 + (car.kerb ? 0.03 : 0) + (car.off ? 0.06 * Math.min(1, sp / 20) : 0) + car.hit * 0.25);
  const jx = (Math.sin(cam.t * 71) + Math.sin(cam.t * 113)) * 0.5 * shake, jy = (Math.sin(cam.t * 89) + Math.sin(cam.t * 131)) * 0.5 * shake;
  let fov;
  if (camMode === 0) {
    cam.dist += (6.4 + clamp(car.ax, -45, 16) * 0.022 + s01 * 0.9 - cam.dist) * Math.min(1, dt * 4);
    const slopeLift = T.slope[car.idx] * Math.cos(wrapPi(car.h - T.th[car.idx])) * cam.dist;
    camera.position.set(car.x - fx * cam.dist + fz * jx, car.y + 1.75 - slopeLift * 0.6 + jy, car.z - fz * cam.dist - fx * jx);
    cam.look.set(car.x + fx * 6, car.y + 0.9 + slopeLift, car.z + fz * 6);
    fov = 54 + s01 * 20;
  } else {
    const hx = Math.sin(car.h), hz = Math.cos(car.h);
    camera.position.set(car.x + hx * 0.6 + jx * hz * 0.4, car.y + 0.86 + jy * 0.4, car.z + hz * 0.6 - jx * hx * 0.4);
    cam.look.set(car.x + fx * 40, car.y + 0.5 + T.slope[car.idx] * 40, car.z + fz * 40);
    fov = 68 + s01 * 14;
  }
  camera.lookAt(cam.look);
  cam.fov += (fov - cam.fov) * (snap ? 1 : Math.min(1, dt * 3));
  if (Math.abs(camera.fov - cam.fov) > 0.02) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
  lens.uniforms.amt.value = clamp((sp - 35) / 60, 0, 1) * (camMode ? 0.55 : 1);
}

// ── loop ──
const H = 1 / 240; let acc = 0, last = performance.now(), hudT = 0, frames = 0, fpsT = last, fps = 0;
function sim(dt) {
  raceT += dt;
  if (auto) autoDrive(car, T, prof, inp, 0.93); else readInput(dt);
  stepCar(car, inp, dt, T);
  if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) {
    if (lapStart >= 0) {
      lastLap = raceT - lapStart; const first = !best, pb = first || lastLap < best; if (pb) best = lastLap;
      say(first ? 'lap_first' : pb ? 'pb' : 'slow', true);
    } else say('push');
    lapStart = raceT;
  }
}
// team radio: what the engineer says, and when
let capT = 0, offT = -99, hitT = -99, wasOff = false;
function say(prefix, urgent) {
  const r = audio.radio(prefix, urgent); if (!r) return;
  $('radio').textContent = '“' + r.text + '”'; $('radio').classList.add('on'); capT = performance.now() + r.seconds * 1000 + 600;
}
function radioWatch(now) {
  if (car.hit > 0.55 && raceT - hitT > 12) { hitT = raceT; offT = raceT; say('hit', true); }
  else if (car.off && !wasOff && Math.abs(car.vx) > 20 && raceT - offT > 15) { offT = raceT; say('off'); }
  wasOff = car.off;
  if (capT && now > capT) { $('radio').classList.remove('on'); capT = 0; }
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  frames++; if (now - fpsT > 1000) { fps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now; }
  if (driving) { acc += dt; let n = 0; while (acc >= H && n++ < 14) { sim(H); acc -= H; } if (acc > H) acc = 0; }
  view.update(car, T, dt); updateCamera(dt); world.follow(car.x, car.y, car.z);
  if (driving) { audio.update(car, dt); hud(now); radioWatch(now); }
  composer.render(dt);
}
function hud(now) {
  const sp = Math.hypot(car.vx, car.vy);
  $('speed').firstElementChild.textContent = Math.round(sp * 3.6);
  $('revs').firstElementChild.style.width = clamp((car.rpm - 4000) / 8500, 0, 1) * 100 + '%';
  $('revs').classList.toggle('hot', car.rpm > 11300);
  if (now - hudT < 80) return; hudT = now;
  $('gear').textContent = car.vx < -0.5 ? 'R' : sp < 0.5 ? 'N' : car.gear;
  $('lapT').textContent = lapStart >= 0 ? fmt(raceT - lapStart) : '0:00.000';
  $('bestT').textContent = best ? fmt(best) : '–';
}
$('load').classList.add('hidden'); $('go').classList.remove('hidden');
$('go').onclick = () => {
  driving = true; cam.h = car.h; updateCamera(0, true);
  $('start').classList.add('hidden'); $('hud').classList.remove('hidden');
  if (!Q.has('mute')) { audio.start(); setTimeout(() => say('start'), 1500); } setTimeout(() => $('help').style.opacity = 0, 12000);
};
renderer.setAnimationLoop(frame);

// test hooks: drive it from the console, or step it exactly when the tab is hidden
window.__apx = { car, T, cam, camera, world, renderer, get fps() { return fps; }, get best() { return best; }, get last() { return lastLap; },
  auto(v) { auto = v; }, key(code, down) { keys[code] = down; },
  advance(n) { for (let i = 0; i < n; i++) sim(H); view.update(car, T, n * H); updateCamera(n * H, true); world.follow(car.x, car.y, car.z); composer.render(0.016); } };
if (Q.has('auto')) $('go').click();
