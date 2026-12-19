import { monzaSetup, engineSetup } from './monzaEngine.js';
import { balanced, setupXml, validSetup } from './setups.js';
import { LIBRE, TRIAL, CAR_FILE, awdXml } from './phys.js';
import * as THREE from 'three';
import { HARBOR, buildTrack, fitRunoff, gridSlot, locate, planSides, gravelTraps, wrapPi } from './track.js';
import { CAR } from './car.js';
import { buildWorld } from './world.js';
import { makeSectors, fmtSector } from './sectors.js';
import { loadCar } from './carview.js';
import { loadTorcs } from './torcsCar.js';
import { makeCameras, driveCams, CAM_NAMES } from './cameras.js';
import { makeGhost, topLaps, addLap, bestLap, fmtLap, settings, MIN_LAP } from './laps.js';
import { raceLine, makeLineView } from './raceline.js';
import { inside, keyText } from './keymap.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const Q = new URLSearchParams(location.search);
const wait = ms => new Promise(r => setTimeout(r, ms));
const LOOK2 = Q.has('look2');
const HEADLESS = Q.has('headless');
const setupEnabled = !TRIAL && !Q.has('tune');

// ── minimal WebGL renderer (no EffectComposer, no shadow maps, no tone mapping, no custom shaders) ──
let renderer = null;
if (!HEADLESS) {
  try {
    renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: false, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = false;
    renderer.toneMapping = THREE.NoToneMapping;
  } catch {
    renderer = null;
  }
}
const camera = new THREE.PerspectiveCamera(55, 1, 0.15, 9000);
function resize() {
  const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
  if (renderer) {
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    renderer.setSize(w, h, false);
  }
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
const cams = makeCameras(camera, null);

// ── teams & circuits ──
const TEAMS = ['ferrari', 'mclaren', 'mercedes', 'red-bull-racing', 'aston-martin', 'alpine', 'williams', 'racing-bulls', 'haas', 'audi', 'cadillac'];
const teamName = id => id.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ').replace('Mclaren', 'McLaren');
let teams = TEAMS.map(id => ({ id, name: teamName(id), colour: '#e8002d', driver: teamName(id) }));
const teamOf = id => teams.find(t => t.id === id) || { id, name: teamName(id), colour: '#e8002d', driver: teamName(id) };
async function loadTeams() {
  try {
    const r = await fetch('/teams.json');
    if (r.ok) teams = await r.json();
  } catch { /* fallback defaults above */ }
}

const RUNOFF = { monaco: 1.8 };
const FEATURED = ['monza', 'spa', 'silverstone', 'monaco', 'suzuka', 'interlagos', 'cota', 'zandvoort', 'imola', 'redbullring', 'bahrain', 'yasmarina'];
const circuits = [{ id: 'harbor', name: 'Harbor Ring', fullName: 'Harbor Ring test circuit', country: 'Test circuit', def: HARBOR }];
let circuitList = null;
function loadCircuitList() { return circuitList || (circuitList = loadCircuitList1()); }
async function loadCircuitList1() {
  try {
    const list = await (await fetch('/circuits/index.json')).json();
    const all = (list.circuits || list).map(c => (typeof c === 'string' ? { id: c } : c));
    const pickOf = [...FEATURED.map(id => all.find(c => c.id === id)).filter(Boolean), ...all.filter(c => !FEATURED.includes(c.id))];
    circuits.unshift(...pickOf);
    for (const c of circuits) if (RUNOFF[c.id]) c.runoff = RUNOFF[c.id];
  } catch { /* keep Harbor Ring fallback */ }
}
async function circuitDef(c) {
  if (!c.def) {
    const d = await (await fetch('/circuits/' + c.id + '.json')).json();
    Object.assign(c, d, { def: { name: d.name, width: d.width || 12, pts: d.pts } });
  }
  return c.def;
}

// ── setup, assists & options ──
const defaultSetup = LIBRE ? monzaSetup : balanced;
function activeSetup() {
  const key = LIBRE ? 'apex.setups.gp26' : 'apex.setups.v1';
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (validSetup(data?.active)) return data.active;
  } catch { /* ignore */ }
  return defaultSetup;
}

const AST_PRESET = {
  beginner: { steer: 1, brake: 3, abs: 1, tc: 1, back: 1, grass: 1 },
  standard: { steer: 1, brake: 1, abs: 1, tc: 1, back: 0, grass: 0 },
  pro: { steer: 0, brake: 0, abs: 1, tc: 1, back: 0, grass: 0 },
  simulation: { steer: 0, brake: 0, abs: 0, tc: 0, back: 0, grass: 0 }
};
const PROFICIENCY = [['beginner', 'Beginner', 1], ['standard', 'Intermediate', 1], ['pro', 'Pro', 0], ['simulation', 'Simulation', 0]];
const BRAKE_AST = [['Off', 0], ['Low', 1], ['Medium', 0.9], ['High', 0.82]];
const cleanAst = a => {
  const d = AST_PRESET.beginner, o = {};
  for (const k in d) o[k] = a && Number.isInteger(a[k]) && a[k] >= 0 && a[k] <= (k === 'brake' ? 3 : 1) ? a[k] : d[k];
  return o;
};
const KEY_SENS = [['Very slow', 0.5], ['Slow', 0.7], ['Normal', 1], ['Fast', 1.4], ['Very fast', 2]];
const STICK_SENS = [['Very gentle', 2], ['Gentle', 1.6], ['Normal', 1.25], ['Sharp', 1], ['Very sharp', 0.8]];

const opts = {
  ghost: settings.get('ghost', true),
  line: settings.get('line', true),
  ast: cleanAst(settings.get('ast', null) || AST_PRESET.beginner),
  awd: 1,
  apex: [0, 2, 4, 6, 8, 10, 12, 15].includes(settings.get('apex', 4)) ? settings.get('apex', 4) : 4,
  keySens: [0, 1, 2, 3, 4].includes(settings.get('keySens', 2)) ? settings.get('keySens', 2) : 2,
  stickSens: [0, 1, 2, 3, 4].includes(settings.get('stickSens', 2)) ? settings.get('stickSens', 2) : 2
};
cams.apex = opts.apex;
const OLDKEYS = Q.has('oldkeys');
const astNow = () => opts.ast;
const profKey = () => {
  const a = astNow();
  const p = PROFICIENCY.find(([k, , line]) => Object.keys(AST_PRESET[k]).every(x => AST_PRESET[k][x] === a[x]) && +opts.line === line);
  return p ? p[0] : 'custom';
};
const profNow = () => {
  const k = profKey();
  const p = PROFICIENCY.find(([id]) => id === k);
  return p ? p[1] : 'Custom';
};
const carId = TEAMS.includes(Q.get('car') || settings.get('car', 'ferrari')) ? (Q.get('car') || settings.get('car', 'ferrari')) : 'ferrari';

// ── session & physics initialization ──
let S = null, view = null, ghostView = null, busy = false;
let state = 'menu';
const SEC_STORE = { get: k => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };
let carText = null;
async function carXml() {
  carText = carText || await (await fetch(CAR_FILE)).text();
  return awdXml(carText);
}
async function playerCar(T, line) {
  return LIBRE ? (await import('./libreCar.js')).loadLibre(T, line) : loadTorcs(T, CAR.runoff, await carXml());
}

