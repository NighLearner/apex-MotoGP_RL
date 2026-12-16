// ?phys=libre: the player's car runs on LibreCorsa's F1 2026 car physics (their LC26 car on their rigid-body engine,
// MIT-licensed code of 14 Nov 2026, vendor/librecorsa/lc26.js) in place of TORCS. A trial, for one player alone: no AI
// rooms beyond invite-only ones, laps kept off the leaderboards (phys.js). Contact between cars and the slipstream are
// theirs too (their contact solver and wake model, copied in tools/physics/libre/glue.ts). This file hands their engine our circuit and gives the game
// back the same car fields torcsCar.js gives (camera, model, HUD, sound read those), with the same calls: place, step.
// Their engine steps at 500 Hz, as ours does, so one call of step() here is one step of theirs.
import { engineAssists } from './engineAssists.js';
import * as THREE from 'three';
import { locate, wrapPi } from './track.js';
import { KERB_W } from './torcsGround.js';
import { createLc26Sim, setActiveTrack, getActiveTrackData, TrackWallQuery, evaluateAeroWakeDeficit, resolveSimPair, resolveSimVsRemote, LC26_SIM_PROFILE, LC26_TUNE, buildLc26Config } from '../vendor/librecorsa/lc26.js';

const DT = 0.002, clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// Our circuit in their raw track format (their track-data.ts builds its samples, ground and racing line from this).
// Their lateral offsets are + to the right of the direction of travel; ours (d) are + to the left.
function rawTrack(T, line) {
  const N = T.N, W = T.halfW, corner = i => Math.abs(T.k[i]) > 0.0035 || Math.abs(T.k[(i + 12) % N]) > 0.0035 || Math.abs(T.k[(i + N - 12) % N]) > 0.0035;
  const S = T.side && T.side.grip ? T.side : null, samples = [];
  for (let i = 0; i < N; i++) {
    const runL = T.runL[i], runR = T.runR[i];
    const paved = (k, w) => k === 1 ? w : 0.5, gravel = (k, w, run) => k === 2 ? Math.min(w, run) : 0; // side kinds from track.js: 1 paved, 2 gravel
    samples.push({
      s: i * T.ds, p: [T.x[i], T.y[i], T.z[i]], w: 2 * W, b: 0, ro: -line.d[i], g: 1, v: line.v[i] * 3.6,
      rL: S ? paved(S.kindL[i], S.gL ? S.gL[i] : 0.5) : 0.5, rR: S ? paved(S.kindR[i], S.gR ? S.gR[i] : 0.5) : 0.5,
      gL: S ? gravel(S.kindL[i], runL - 1, runL) : 0, gR: S ? gravel(S.kindR[i], runR - 1, runR) : 0,
      wL: W + runL, wR: W + runR, kL: corner(i) && runL > KERB_W + 0.3 ? 1 : 0, kR: corner(i) && runR > KERB_W + 0.3 ? 1 : 0,
      sec: 1 + Math.min(2, Math.floor(3 * i / N)), turn: 0, zone: 'grass'
    });
  }
  return { metadata: { lengthMeters: T.len, baseAltitudeM: 0 }, drsZones: [], cameras: [], spawnGrid: [], turns: [], samples };
}

// Our barriers as their wall colliders: one upright strip along each side, where torcsGround.js puts a barrier
function walls(T) {
  const root = new THREE.Group(), N = T.N, W = T.halfW;
  for (const [name, run, sign] of [['Track_Collider_Wall_L', T.runL, 1], ['Track_Collider_Wall_R', T.runR, -1]]) {
    const pos = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const j = i % N, off = sign * (W + run[j] - 0.15), x = T.x[j] + T.nx[j] * off, z = T.z[j] + T.nz[j] * off;
      pos.push(x, T.y[j] - 1, z, x, T.y[j] + 1.5, z);
      const a = 2 * i;
      if (i < N && run[j] > 0.3 && run[(j + 1) % N] > 0.3) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g); m.name = name; root.add(m);
  }
  return root;
}

// their track and our barriers, built once per circuit and shared by every car on it
const built = new WeakMap();
function trackFor(T, line) {
  let b = built.get(T);
  if (!b) { setActiveTrack('browsergp', rawTrack(T, line)); b = { track: getActiveTrackData(), walls: TrackWallQuery.fromTrackRoot(walls(T)) }; built.set(T, b); }
  return b;
}
const WAKE_EVERY = 8, near = { s: 0, d: 0, idx: -1 };