const applyDrive = () => { if (S && S.tc) S.tc.easyGrass(!!astNow().grass); };
const applySens = () => { if (S && S.tc) S.tc.setSens(KEY_SENS[opts.keySens][1], STICK_SENS[opts.stickSens][1]); };

async function reloadCar() {
  if (!S || busy || LIBRE) return;
  busy = true;
  try {
    const tc = await loadTorcs(S.T, CAR.runoff, await carXml());
    S.tc = tc;
    S.car = tc.car;
    applySens();
    applyDrive();
    toGrid();
  } finally { busy = false; }
}

function mapPath(T, w, h, pad) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < T.N; i++) {
    x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]);
    z0 = Math.min(z0, T.z[i]); z1 = Math.max(z1, T.z[i]);
  }
  const k = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (z1 - z0));
  const ox = (w - (x1 - x0) * k) / 2 - x0 * k, oz = (h - (z1 - z0) * k) / 2 - z0 * k;
  let d = '';
  for (let i = 0; i < T.N; i += 2) d += (i ? 'L' : 'M') + (T.x[i] * k + ox).toFixed(2) + ' ' + (T.z[i] * k + oz).toFixed(2);
  return { d: d + 'Z', k, at: (x, z) => [x * k + ox, z * k + oz] };
}

function setMap() {
  const T = S.T;
  const p = S.map.at(T.x[0], T.z[0]);
  const q = S.map.at(T.x[0] + T.nx[0] * 50, T.z[0] + T.nz[0] * 50);
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const ux = (q[0] - p[0]) / l * 7, uz = (q[1] - p[1]) / l * 7;
  for (const id of ['miniStartA', 'miniStartB']) {
    const e = $(id);
    e.setAttribute('x1', p[0] - ux); e.setAttribute('y1', p[1] - uz);
    e.setAttribute('x2', p[0] + ux); e.setAttribute('y2', p[1] + uz);
  }
}

function drawMap(car) {
  const m = S.map.at(car.x, car.z);
  const deg = car.h * 180 / Math.PI;
  $('miniCar').setAttribute('transform', `translate(${m[0].toFixed(2)} ${m[1].toFixed(2)}) rotate(${(180 - deg).toFixed(1)})`);
}

let CAMS = Object.keys(CAM_NAMES).map(id => ({ id, name: CAM_NAMES[id] })), camIdx = 0;
async function loadCars(id) {
  const t = teamOf(id);
  const col = parseInt((t.colour || '#e8002d').replace('#', ''), 16);
  const [v, g] = await Promise.all([loadCar(id, col), loadCar(id, 0x38bdf8)]);
  const mat = new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.25, wireframe: true, depthWrite: false });
  g.root.traverse(o => { if (o.isMesh) o.material = mat; });
  if (view && view !== v) view.root.removeFromParent();
  if (ghostView) {
    ghostView.root.removeFromParent();
    ghostView.root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
  view = v;
  ghostView = g;
  CAMS = driveCams(view.info);
  camIdx = Math.max(0, CAMS.findIndex(c => c.id === settings.get('camera', 'chase')));
}

async function openSession(c) {
  const def = await circuitDef(c);
  const T = fitRunoff(buildTrack(def), c.runoff || CAR.runoff);
  T.id = c.id;
  const line = raceLine(T);
  if (LOOK2) planSides(T, line, !Q.has('oldgrip'));
  else if (!Q.has('nogravel')) gravelTraps(T, line);

  const [world, tc] = await Promise.all([buildWorld(renderer, T, line), playerCar(T, line)]);
  cams.ground = world.groundAt;
  if (S) {
    S.world.scene.remove(view.root, ghostView.root);
    S.world.dispose();
  }
  const lineView = makeLineView(T, line);
  world.scene.add(view.root, ghostView.root, lineView.mesh);
  S = {
    c, T, world, tc, car: tc.car, line, lineView,
    ghost: makeGhost(c.id),
    sectors: makeSectors({ length: T.len, circuit: c.id, store: SEC_STORE }),
    map: mapPath(T, 200, 160, 12)
  };
  applySens();
  applyDrive();
  c.lengthKm = c.lengthKm || T.len / 1000;
  toGrid();
  $('miniPath').setAttribute('d', S.map.d);
  $('miniEdge').setAttribute('d', S.map.d);
  setMap();
}

function toGrid() {
  if (view) view.root.visible = true;
  const g = gridSlot(S.T, 0);
  S.lapSetup = !setupEnabled ? undefined : activeSetup();
  if (LIBRE && S.lapSetup) S.tc.tune.set(engineSetup(S.lapSetup));
  if (!LIBRE) S.tc.setSetup(S.lapSetup);
  S.tc.place(g.s, g.d);
  cams.reset(S.car);
  view.update(S.car, S.T, 0);
  ghostView.root.visible = false;
  S.world.startLights(0);
}

async function swapCircuit(c) {
  if (busy) return;
  busy = true;
  try {
    await openSession(c);
    settings.set('circuit', c.id);
    syncMenu();
  } finally { busy = false; }
}

// ── screens & simulation state machine ──
const SCREENS = ['menu', 'pause'];
function show(name) {
  state = name;
  for (const s of SCREENS) $('s-' + s).classList.toggle('on', s === name);
  $('hud').classList.toggle('hidden', name !== 'drive' && name !== 'grid' && name !== 'pause');
  $('lights').classList.toggle('hidden', name !== 'grid');
  if (name === 'menu') syncMenu();
}

let seqT = 0, lightsOn = 0, lightsOutAt = 0;
function setLights(n) {
  lightsOn = n;
  S.world.startLights(n);
  [...$('lights').children].forEach((el, q) => el.classList.toggle('on', q < n));
}

function startGrid() {
  acc = 0;
  toGrid();
  if (S.tc?.sim?.simu) S.tc.sim.simu.wake = [];
  stuckT = lostT = backT = 0;
  $('backTag').classList.add('hidden');
  seqT = 0;
  lightsOn = 0;
  lightsOutAt = 5.2 + 0.4 + Math.random() * 1.8;
  raceT = 0;
  lapStart = -1;
  lapValid = true;
  lapQ = 0;
  lastLap = 0;
  best = bestLap(S.c.id);
  camSnap = true;
  S.sectors.reset();
  drawSectors();
  setLights(0);
  $('posT').textContent = 'SOLO';
  $('lapT').textContent = '0:00.000';
  $('lastT').textContent = '–';
  $('bestT').textContent = best ? fmtLap(best) : '–';
  show('grid');
}

// ── driving, lap timing, track limits ──
const keys = {}, tin = {}, help = {};
const AUTO_LAPS = Q.has('autolaps') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
let auto = Q.has('auto');
let stuckT = 0, lostT = 0, backT = 0, raceT = 0, lapStart = -1, lapValid = true, lapQ = 0, best = 0, lastLap = 0;
let camSnap = true, toastT = 0, toastNo = 0, camToastT = 0, padBack = false, towTest = -1;

const pad = { was: [], index: -1 };
const padBtn = (pressed, value = pressed ? 1 : 0) => ({ pressed, value });
function padNow() {
  const all = navigator.getGamepads ? [...navigator.getGamepads()].filter(g => g && g.connected !== false) : [];
  const held = g => g.buttons.some(b => b.pressed);
  let p = all.find(g => g.index === pad.index);
  const busyPad = all.find(held);
  if (busyPad && !(p && held(p))) p = busyPad;
  if (!p) p = all.find(g => g.mapping === 'standard') || all[0] || null;
  if (!p) return null;
  pad.index = p.index;
  return p;
}

function input() {
  tin.assists = null;
  if (auto) {
    tin.help = null;
    return S.tc.autoInput(S.line.v, tin, 1, S.line, null);
  }
  tin.wheel = tin.steer = tin.accelAxis = tin.brakeAxis = undefined;
  tin.left = !!(keys.ArrowLeft || keys.KeyA);
  tin.right = !!(keys.ArrowRight || keys.KeyD);
  tin.accel = !!(keys.ArrowUp || keys.KeyW);
  tin.brake = !!(keys.ArrowDown || keys.KeyS || keys.Space);
  const gp = padNow();
  if (gp) {
    const b = gp.buttons, ax = gp.axes[0] || 0;
    if (Math.abs(ax) > 0.06) tin.steer = ax;
    if (b[7] && b[7].value > 0.03) tin.accelAxis = b[7].value;
    if (b[6] && b[6].value > 0.03) tin.brakeAxis = b[6].value;
  }
  const D = astNow();
  tin.assists = LIBRE && setupEnabled ? D : null;
  help.line = S.line;
  help.brake = D.brake > 0;
  help.steer = D.steer;
  help.pace = BRAKE_AST[D.brake][1] || 0.9;
  help.keys = D.steer === 1 && !OLDKEYS;
  tin.help = help.brake || D.steer ? help : null;
  if (S.tc.human) {
    S.tc.human.HCtx.ParamAbs = D.abs;
    S.tc.human.HCtx.ParamAsr = D.tc;
  }
  return tin;
}

function lapInfo() {
  const k = profKey();
  const last = S.sectors.view().last;
  return {
    setup: S.lapSetup,
    ctl: 'keys',
    lvl: k,
    drv: opts.awd ? 'awd' : 'rwd',
    s: last && last.counted ? last.sectors : undefined
  };
}

function lapDone(time) {
  lastLap = time;
  const pb = lapValid && time > MIN_LAP && (!best || time < best);
  if (lapValid) {
    addLap(S.c.id, time, lapInfo(), carId);
    if (pb) best = time;
  }
  S.ghost.finish(time, lapValid);
  $('lastT').textContent = fmtLap(time);
  $('bestT').textContent = best ? fmtLap(best) : '–';
  const el = $('lapToast');
  el.firstElementChild.textContent = fmtLap(time);
  el.lastElementChild.textContent = !lapValid
    ? (auto ? 'Auto drive lap: not counted' : 'Lap invalid: off track or reset')
    : pb ? 'New best lap' : '+' + (time - best).toFixed(3) + ' to best';
  el.className = 'on ' + (!lapValid ? 'bad' : pb ? 'best' : '');
  toastNo++;
  toastT = performance.now() + 4500;
}

function backNote(text) {
  $('backTag').textContent = text;
  $('backTag').classList.remove('hidden');
  backT = raceT + 2.2;
}

function simStep(dt) {
  const car = S.car, T = S.T;
  if (state === 'grid') {
    S.tc.step(input(), true);
    return;
  }
  raceT += dt;
  S.tc.step(input());

  if (astNow().back && !auto) {
    const slow = Math.hypot(car.vx, car.vy) < 2;
    const trying = tin.accel || tin.brake || (tin.accelAxis || 0) > 0.2 || (tin.brakeAxis || 0) > 0.2;
    lostT = car.grassWheels === 4 ? lostT + dt : 0;
    stuckT = slow && trying && raceT > 4 ? stuckT + dt : 0;
    if (stuckT > 3 || lostT > 6) {
      stuckT = lostT = 0;
      S.tc.place(S.car.s, 0);
      if (lapStart >= 0) lapValid = false;
      backNote('Back on the road');
    }
  }

  if ((car.grassWheels === 4 || (auto && !AUTO_LAPS)) && lapValid && lapStart >= 0) lapValid = false;
  if (lapStart >= 0) S.ghost.sample(raceT - lapStart, car);
  S.sectors.update(car.s, raceT, lapValid);

  const q = Math.min(3, Math.floor(4 * car.s / T.len));
  if (q === lapQ + 1) lapQ = q;
  if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0 && (lapStart < 0 || lapQ === 3)) {
    if (lapStart >= 0) {
      S.sectors.finish(raceT, lapValid);
      lapDone(raceT - lapStart);
    }
    lapStart = raceT;
    lapValid = true;
    lapQ = 0;
    S.ghost.begin();
    S.sectors.start(raceT);
  }
}

// ── HUD telemetry ──
const gp = {};
function drawGhost() {
  const elapsed = raceT - lapStart;
  const on = opts.ghost && lapStart >= 0 && S.ghost.pose(elapsed, gp);
  ghostView.root.visible = !!on;
  $('miniGhost').style.display = on ? '' : 'none';
  if (!on) return;
  ghostView.root.position.set(gp.x, gp.y, gp.z);
  ghostView.root.rotation.set(gp.pitch, gp.h, gp.roll);
  ghostView.rig.position.z = view.rig.position.z;
  const m = S.map.at(gp.x, gp.z);
  $('miniGhost').setAttribute('cx', m[0]);
  $('miniGhost').setAttribute('cy', m[1]);
}

function drawSectors() {
  const v = S.sectors.view(), el = $('secs').children;
  for (let i = 0; i < 3; i++) {
    const s = v.sectors[i], e = el[i];
    const cls = s.live ? 'live' : (s.time == null ? '' : s.state === 'none' ? '' : s.state);
    const txt = s.live ? 'S' + (i + 1) + ' ' + Math.max(0, v.running).toFixed(1) : s.time == null ? 'S' + (i + 1) : fmtSector(s.time);
    if (e.className !== cls) e.className = cls;
    if (e.textContent !== txt) e.textContent = txt;
  }
  const g = $('lapGap'), showGap = v.gap != null && v.counts && Math.abs(v.best - best) < 0.002;
  g.textContent = showGap ? (v.gap < 0 ? '-' : '+') + Math.abs(v.gap).toFixed(2) : '';
  g.className = v.gap < 0 ? 'down' : 'up';
  const o = v.optimal == null || (best && v.optimal > best + 0.0005) ? '–' : fmtLap(v.optimal);
  if ($('optT').textContent !== o) $('optT').textContent = o;
  const p = showGap && v.predicted != null ? fmtLap(v.predicted).slice(0, -1) : '–';
  if ($('predT').textContent !== p) $('predT').textContent = p;
}