// The numbers the tuning panel (src/tune.js, test copy only) may change on the player's car: range, step, and when
// each takes hold. Stock is their car as they ship it (null: read from the car once it is made). Most are their own
// garage and electronics settings, which their engine reads every step; engine power is in the engine's tables, so
// it takes hold when the car is next made (a reset, R).
export const KNOBS = [
  { key: 'grip', label: 'Tyre grip', help: 'How hard all four tyres hold the road. More: brake later and take corners faster before sliding. Less: slides sooner.', unit: '%', min: 85, max: 115, step: 1, stock: 100, when: 'live' },
  { key: 'power', label: 'Engine power', help: 'How hard the engine pulls. More: faster on straights, but the rear wheels spin more easily out of slow corners. Takes effect after R.', unit: '%', min: 70, max: 120, step: 1, stock: 100, when: 'reset' },
  { key: 'brakes', label: 'Brake strength', help: 'Brake force with the brake fully pressed. More: shorter stops, but wheels lock more easily (ABS catches some of it).', unit: '%', min: 70, max: 130, step: 1, stock: 100, when: 'live' },
  { key: 'bias', label: 'Brake balance (front)', help: 'How much of the braking the front wheels do. Higher: fronts lock first, the car goes straight on. Lower: rears lock first, the car can spin under braking.', unit: '%', min: 45, max: 78, step: 0.5, stock: null, when: 'live' },
  { key: 'abs', label: 'ABS (0 = off)', help: 'Stops wheels locking when you brake hard. Higher steps in sooner: safer, a little longer stops. 0 = off.', unit: '', min: 0, max: 12, step: 1, stock: null, when: 'live' },
  { key: 'tc', label: 'Traction control (0 = off)', help: 'Cuts engine power when the rear wheels spin. Higher steps in sooner: calmer out of corners, a little slower. 0 = off.', unit: '', min: 0, max: 12, step: 1, stock: null, when: 'live' },
  { key: 'keysLow', label: 'Key steering speed, slow corners', help: 'How fast a held arrow key turns the wheel below about 60 km/h (hairpins, chicanes).', unit: '%', min: 40, max: 250, step: 5, stock: 100, when: 'live' },
  { key: 'keysHigh', label: 'Key steering speed, fast corners', help: 'How fast a held arrow key turns the wheel above about 160 km/h. Lower: calmer and harder to over-steer at speed.', unit: '%', min: 40, max: 250, step: 5, stock: 100, when: 'live' },
  { key: 'keysBack', label: 'Key steering straightens', help: 'How fast the wheel comes back to straight when you let go of the arrow key.', unit: '%', min: 40, max: 300, step: 5, stock: 100, when: 'live' },
  { key: 'steer', label: 'Steering ratio (lower = quicker)', help: 'How far the front wheels turn for each bit of steering. Lower: quicker, more nervous. Higher: slower, calmer.', unit: '', min: -2.6, max: 3.4, step: 0.1, stock: 0, when: 'live' },
  { key: 'wingF', label: 'Front wing', help: 'Front wing angle (aerodynamics). More: more downforce on the nose, sharper turn-in, a little more drag. Too much against the rear makes the back slide.', unit: ' clicks', min: -25, max: 25, step: 1, stock: 0, when: 'live' },
  { key: 'wingR', label: 'Rear wing', help: 'Rear wing angle (aerodynamics). More: the rear sticks better in fast corners and under power, but more drag, so a lower top speed.', unit: ' clicks', min: -25, max: 25, step: 1, stock: 0, when: 'live' },
  { key: 'barF', label: 'Front anti-roll bar', help: 'Stiffness of the front anti-roll bar (how much the car leans in corners). Stiffer: the front slides first, the car pushes wide. Softer: more front grip.', unit: '%', min: -50, max: 50, step: 5, stock: 0, when: 'live' },
  { key: 'barR', label: 'Rear anti-roll bar', help: 'Stiffness of the rear anti-roll bar. Stiffer: the rear lets go sooner, the car turns in more. Softer: more rear grip, more stable.', unit: '%', min: -50, max: 50, step: 5, stock: 0, when: 'live' },
  { key: 'diff', label: 'Differential preload', help: 'How much the two rear wheels are locked together. More: steadier under power and braking, but pushes wide in slow corners. Less: turns in more easily, the inside wheel can spin.', unit: ' Nm', min: -80, max: 200, step: 10, stock: 0, when: 'live' },
  { key: 'engBrake', label: 'Engine braking', help: 'How much the engine slows the car when you lift off the throttle. Lower (towards -50): less slowing, the rear stays calmer when you lift.', unit: '%', min: -50, max: 0, step: 5, stock: 0, when: 'live' },
  { key: 'tow', label: 'Slipstream strength', help: 'How much the air pocket behind another car cuts your drag. 0 = no slipstream, 100 = normal, 200 = double.', unit: '%', min: 0, max: 200, step: 10, stock: 100, when: 'live' },
];
const KNOB = Object.fromEntries(KNOBS.map(k => [k.key, k]));
const snap = (k, v) => { const K = KNOB[k]; if (!K || typeof v !== 'number' || !Number.isFinite(v)) return null; return +clamp(Math.round(v / K.step) * K.step, K.min, K.max).toFixed(2); };
// their keyboard steering for open-wheel cars (keyboard-steer.ts): how fast a held key turns the wheel in slow and in
// fast corners (eased between about 60 and 160 km/h) and how fast it straightens, each scaled by its own number
const KEYS_LOW = 1.3, KEYS_HIGH = 0.8, KEYS_BACK = 1;