let hudT = 0;
function hud(now) {
  const car = S.car, sp = Math.hypot(car.vx, car.vy);
  $('speed').firstElementChild.textContent = Math.round(sp * 3.6);
  $('rpmT').textContent = Math.round((car.rpmReal || 0) / 10) * 10;
  const f = clamp((car.rpm - 4000) / 8500, 0, 1);
  $('revs').firstElementChild.style.width = f * 100 + '%';
  $('revs').classList.toggle('hot', car.rpm > 11300);
  $('gear').textContent = String(car.gear < 0 ? 'R' : car.gear === 0 ? 'N' : car.gear);
  $('brkBar').style.width = (clamp(car.brk || 0, 0, 1) * 100).toFixed(0) + '%';
  $('thrBar').style.width = (clamp(car.thr || 0, 0, 1) * 100).toFixed(0) + '%';
  $('autoTag').classList.toggle('hidden', !auto);
  const air = S.tc.sim.simu.towK;
  $('towTag').classList.toggle('hidden', !(towTest >= 0 ? towTest > 0.12 : (state === 'drive' && car.vx > 15 && air < 0.95)));
  drawMap(car);
  if (now - hudT < 80) return;
  hudT = now;
  $('simCoords').textContent = `s=${car.s.toFixed(1)}m  d=${car.d.toFixed(2)}m  off=${car.grassWheels}`;
  if (lapStart >= 0) { $('lapT').textContent = fmtLap(raceT - lapStart); drawSectors(); }
  if (toastT && now > toastT) { $('lapToast').className = ''; toastT = 0; }
  if (backT && raceT > backT) { $('backTag').classList.add('hidden'); backT = 0; }
  if (camToastT && now > camToastT) { $('camName').classList.remove('on'); camToastT = 0; }
}

// ── fixed-timestep simulation loop ──
const H = 0.002, MAXN = 34;
let acc = 0, last = performance.now(), frames = 0, fpsT = last, fps = 0, showFps = Q.has('fps');
let R = null;
function between(car, a, out) {
  const p = car.prev;
  let dh = car.h - p.h;
  dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  out.x = p.x + (car.x - p.x) * a;
  out.y = p.y + (car.y - p.y) * a;
  out.z = p.z + (car.z - p.z) * a;
  out.h = p.h + dh * a;
  out.roll = p.roll + (car.roll - p.roll) * a;
  out.pitch = p.pitch + (car.pitch - p.pitch) * a;
  return out;
}
function renderCar(car, a) {
  if (!R || Object.getPrototypeOf(R) !== car) R = Object.create(car);
  return between(car, a, R);
}

function nextCamera() {
  camIdx = (camIdx + 1) % CAMS.length;
  settings.set('camera', CAMS[camIdx].id);
  $('camName').textContent = CAMS[camIdx].name;
  $('camName').classList.add('on');
  camToastT = performance.now() + 1400;
  camSnap = true;
}

function pollPad() {
  const p = padNow();
  if (!p) return;
  const down = i => !!(p.buttons[i] && p.buttons[i].pressed);
  const hit = i => down(i) && !pad.was[i];
  if (state === 'drive' || state === 'grid') {
    if (hit(9)) key('Escape');
    if (hit(3)) key('KeyC');
    if (hit(2)) key('KeyL');
    if (hit(8)) key('KeyR');
    padBack = down(11);
  }
  for (let i = 0; i < p.buttons.length; i++) pad.was[i] = down(i);
}

function frame(now) {
  pollPad();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  frames++;
  if (now - fpsT > 1000) {
    fps = frames * 1000 / (now - fpsT);
    frames = 0;
    fpsT = now;
    if (showFps) $('fps').textContent = Math.round(fps) + ' fps';
  }
  if (!S) return;
  let car = S.car;
  if (state === 'grid' || state === 'drive') {
    if (state === 'grid') {
      seqT += dt;
      const n = Math.min(5, Math.floor(seqT - 0.2));
      if (seqT < lightsOutAt && n > lightsOn) setLights(n);
      if (seqT >= lightsOutAt) { setLights(0); state = 'drive'; show('drive'); }
    }
    acc += dt;
    let n = 0;
    while (acc >= H && n++ < MAXN) { simStep(H); acc -= H; }
    if (acc > H) acc = 0;

    car = renderCar(car, acc / H);
    view.update(car, S.T, dt);
    drawGhost();
    S.lineView.update(S.car, opts.line);
    if (state === 'grid' && seqT < 2.2) {
      cams.grid(car, S.T, seqT / 2.2);
    } else if (state === 'drive' && (keys.KeyQ || padBack)) {
      cams.back(car, S.T, dt);
      camSnap = true;
    } else {
      cams.drive(CAMS[camIdx], car, S.T, view, dt, camSnap || (state === 'grid' && seqT < 2.3));
      camSnap = false;
    }
    hud(now);
  } else {
    cams.orbit(car, dt, 0);
  }
  if (renderer) renderer.render(S.world.scene, camera);
}

// ── keyboard & UI controls ──
function key(code, e) {
  if (state === 'drive' || state === 'grid') {
    if (e) keys[code] = true;
    if (code === 'KeyC') nextCamera();
    if (code === 'KeyL') { opts.line = !opts.line; settings.set('line', opts.line); }
    if (code === 'KeyP') auto = !auto;
    if (code === 'KeyF') { showFps = !showFps; $('fps').textContent = ''; }
    if (code === 'KeyR' && state === 'drive') {
      S.tc.place(S.car.s, 0);
      if (lapStart >= 0) lapValid = false;
      backNote('Reset to track');
    }
    if (code === 'Escape') {
      for (const k in keys) keys[k] = false;
      show('pause');
    }
    return;
  }
  if (state === 'pause' && code === 'Escape') {
    last = performance.now();
    show('drive');
  } else if (state === 'menu' && code === 'Enter') {
    e && e.preventDefault();
    $('startRace').click();
  }
}

addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    if (state === 'drive' || state === 'grid') e.preventDefault();
  }
  if (e.repeat && (state === 'drive' || state === 'grid')) return;
  let code = e.code;
  if (state === 'drive' || state === 'grid') {
    const c = inside(code);
    if (!c) return;
    code = c;
  }
  key(code, e);
});
addEventListener('keyup', e => {
  const c = inside(e.code);
  if (c) keys[c] = false;
});
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

function syncMenu() {
  $('physBadge').textContent = LIBRE ? 'Physics: LibreCorsa LC26' : 'Physics: TORCS simuv2';
  if (S) $('sessionInfo').textContent = `${S.c.fullName || S.c.name} · ${S.c.lengthKm.toFixed(3)} km · Fixed step ${H * 1000} ms (500 Hz) · Solo Car`;
  $('selCircuit').value = S ? S.c.id : 'monza';
  $('selProf').value = profKey();
  $('selAwd').value = '1';
  $('selAwd').disabled = true;
  $('chkLine').checked = !!opts.line;
  $('chkGhost').checked = !!opts.ghost;
  $('chkSteer').checked = !!opts.ast.steer;
  $('chkBrake').checked = !!opts.ast.brake;
  $('chkAbs').checked = !!opts.ast.abs;
  $('chkTc').checked = !!opts.ast.tc;
  $('chkGrass').checked = !!opts.ast.grass;
}

$('selCircuit').onchange = async e => {
  const c = circuits.find(x => x.id === e.target.value);
  if (c) await swapCircuit(c);
};
$('selProf').onchange = e => {
  const k = e.target.value;
  if (!AST_PRESET[k]) return;
  const p = PROFICIENCY.find(([id]) => id === k);
  opts.ast = { ...AST_PRESET[k] };
  opts.line = !!p[2];
  settings.set('ast', opts.ast);
  settings.set('line', opts.line);
  applyDrive();
  syncMenu();
};
$('chkLine').onchange = e => { opts.line = e.target.checked; settings.set('line', opts.line); syncMenu(); };
$('chkGhost').onchange = e => { opts.ghost = e.target.checked; settings.set('ghost', opts.ghost); };
for (const [id, keyName, maxVal] of [
  ['chkSteer', 'steer', 1], ['chkBrake', 'brake', 3], ['chkAbs', 'abs', 1], ['chkTc', 'tc', 1], ['chkGrass', 'grass', 1]
]) {
  $(id).onchange = e => {
    opts.ast[keyName] = e.target.checked ? (keyName === 'brake' ? 3 : maxVal) : 0;
    settings.set('ast', opts.ast);
    applyDrive();
    syncMenu();
  };
}

$('startRace').onclick = () => {
  if (busy) return;
  startGrid();
};
$('pauseList').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  const a = b.dataset.pause;
  if (a === 'resume') { last = performance.now(); show('drive'); }
  else if (a === 'restart') startGrid();
  else { toGrid(); show('menu'); }
};

// ── startup ──
await Promise.all([loadTeams(), loadCircuitList(), loadCars(carId)]);
$('selCircuit').innerHTML = circuits.map(c => `<option value="${c.id}">${c.name || c.id}</option>`).join('');
const initCircuit = circuits.find(c => c.id === (Q.get('circuit') || settings.get('circuit', 'monza'))) || circuits[0];
await openSession(initCircuit);
show('menu');
if (renderer) renderer.setAnimationLoop(frame);

// ── simulation & verification hooks ──
window.__apx = {
  get keys() { return keys; },
  get S() { return S; },
  get view() { return view; },
  get camera() { return camera; },
  get car() { return S && S.car; },
  get state() { return state; },
  get astNow() { return JSON.stringify(astNow()); },
  get awd() { return opts.awd + ':' + (S && S.tc.sim.car ? 1 : 0); },
  get fps() { return fps; },
  get best() { return best; },
  get last() { return lastLap; },
  get lapClock() { return { start: lapStart, valid: lapValid, best }; },
  get opts() { return opts; },
  get prof() { return profNow(); },
  renderer,
  circuits,
  auto(v) { auto = v; },
  tow(v) { towTest = v; },
  key(code, down) { keys[code] = down; },
  press(code) { key(code); },
  show,
  startGrid,
  toGrid,
  swapCircuit,
  lightsOut() { seqT = lightsOutAt; },
  lap(t) { lapValid = true; lapDone(t); },
  simStep,
  frames(n) { for (let i = 0; i < n; i++) frame(last + 16.7); },
  advance(n) {
    for (let i = 0; i < n; i++) simStep(H);
    view.update(S.car, S.T, n * H);
    drawGhost();
    cams.drive(CAMS[camIdx], S.car, S.T, view, n * H, true);
    if (renderer) renderer.render(S.world.scene, camera);
  }
};

if (Q.has('auto')) {
  await wait(20);
  startGrid();
}

// ── RL synchronous Gymnasium bridge (v2 + TrackMania AI v1: 13-ray LiDAR & track export) ──
window.__apx_rl_version = 2;
window.__apx_tm_version = 1;
const RL_LOOKAHEAD_M = [10, 25, 45, 70, 100, 140, 190, 250];
const RL_SUBSTEPS_PER_TICK = 8; // 8 * 0.002 s = 0.016 s (~62.5 Hz frame, 4 ticks = ~15.6 Hz control)
// 13 LiDAR rays ordered left (+90°) -> center (0°) -> right (-90°) to mirror TrackMania AI's np.flip(view)
const TM_RAY_ANGLES_DEG = [90, 75, 60, 45, 30, 15, 0, -15, -30, -45, -60, -75, -90];
const TM_RAY_RAD = TM_RAY_ANGLES_DEG.map(a => a * Math.PI / 180);

let rlEasyGrass = !Q.has('easygrass') || Q.get('easygrass') !== '0';
let rlRacingLine = !Q.has('line') || Q.get('line') !== '0';
let rlAbs = 0;
let rlTc = 0;
let rlSteerAssist = 0;
let rlAllowReverse = false;
let rlObsMode = 'tm'; // 'tm' (15-dim: speed, contact, 13 LiDAR rays), 'base' (16-dim), or 'rich' (24-dim)
let rlLidarMaxDist = 250.0;
let rlLidarScale = 'sqrt'; // 'sqrt' (high lateral precision in narrow lanes) or 'linear'
let rlEdgeMargin = 0.6; // kerb allowance outside halfW before edge LiDAR boundary
let rlStuckTimeoutS = 5.0;
let rlGraceTimeS = 3.0;
let tmEdgeCache = null;

let rlState = {
  steps: 0,
  offTrackCount: 0,
  wasOff: false,
  stuckTime: 0,
  reverseTime: 0,
  laps: 0,
  totalDist: 0,
  speedSum: 0,
  lapStartT: 0,
  lastLapTime: 0,
  bestLapTime: 0,
  prevSteer: 0,
  prevThrottle: 0,
  prevBrake: 0,
  prevGasBrake: 0,
  quartersMask: 1,
  spawnedMidLap: false
};

function tmEnsureEdges(T, margin = rlEdgeMargin) {
  if (
    tmEdgeCache &&
    tmEdgeCache.name === T.name &&
    tmEdgeCache.N === T.N &&
    tmEdgeCache.margin === margin
  ) {
    return tmEdgeCache;
  }
  const N = T.N;
  const edgeLx = new Float32Array(N), edgeLz = new Float32Array(N);
  const edgeRx = new Float32Array(N), edgeRz = new Float32Array(N);
  const wallLx = new Float32Array(N), wallLz = new Float32Array(N);
  const wallRx = new Float32Array(N), wallRz = new Float32Array(N);
  const edgeW = T.halfW + margin;
  for (let i = 0; i < N; i++) {
    const cx = T.x[i], cz = T.z[i], nx = T.nx[i], nz = T.nz[i];
    edgeLx[i] = cx + nx * edgeW;
    edgeLz[i] = cz + nz * edgeW;
    edgeRx[i] = cx - nx * edgeW;
    edgeRz[i] = cz - nz * edgeW;
    const wL = T.halfW + (T.runL ? T.runL[i] : 0);
    const wR = T.halfW + (T.runR ? T.runR[i] : 0);
    wallLx[i] = cx + nx * wL;
    wallLz[i] = cz + nz * wL;
    wallRx[i] = cx - nx * wR;
    wallRz[i] = cz - nz * wR;
  }
  tmEdgeCache = {
    name: T.name, N, margin, edgeW,
    edgeLx, edgeLz, edgeRx, edgeRz,
    wallLx, wallLz, wallRx, wallRz
  };
  return tmEdgeCache;
}

function tmRaySegDist(px, pz, dx, dz, ax, az, bx, bz, maxDist) {
  const sx = bx - ax, sz = bz - az;
  const den = dx * sz - dz * sx;
  if (den > -1e-9 && den < 1e-9) return maxDist;
  const qpx = ax - px, qpz = az - pz;
  const t = (qpx * sz - qpz * sx) / den;
  if (t < 0 || t >= maxDist) return maxDist;
  const u = (qpx * dz - qpz * dx) / den;
  if (u < 0 || u > 1) return maxDist;
  return t;
}