export async function loadLibre(T, line, ai = false) { // ai: an AI car, run lighter (one physics step per 2 ms, its driver deciding every 8 ms): about a third of the computer time
  const assists = engineAssists(T);
  const { track, walls: wallQuery } = trackFor(T, line);
  let sim = null, tick = 0, tuned = {}, stock = null, powerMade = 100, touched = false; // touched: the panel has set something (the AI cars never are)
  const profile = { ...LC26_SIM_PROFILE, keyboardSteer: { lowSpeedRate: KEYS_LOW, highSpeedRate: KEYS_HIGH, returnRate: 1 } };
  const val = k => tuned[k] ?? stock[k];
  function applyTune() {
    if (!sim) return;
    if (!stock) stock = { ...Object.fromEntries(KNOBS.map(k => [k.key, k.stock])), bias: +(sim.vehicle.brakeBias * 100).toFixed(1), abs: sim.absLevel, tc: sim.tcLevel };
    if (!touched) return;
    sim.applyChassisSetup({ ...sim.getChassisSetup(), frontWingClicks: val('wingF'), rearWingClicks: val('wingR'), arbFrontPct: val('barF'), arbRearPct: val('barR'),
      steerRatioDelta: val('steer'), diffPreloadNm: val('diff'), engineBrakingPct: val('engBrake'), brakePowerPct: 0 });
    sim.config.brakes.maxTorqueNm *= val('brakes') / 100; // applyChassisSetup has just set it from the stock torque
    sim.setLiveTuner({ tcLevel: val('tc'), absLevel: val('abs'), brakeBiasPct: val('bias') });
    sim.vehicle.trackEvolution.gripMultiplier = val('grip') / 100;
    const ks = profile.keyboardSteer; ks.lowSpeedRate = KEYS_LOW * val('keysLow') / 100; ks.highSpeedRate = KEYS_HIGH * val('keysHigh') / 100; ks.returnRate = KEYS_BACK * val('keysBack') / 100;
  }
  // the tuning panel's calls: knobs (the list), stock and values (now), set({ key: number }) → what was taken, after clamping
  const tune = {
    knobs: KNOBS, get stock() { return stock; }, get values() { return stock && Object.fromEntries(KNOBS.map(k => [k.key, val(k.key)])); },
    get pending() { return !!stock && val('power') !== powerMade; },
    set(vals) {
      const took = {};
      for (const [k, v] of Object.entries(vals || {})) { const x = snap(k, v); if (x !== null) { tuned[k] = x; took[k] = x; } }
      touched = true; applyTune(); return took;
    },
    reset() { tuned = {}; applyTune(); },
    get live() { return sim && { grip: sim.vehicle.trackEvolution.gripMultiplier, brakeNm: sim.config.brakes.maxTorqueNm, bias: sim.vehicle.brakeBias, abs: sim.absLevel, tc: sim.tcLevel, keys: { ...profile.keyboardSteer } }; },
  };
  const car = { x: 0, z: 0, y: 0, h: 0, roll: 0, pitch: 0, vx: 0, vy: 0, r: 0, delta: 0, thr: 0, brk: 0, ax: 0, ay: 0, gear: 1, rpm: 4000, rpmReal: 0,
    shiftT: 0, slipF: 0, slipR: 0, off: false, kerb: 0, hit: 0, idx: 0, s: 0, d: 0, prevS: 0, wheelRot: 0,
    wrot: [0, 0, 0, 0], wsteer: [0, 0, 0, 0], wz: [0, 0, 0, 0], wradius: [0.36, 0.36, 0.36, 0.36], grassWheels: 0,
    axleF: 1.6, axleR: -1.3, prev: { x: 0, y: 0, z: 0, h: 0, roll: 0, pitch: 0 } };
  // what the game reads of TORCS's own state: the slipstream felt (towK, drag share) and the car's place. linkWake()
  // in main.js puts the other cars' records in simu.wake; another of these cars carries its engine in simu.lc.
  const simu = { towK: 1, lc: null, DynGCg: { pos: { x: 0, y: 0, z: 0, az: 0 }, vel: { x: 0, y: 0, az: 0 } }, DynGC: { vel: { x: 0 } }, aero: { Cd: 0 } };
  const fwd = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3();
  let zRest = 0, rest = false, walled = false, stillT = 0;
  // TORCS's wheel order (front right, front left, rear right, rear left), from their wheels by corner
  let order = null;

  function sync() {
    const pv = car.prev, q = sim.worldQuaternion, P = sim.worldPosition, t = sim.telemetry;
    pv.x = car.x; pv.y = car.y; pv.z = car.z; pv.h = car.h; pv.roll = car.roll; pv.pitch = car.pitch;
    fwd.set(0, 0, 1).applyQuaternion(q); side.set(1, 0, 0).applyQuaternion(q); up.set(0, 1, 0).applyQuaternion(q);
    car.x = P.x; car.z = P.z; car.h = Math.atan2(fwd.x, fwd.z);
    car.pitch = -Math.asin(clamp(fwd.y, -1, 1)); car.roll = Math.asin(clamp(side.y, -1, 1));
    if (!rest) { zRest = P.y - T.y[locate(T, P.x, P.z, -1, {}).idx] - 0.0; rest = true; }
    car.prevS = car.s; locate(T, car.x, car.z, car.idx, car);
    car.y = P.y - zRest;
    car.vx = sim.vxMs; car.vy = sim.vyMs; car.r = -sim.yawRateRadS; car.ax = t.longitudinalG * 9.81; car.ay = -t.lateralG * 9.81;
    car.delta = -sim.steerAngleNorm * sim.maxSteerAngleRad; car.thr = t.throttle; car.brk = t.brake;
    const gear = t.gear; car.shiftT = gear !== car.gear ? 0.05 : Math.max(0, car.shiftT - DT); car.gear = gear;
    car.rpmReal = t.rpm; car.rpm = clamp(t.rpm, 4000, 12500);
    if (!order) order = [[true, false], [true, true], [false, false], [false, true]].map(([f, l]) => sim.wheels.findIndex((w, k) => (w.isFront ?? k < 2) === f && (w.isLeft ?? k % 2 === 0) === l));
    let grass = 0, kerb = 0, dirt = 0, sF = 0, sR = 0;
    for (let i = 0; i < 4; i++) {
      const w = sim.wheels[order[i]], kind = w.surfaceType || 'road';
      if (kind === 'grass' || kind === 'gravel') { grass++; dirt++; } else if (kind === 'runoff') grass++; else if (kind === 'kerb' || kind === 'sausage') kerb++;
      car.wrot[i] += (w.spinVel || 0) * DT; car.wsteer[i] = i < 2 ? car.delta : 0;
      const skid = clamp(((w.combinedSlipNorm || 0) - 0.9) / 0.6, 0, 1); if (i < 2) sF = Math.max(sF, skid); else sR = Math.max(sR, skid);
    }
    car.slipF = 0.8 + 2 * sF; car.slipR = 0.8 + 2 * sR;
    car.grassWheels = grass; car.off = dirt >= 3; car.kerb = kerb > 0 && Math.abs(car.vx) > 5 ? 1 : 0; car.wheelRot = car.wrot[2];
    // a knock on the wall when the car meets it, not all the time it scrapes along it (the camera shakes with car.hit)
    car.hit = Math.max(0, car.hit - DT * 3); if (t.wallContact && !walled) car.hit = Math.max(car.hit, Math.min(1, Math.abs(car.vx) / 40)); walled = !!t.wallContact;
    simu.DynGCg.pos.x = car.z; simu.DynGCg.pos.y = car.x; simu.DynGCg.pos.z = P.y; simu.DynGCg.pos.az = car.h;
    const v = sim.worldVelocity; if (v) { simu.DynGCg.vel.x = v.z; simu.DynGCg.vel.y = v.x; } simu.DynGCg.vel.az = car.r; simu.DynGC.vel.x = car.vx;
  }

  // s, d: where on the lap and how far left of the road's middle; turned: radians to the left of the road's direction
  function place(s, d = 0, turned = 0, speed = 0) {
    assists.reset();
    if (sim && stock && val('power') !== powerMade) sim = null; // engine power is built into the car: a new one
    if (!sim) {
      const power = tuned.power ?? 100; powerMade = power;
      profile.config = power === 100 ? LC26_SIM_PROFILE.config : buildLc26Config({ ...LC26_TUNE, icePowerScale: LC26_TUNE.icePowerScale * power / 100 });
      sim = createLc26Sim(track, null, profile); assists.attach(sim); sim.vehicle.setWalls(wallQuery); sim.setOvertakingRules('straight-mode-2026'); simu.lc = sim; if (ai) { sim.vehicle.substeps = 1; sim.apEvery = 4; sim.telEvery = 4; } applyTune();
    } // 2026 rules: the flaps open on every straight (their aids open them for the player)
    const i = ((Math.round(s / T.ds) % T.N) + T.N) % T.N, x = T.x[i] + T.nx[i] * d, z = T.z[i] + T.nz[i] * d;
    sim.restorePose({ x, z, yawRad: T.th[i] + turned, speedMs: speed, s: i * T.ds });
    sim.aiAutopilot = false;
    if (!speed) for (let k = 0; k < 250; k++) sim.step(DT, { throttle: 0, brake: 1, steerLeft: 0, steerRight: 0, manualOverride: false, toggleXMode: false, shiftUp: false, shiftDown: false });
    rest = false; car.idx = -1; car.hit = 0; car.gear = 0; tick = 0;
    sync(); sync(); car.prevS = car.s;
  }

  // input as torcsCar.js takes it: keys { left, right, accel, brake }, a stick { steer (+ right), accelAxis, brakeAxis },
  // or { wheel } (+ left, the test driver). { auto: pace } hands the car to their own driver.
  const ctl = { throttle: 0, brake: 0, steerLeft: 0, steerRight: 0, manualOverride: false, toggleXMode: false, shiftUp: false, shiftDown: false };
  function step(input, hold) {
    sim.aiAutopilot = !!input.auto && !hold; if (input.auto) sim.aiPaceScale = input.auto;
    sim.aiLineBiasM = input.auto ? input.bias : 0; sim.aiSpeedCapMs = input.auto ? input.cap : Infinity;
    ctl.throttle = input.accelAxis !== undefined ? input.accelAxis : input.accel ? 1 : 0;
    ctl.brake = hold ? 1 : input.brakeAxis !== undefined ? Math.max(input.brakeAxis, input.brake ? 1 : 0) : input.brake ? 1 : 0;
    ctl.analogSteer = ctl.padSteer = ctl.kbSteer = undefined;
    if (input.wheel !== undefined) ctl.analogSteer = clamp(-input.wheel, -1, 1);
    else if (input.steer !== undefined && input.steer !== 0) ctl.padSteer = clamp(input.steer, -1, 1);
    else ctl.kbSteer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    assists.controls(input,car,ctl,hold);
    // 2026 straight mode: their car opens its flaps on a press, where a straight allows it. Pressed here for the player
    // whenever the car allows it and the foot is down, so no new key is needed; a lift or the brake closes them.
    // Reverse as the game's own car does it: the brake held at a standstill puts the car in reverse, where the brake
    // drives it backwards and the throttle stops it; the throttle at a standstill takes it back to first. Their
    // gearbox goes to reverse from first by a paddle (near standstill only), pressed here. In reverse the brake gives
    // a third of the throttle: for backing out of a wall, not for racing backwards.
    ctl.shiftUp = ctl.shiftDown = false;
    if (!input.auto && !hold) {
      const g = sim.telemetry.gear, slow = Math.abs(sim.vxMs) < 0.6;
      if (g >= 1) { stillT = ctl.brake > 0.5 && ctl.throttle < 0.05 && slow ? stillT + DT : 0; if (stillT > 0.3) ctl.shiftDown = !(tick & 1); }
      else if (g < 0) { if (ctl.throttle > 0.5 && slow) ctl.shiftUp = !(tick & 1); else { const b = ctl.brake; ctl.brake = ctl.throttle; ctl.throttle = 0.3 * b; } stillT = 0; }
    }
    const vt = sim.vehicle.telemetry; ctl.toggleXMode = !!vt.drsAvailable && !sim.vehicle.drsOpen && ctl.throttle > 0.95 && ctl.brake < 0.05 && !(tick & 1);
    if (tick % WAKE_EVERY === 0) wake();
    sim.step(DT, ctl); tick++;
    sync();
  }

  // Their slipstream: the wake of every car ahead (their aero-wake.ts), from the cars linkWake() gives this one
  const emit = [];
  function wake() {
    const list = simu.wake; emit.length = 0;
    if (list) for (const w of list) {
      if (w.lc) { emit.push({ sMeters: w.lc.sMeters, lateralOffsetM: w.lc.lateralOffsetM, speedMs: w.lc.vxMs }); continue; }
      const P = w.DynGCg.pos, v = w.DynGC.vel.x; if (!(v > 1)) continue; // another player's car: TORCS's x is the game's z
      locate(T, P.y, P.x, -1, near); emit.push({ sMeters: near.s, lateralOffsetM: -near.d, speedMs: v });
    }
    // their answer can be a frozen object (no car ahead), so the slipstream slider scales a copy
    let st = evaluateAeroWakeDeficit(sim.sMeters, sim.lateralOffsetM, sim.vxMs, emit, T.len); const k = stock ? val('tow') / 100 : 1;
    if (k !== 1) { st = { ...st }; for (const f of Object.keys(st)) if (/Multiplier$/.test(f)) st[f] = 1 - (1 - st[f]) * k; }
    sim.setAeroWakeState(st); simu.towK = st.dragMultiplier;
  }

  // Contact, their solver: with another car simulated here (an AI car), and with another player's car as the room
  // reports it (moved on to now). heading as car.h; yawLeft + turning left; only this car is moved, their browser moves theirs.
  // (the car fields catch up at the next step's sync)
  const touch = other => { const k = other.raw ? resolveSimPair(sim, other.raw) : -1; if (k >= 0) { for (const c of [car, other.car]) { c.hit = Math.max(c.hit, Math.min(1, k / 10)); c.bumped = (c.bumped || 0) + 1; } } return k; }; // bumped: for the tests, as contact.js counts
  function touchRemote(x, z, heading, vx, vz, yawLeft, dt) {
    if (!resolveSimVsRemote(sim, x, sim.worldPosition.y, z, heading, vx, vz, -yawLeft, dt)) return false;
    car.hit = Math.max(car.hit, 0.5); car.bumped = (car.bumped || 0) + 1; return true;
  }

  // Their own driver, at this share of its pace: Auto drive, the slow-down lap, and the AI cars. A race decides each AI
  // car's lane (r.off, metres left of the racing line) and the speed it follows another car at (r.cap): their driver
  // takes both through its traffic hooks. Its own object: the game passes its shared input object in, and a flag left
  // on that would keep their driver on.
  const AUTO = { auto: 1, bias: 0, cap: Infinity };
  const autoInput = (prof, out, pace = 1, P, r) => { AUTO.auto = clamp(pace, 0.3, 1); AUTO.bias = r ? -(r.off || 0) : 0; AUTO.cap = r && r.cap > 0 ? r.cap : Infinity; return AUTO; };

  return { H: DT, car, place, step, autoInput, touch, touchRemote, setSens() {}, works() {}, easyGrass() {}, get sim() { return { simu }; }, human: null, libre: true, tune, get raw() { return sim; } };
}