function tmNormDist(dist, maxDist, scale = rlLidarScale) {
  const ratio = clamp(dist / maxDist, 0.0, 1.0);
  return scale === 'linear' ? ratio : Math.sqrt(ratio);
}

function tmComputeLidar13(car, T, maxDist = rlLidarMaxDist, scale = rlLidarScale) {
  const E = tmEnsureEdges(T, rlEdgeMargin);
  const N = T.N;
  const backSteps = Math.max(20, Math.round(60 / T.ds));
  const fwdSteps = Math.max(120, Math.ceil(maxDist / T.ds) + 30);
  const stride = 2;
  const px = car.x, pz = car.z, h = car.h;
  const idx = car.idx;
  const nx = T.nx[idx], nz = T.nz[idx];
  const outLeft = car.d > E.edgeW;
  const outRight = car.d < -E.edgeW;
  const wallLeftDist = T.halfW + (T.runL ? T.runL[idx] : 0);
  const wallRightDist = T.halfW + (T.runR ? T.runR[idx] : 0);
  const outWallLeft = car.d > wallLeftDist;
  const outWallRight = car.d < -wallRightDist;

  const edgeM = new Array(TM_RAY_RAD.length);
  const edgeNorm = new Array(TM_RAY_RAD.length);
  const wallM = new Array(TM_RAY_RAD.length);
  const wallNorm = new Array(TM_RAY_RAD.length);

  for (let r = 0; r < TM_RAY_RAD.length; r++) {
    const a = h + TM_RAY_RAD[r];
    const dx = Math.sin(a), dz = Math.cos(a);
    const dotN = dx * nx + dz * nz; // > 0 points left

    let bestEdge = (outLeft && dotN >= -1e-4) || (outRight && dotN <= 1e-4) ? 0.0 : maxDist;
    let bestWall = (outWallLeft && dotN >= -1e-4) || (outWallRight && dotN <= 1e-4) ? 0.0 : maxDist;

    if (bestEdge > 0 || bestWall > 0) {
      for (let q = -backSteps; q < fwdSteps; q += stride) {
        const i0 = (idx + q + N * 4) % N;
        const i1 = (i0 + stride) % N;
        if (bestEdge > 0) {
          let d = tmRaySegDist(px, pz, dx, dz, E.edgeLx[i0], E.edgeLz[i0], E.edgeLx[i1], E.edgeLz[i1], bestEdge);
          if (d < bestEdge) bestEdge = d;
          d = tmRaySegDist(px, pz, dx, dz, E.edgeRx[i0], E.edgeRz[i0], E.edgeRx[i1], E.edgeRz[i1], bestEdge);
          if (d < bestEdge) bestEdge = d;
        }
        if (bestWall > 0) {
          let d = tmRaySegDist(px, pz, dx, dz, E.wallLx[i0], E.wallLz[i0], E.wallLx[i1], E.wallLz[i1], bestWall);
          if (d < bestWall) bestWall = d;
          d = tmRaySegDist(px, pz, dx, dz, E.wallRx[i0], E.wallRz[i0], E.wallRx[i1], E.wallRz[i1], bestWall);
          if (d < bestWall) bestWall = d;
        }
      }
    }

    edgeM[r] = bestEdge;
    edgeNorm[r] = tmNormDist(bestEdge, maxDist, scale);
    wallM[r] = bestWall;
    wallNorm[r] = tmNormDist(bestWall, maxDist, scale);
  }

  return { edgeM, edgeNorm, wallM, wallNorm };
}

window.getTrackData = (stride = 2) => {
  const T = S.T;
  const step = Math.max(1, Math.min(10, Math.round(Number(stride) || 2)));
  const E = tmEnsureEdges(T, rlEdgeMargin);
  const edges = [];
  const walls = [];
  const center = [];
  for (let i = 0; i < T.N; i += step) {
    edges.push([E.edgeRx[i], E.edgeRz[i], E.edgeLx[i], E.edgeLz[i]]);
    walls.push([E.wallRx[i], E.wallRz[i], E.wallLx[i], E.wallLz[i]]);
    center.push([T.x[i], T.z[i]]);
  }
  return {
    circuit: S.c.id,
    name: T.name,
    length: T.len,
    halfW: T.halfW,
    edgeMargin: rlEdgeMargin,
    ds: T.ds * step,
    N: edges.length,
    lidar_angles_deg: TM_RAY_ANGLES_DEG.slice(),
    edges,
    walls,
    center
  };
};

function rlSampleLine(idx) {
  const line = S.line;
  if (!line || !line.v || !line.d) return { d: 0, v: 60 };
  return { d: line.d[idx] || 0, v: line.v[idx] || 60 };
}

function rlTmObs(lidar, wallContact = false) {
  const car = S.car, T = S.T;
  const sp = Math.hypot(car.vx, car.vy);
  const speedNorm = clamp(sp / 100.0, 0.0, 1.0); // matches TM speed_kph / 1000.0 (100 m/s = 360 km/h)
  const edgeContact = Math.abs(car.d) > T.halfW + rlEdgeMargin;
  const contact = (wallContact || car.hit > 0.05 || edgeContact) ? 1.0 : 0.0;
  return [speedNorm, contact].concat(lidar.edgeNorm);
}

function rlBaseObs() {
  const car = S.car, T = S.T;
  const slip = Math.atan2(car.vy, Math.max(Math.abs(car.vx), 1.0)) / (Math.PI / 2);
  const headErr = wrapPi(car.h - T.th[car.idx]) / Math.PI;
  const grip = car.grassWheels === 0 ? 1.0 : car.grassWheels >= 4 ? -1.0 : 0.0;
  const raw = [
    car.vx / 100.0,
    car.vy / 30.0,
    car.delta / 0.45,
    car.r / 3.0,
    slip,
    car.d / (T.halfW + 4.0),
    headErr,
    grip
  ];
  for (const dist of RL_LOOKAHEAD_M) {
    const j = (car.idx + Math.round(dist / T.ds)) % T.N;
    raw.push(T.k[j] / 0.05);
  }
  return raw.map(v => (Number.isFinite(v) ? clamp(v, -1.0, 1.0) : 0.0));
}

function rlRichObs() {
  const car = S.car, T = S.T;
  const base = rlBaseObs();
  const ln = rlSampleLine(car.idx);
  const sp = Math.hypot(car.vx, car.vy);
  const jAhead = (car.idx + Math.round(Math.max(25, sp * 1.2) / T.ds)) % T.N;
  const lnAhead = rlSampleLine(jAhead);
  const distNearestEdge = Math.min(T.halfW - car.d, T.halfW + car.d) / Math.max(T.halfW, 1.0);
  const extra = [
    rlState.prevSteer,
    rlState.prevThrottle * 2.0 - 1.0,
    (car.d - ln.d) / (T.halfW + 2.0),
    (lnAhead.v / 95.0) * 2.0 - 1.0,
    (lnAhead.v - car.vx) / 40.0,
    clamp(car.gear / 8.0, -0.25, 1.0),
    ((car.rpmReal || 0) / 12500.0) * 2.0 - 1.0,
    distNearestEdge
  ].map(v => (Number.isFinite(v) ? clamp(v, -1.0, 1.0) : 0.0));
  return base.concat(extra);
}

function rlObs(lidar, wallContact = false) {
  if (rlObsMode === 'rich') return rlRichObs();
  if (rlObsMode === 'base') return rlBaseObs();
  return rlTmObs(lidar || tmComputeLidar13(S.car, S.T), wallContact);
}

function rlInfo(ds, maxHit, lapCompleted = false, wallContact = false, simDt = 0, lidar = null) {
  const car = S.car, T = S.T;
  const L = lidar || tmComputeLidar13(car, T);
  const headingErr = wrapPi(car.h - T.th[car.idx]);
  const offTrack = car.grassWheels === 4 || Math.abs(car.d) > T.halfW + 1.3;
  const edgeContact = Math.abs(car.d) > T.halfW + rlEdgeMargin;
  const anyContact = Boolean(wallContact || maxHit > 0.05 || edgeContact);
  const ln = rlSampleLine(car.idx);
  const kAhead = [];
  const lineVAhead = [];
  for (const dist of RL_LOOKAHEAD_M) {
    const j = (car.idx + Math.round(dist / T.ds)) % T.N;
    kAhead.push(T.k[j]);
    lineVAhead.push(S.line && S.line.v ? S.line.v[j] : 60);
  }
  return {
    rl_version: 2,
    tm_version: 1,
    x: car.x,
    z: car.z,
    h: car.h,
    s: car.s,
    ds,
    d: car.d,
    half_w: T.halfW,
    edge_margin: rlEdgeMargin,
    dist_left: T.halfW - car.d,
    dist_right: T.halfW + car.d,
    run_left: T.runL ? T.runL[car.idx] : 0,
    run_right: T.runR ? T.runR[car.idx] : 0,
    vx: car.vx,
    vy: car.vy,
    speed: Math.hypot(car.vx, car.vy),
    heading_err: headingErr,
    steer_angle: car.delta,
    yaw_rate: car.r,
    gear: car.gear,
    rpm: car.rpmReal || 0,
    rpm_norm: clamp((car.rpmReal || 0) / 12500.0, 0, 1),
    thr_actual: clamp(car.thr || 0, 0, 1),
    brk_actual: clamp(car.brk || 0, 0, 1),
    line_d: ln.d,
    line_v: ln.v,
    line_v_ahead: lineVAhead,
    k_ahead: kAhead,
    lidar_edge: L.edgeNorm,
    lidar_edge_m: L.edgeM,
    lidar_wall: L.wallNorm,
    lidar_wall_m: L.wallM,
    lidar_max_dist: rlLidarMaxDist,
    lidar_scale: rlLidarScale,
    grass_wheels: car.grassWheels,
    off_track: offTrack,
    edge_contact: edgeContact,
    contact: anyContact,
    off_track_count: rlState.offTrackCount,
    hit: maxHit,
    wall_contact: Boolean(wallContact),
    reversing: car.vx < -0.5,
    lap: rlState.laps,
    lap_completed: lapCompleted,
    finished: lapCompleted,
    last_lap_time: rlState.lastLapTime,
    best_lap_time: rlState.bestLapTime,
    avg_speed: rlState.steps > 0 ? rlState.speedSum / rlState.steps : 0,
    total_dist: rlState.totalDist,
    race_t: raceT,
    sim_dt: simDt,
    track_len: T.len,
    circuit: S.c.id,
    obs_mode: rlObsMode,
    easy_grass: rlEasyGrass,
    racing_line: rlRacingLine,
    abs: Boolean(rlAbs),
    tc: Boolean(rlTc),
    steer_assist: Boolean(rlSteerAssist),
    allow_reverse: rlAllowReverse,
    assists: (rlAbs || rlTc || rlSteerAssist) ? 'custom' : 'none',
    prev_steer: rlState.prevSteer,
    prev_throttle: rlState.prevThrottle,
    prev_brake: rlState.prevBrake,
    prev_gas_brake: rlState.prevGasBrake
  };
}

window.reset = (seed = 0, options = {}) => {
  if (renderer) renderer.setAnimationLoop(null);
  auto = false;
  acc = 0;
  raceT = 0;
  lapStart = 0;
  lapValid = true;
  lapQ = 0;
  for (const k in keys) keys[k] = false;

  let startS = 0;
  let startD = 0;
  let startSpeed = 0;
  if (options && typeof options === 'object') {
    if (options.easy_grass !== undefined) rlEasyGrass = Boolean(options.easy_grass);
    if (options.racing_line !== undefined) rlRacingLine = Boolean(options.racing_line);
    if (options.abs !== undefined) rlAbs = options.abs ? 1 : 0;
    if (options.tc !== undefined) rlTc = options.tc ? 1 : 0;
    if (options.steer_assist !== undefined) rlSteerAssist = options.steer_assist ? 1 : 0;
    if (options.allow_reverse !== undefined) rlAllowReverse = Boolean(options.allow_reverse);
    if (options.obs_mode === 'tm' || options.obs_mode === 'rich' || options.obs_mode === 'base') rlObsMode = options.obs_mode;
    if (options.lidar_scale === 'sqrt' || options.lidar_scale === 'linear') rlLidarScale = options.lidar_scale;
    if (Number.isFinite(Number(options.lidar_max_dist))) rlLidarMaxDist = clamp(Number(options.lidar_max_dist), 40, 600);
    if (Number.isFinite(Number(options.edge_margin))) rlEdgeMargin = clamp(Number(options.edge_margin), 0, 5);
    if (Number.isFinite(Number(options.stuck_timeout_s))) rlStuckTimeoutS = Math.max(0.5, Number(options.stuck_timeout_s));
    if (Number.isFinite(Number(options.grace_time_s))) rlGraceTimeS = Math.max(0, Number(options.grace_time_s));

    if (Number.isFinite(Number(options.start_s))) {
      startS = ((Number(options.start_s) % S.T.len) + S.T.len) % S.T.len;
    } else if (Number.isFinite(Number(options.start_frac))) {
      const frac = ((Number(options.start_frac) % 1) + 1) % 1;
      startS = frac * S.T.len;
    }
    if (Number.isFinite(Number(options.start_d))) {
      const lim = Math.max(0, S.T.halfW * 0.6);
      startD = clamp(Number(options.start_d), -lim, lim);
    }
    if (Number.isFinite(Number(options.start_speed))) {
      startSpeed = clamp(Number(options.start_speed), 0, 85);
    }
  }

  opts.ast = { steer: rlSteerAssist, brake: 0, abs: rlAbs, tc: rlTc, back: 0, grass: rlEasyGrass ? 1 : 0 };
  opts.line = rlRacingLine;
  applyDrive();

  S.lapSetup = !setupEnabled ? undefined : activeSetup();
  if (LIBRE && S.lapSetup) S.tc.tune.set(engineSetup(S.lapSetup));
  if (!LIBRE) S.tc.setSetup(S.lapSetup);
  S.tc.place(startS, startD, 0, startSpeed);
  if (S.tc.human) {
    S.tc.human.HCtx.ParamAbs = rlAbs;
    S.tc.human.HCtx.ParamAsr = rlTc;
  }
  cams.reset(S.car);
  S.sectors.reset();
  S.sectors.start(0);
  setLights(0);
  show('drive');

  const initQ = Math.min(3, Math.floor(4 * S.car.s / S.T.len));
  const nearStart = startS < S.T.len * 0.05 || S.car.s > S.T.len * 0.95;
  const midLap = !nearStart && startS > S.T.len * 0.08;
  lapQ = 0;
  rlState = {
    steps: 0,
    offTrackCount: 0,
    wasOff: false,
    stuckTime: 0,
    reverseTime: 0,
    laps: 0,
    totalDist: 0,
    speedSum: 0,
    lapStartT: 0,
    lastLapTime: 0,
    bestLapTime: 0,
    prevSteer: 0,
    prevThrottle: 0,
    prevBrake: 0,
    prevGasBrake: 0,
    quartersMask: nearStart ? 0 : (1 << initQ),
    spawnedMidLap: midLap,
    seed: Number.isFinite(Number(seed)) ? Number(seed) : 0
  };

  view.update(S.car, S.T, 0);
  S.lineView.update(S.car, rlRacingLine);
  if (renderer) {
    cams.drive(CAMS[camIdx], S.car, S.T, view, 0, true);
    renderer.render(S.world.scene, camera);
  }
  const lidar = tmComputeLidar13(S.car, S.T);
  return { obs: rlObs(lidar, false), info: rlInfo(0, 0, false, false, 0, lidar) };
};

window.step = (action = [0, 0], ticks = 4) => {
  const car = S.car, T = S.T;
  const nTicks = Math.max(1, Math.min(60, Math.round(Number(ticks) || 4)));
  const arr = Array.isArray(action) ? action : [0, 0];
  const steer = clamp(Number(arr[0]) || 0, -1, 1);

  let throttle = 0, brake = 0, gasBrake = 0;
  if (arr.length <= 2) {
    // TrackMania AI 2-dim action: [steer, gas_brake] in [-1, 1]
    gasBrake = clamp(Number.isFinite(Number(arr[1])) ? Number(arr[1]) : 0, -1, 1);
    const spNow = Math.hypot(car.vx, car.vy);
    if (gasBrake > 0) {
      throttle = gasBrake;
      brake = 0;
    } else if (car.gear >= 1 && spNow > 0.5) {
      // Only brake when moving forward in gear (never engages reverse while stopped)
      throttle = 0;
      brake = -gasBrake;
    }
  } else {
    // Legacy 3-dim action: [steer, thr, brk] in [-1, 1]
    const thrIn = Number.isFinite(Number(arr[1])) ? Number(arr[1]) : -1;
    const brkIn = Number.isFinite(Number(arr[2])) ? Number(arr[2]) : -1;
    throttle = clamp((thrIn + 1) * 0.5, 0, 1);
    brake = clamp((brkIn + 1) * 0.5, 0, 1);
    gasBrake = throttle - brake;
  }

  if (S.tc.human) {
    S.tc.human.HCtx.ParamAbs = rlAbs;
    S.tc.human.HCtx.ParamAsr = rlTc;
  }

  const rlInp = {
    wheel: -steer,
    accelAxis: throttle,
    brakeAxis: brake,
    noReverse: !rlAllowReverse,
    assists: LIBRE && setupEnabled ? { steer: rlSteerAssist, brake: 0, abs: rlAbs, tc: rlTc, back: 0, grass: rlEasyGrass ? 1 : 0 } : null,
    help: null
  };

  const sBefore = car.s;
  let maxHit = 0;
  let wallContact = false;
  let lapCompleted = false;
  const substeps = nTicks * RL_SUBSTEPS_PER_TICK;
  const simDt = substeps * H;

  for (let i = 0; i < substeps; i++) {
    raceT += H;
    S.tc.step(rlInp, false);
    if (car.hit > maxHit) maxHit = car.hit;
    if (S.tc.raw && S.tc.raw.telemetry && S.tc.raw.telemetry.wallContact) wallContact = true;
    S.sectors.update(car.s, raceT, lapValid);
    const q = Math.min(3, Math.floor(4 * car.s / T.len));
    rlState.quartersMask |= (1 << q);
    if (q === lapQ + 1) lapQ = q;
    if (car.prevS > T.len * 0.75 && car.s < T.len * 0.25 && car.vx > 0) {
      const fullLapDone = rlState.spawnedMidLap
        ? rlState.quartersMask === 0b1111
        : lapQ === 3;
      if (fullLapDone) {
        const lapTime = raceT - rlState.lapStartT;
        S.sectors.finish(raceT, lapValid);
        rlState.laps++;
        rlState.lastLapTime = lapTime;
        if (!rlState.bestLapTime || lapTime < rlState.bestLapTime) rlState.bestLapTime = lapTime;
        rlState.lapStartT = raceT;
        lapStart = raceT;
        lapValid = true;
        lapQ = 0;
        rlState.quartersMask = 1;
        rlState.spawnedMidLap = false;
        lapCompleted = true;
        S.sectors.start(raceT);
      }
    }
  }

  let ds = car.s - sBefore;
  if (ds < -T.len * 0.5) ds += T.len;
  else if (ds > T.len * 0.5) ds -= T.len;

  const offTrack = car.grassWheels === 4 || Math.abs(car.d) > T.halfW + 1.3;
  if (offTrack && !rlState.wasOff) rlState.offTrackCount++;
  rlState.wasOff = offTrack;
  if (offTrack) lapValid = false;

  rlState.steps++;
  rlState.totalDist += ds;
  const sp = Math.hypot(car.vx, car.vy);
  rlState.speedSum += sp;
  rlState.stuckTime = (raceT > rlGraceTimeS && sp < 1.0) ? rlState.stuckTime + simDt : 0;
  rlState.reverseTime = (!rlAllowReverse && car.vx < -2.5) ? rlState.reverseTime + simDt : 0;

  const headingErr = wrapPi(car.h - T.th[car.idx]);
  const wrongWay = (Math.abs(headingErr) > 2.4 && sp > 2.5) || rlState.reverseTime > 2.0;
  const stuck = rlState.stuckTime >= rlStuckTimeoutS;
  const terminated = Boolean(stuck || wrongWay);

  const steerDelta = Math.abs(steer - rlState.prevSteer);
  rlState.prevSteer = steer;
  rlState.prevThrottle = throttle;
  rlState.prevBrake = brake;
  rlState.prevGasBrake = gasBrake;

  const lidar = tmComputeLidar13(car, T);
  const edgeContact = Math.abs(car.d) > T.halfW + rlEdgeMargin;
  const anyContact = Boolean(wallContact || maxHit > 0.05 || edgeContact);

  // Simplified TrackMania / Fuchs et al. default reward (Python env overrides if configured)
  const speedNorm = clamp(sp / 100.0, 0, 1);
  const penalty = anyContact ? (speedNorm * speedNorm) * 128.0 : 0.0;
  const reward = ds - penalty;

  if (renderer) {
    view.update(car, T, simDt);
    cams.drive(CAMS[camIdx], car, T, view, simDt, true);
    renderer.render(S.world.scene, camera);
  }

  const info = rlInfo(ds, maxHit, lapCompleted, wallContact, simDt, lidar);
  info.stuck = stuck;
  info.wrong_way = wrongWay;
  info.steer_delta = steerDelta;
  return { obs: rlObs(lidar, wallContact), reward, terminated, truncated: false, info };
};


