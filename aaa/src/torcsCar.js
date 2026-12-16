// The game's car on the ported TORCS physics, driven through TORCS's own human-driver controls
// (key steering ramp, anti-lock brakes, traction control, automatic gearbox).
import { setupXml } from './setups.js';
import { locate, wrapPi } from './track.js';
import { createSim, GfParmGetStr, SEM_COLLISION_XYSCENE } from './torcs/index.js';
import { createHuman } from './torcs/human.js';
import { makeGround } from './torcsGround.js';
import { TORCS_KNOBS, torcsStock, torcsXml, snapTorcs } from './torcsTune.js';
import { CAR_FILE } from './phys.js'; // ?phys=friend: every car in the session is the trial car

const DT = 0.002, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const PRO_GRIP = { mu: 1.75, kDown: 0.005, push: 660 }; // push: the engine's power for the car's weight, W/kg (from how the car gains speed at 240 km/h) // the grip the top level of opponents plans with: about what the car has (tyres 1.6 on a road of 1.1, less under load; downforce measured)

export async function loadTorcs(T, runoff, carXml, simOptions, humanPrefs) {
  const baseXml = carXml || await (await fetch(CAR_FILE)).text(); // TORCS's car1-ow1 with the size of the car model (see the note at the top of that file)
  let setup;
  let xml = baseXml; // the tuning panel (src/tune.js, test copy) may swap in an edited copy: tune below
  const ground = makeGround(T, runoff);
  // the fields the camera, car model, sound and HUD read (same names as the old car.js state), plus per-wheel values
  const car = { x: 0, z: 0, y: 0, h: 0, roll: 0, pitch: 0, vx: 0, vy: 0, r: 0, delta: 0, thr: 0, brk: 0, ax: 0, ay: 0, gear: 1, rpm: 4000, rpmReal: 0,
    shiftT: 0, slipF: 0, slipR: 0, off: false, kerb: 0, hit: 0, idx: 0, s: 0, d: 0, prevS: 0, wheelRot: 0,
    wrot: [0, 0, 0, 0], wsteer: [0, 0, 0, 0], wz: [0, 0, 0, 0], wradius: [0.3, 0.3, 0.3, 0.3], grassWheels: 0,
    axleF: 1.6, axleR: -1.3, // how far each axle is ahead of the point the physics calls the car's position (its centre of gravity)
    prev: { x: 0, y: 0, z: 0, h: 0, roll: 0, pitch: 0 } }; // where the car was one step ago, so the picture can be drawn between steps // wheel order as TORCS: FR, FL, RR, RL
  let sim, human, tick = 0, time = 0, zRest = 0.293, z0 = [0, 0, 0, 0], pvx = 0, pvy = 0;

  // Help for one car over the car everyone else has: { fuel: litres on board (less = lighter), grip: tyre grip x this,
  // drag: air drag x this }. For the AI cars of the top level of opponents only (rivals.js, pro.js), where the best lap on
  // a circuit's leaderboard is out of reach of the plain car; never the player's car. null = the plain car.
  let works = null, plain = null;
  function fit() {
    if (!sim) return; const g = sim.simu, w = works || {};
    g.fuel = w.fuel !== undefined ? w.fuel : plain.fuel; g.aero.SCx2 = plain.scx * (w.drag || 1); g.wheel.forEach((wh, k) => { wh.mu = plain.mu[k] * (w.grip || 1); });
  }
  function setWorks(w) { works = w || null; fit(); }

  function sync() {
    const g = sim.simu, e = sim.car, P = g.DynGCg.pos, pv = car.prev;
    pv.x = car.x; pv.y = car.y; pv.z = car.z; pv.h = car.h; pv.roll = car.roll; pv.pitch = car.pitch;
    car.x = P.y; car.z = P.x; car.h = P.az; car.roll = P.ax; car.pitch = P.ay;
    car.prevS = car.s; locate(T, car.x, car.z, car.idx, car);
    car.y = P.z - zRest;
    car.vx = g.DynGC.vel.x; car.vy = g.DynGC.vel.y; car.r = g.DynGC.vel.az; car.ax = g.DynGC.acc.x; car.ay = g.DynGC.acc.y;
    car.delta = (g.wheel[0].steer + g.wheel[1].steer) / 2; car.thr = e.ctrl.accelCmd; car.brk = e.ctrl.brakeCmd;
    const gear = g.transmission.gearbox.gear;
    car.shiftT = gear !== car.gear ? 0.05 : Math.max(0, car.shiftT - DT); car.gear = gear;
    const en = g.engine;
    car.rpmReal = en.rads * 30 / Math.PI;
    car.rpm = 4000 + clamp((en.rads - en.tickover) / (en.revsLimiter - en.tickover), 0, 1) * 8500; // the rev bar and engine sound expect 4000 to 12500
    const sk = e.priv.skid;
    car.slipF = 0.8 + 2 * Math.max(sk[0], sk[1]); car.slipR = 0.8 + 2 * Math.max(sk[2], sk[3]);
    let grass = 0, kerb = 0, dirt = 0;
    for (let i = 0; i < 4; i++) {
      const w = g.wheel[i], name = w.trkPos.seg ? w.trkPos.seg.name : 'road';
      if (name === 'grass' || name === 'gravel') { grass++; dirt++; } else if (name === 'runoff') grass++; else if (name === 'kerb') kerb++; // a paved run-off is off the road too, but it is not dirt
      car.wrot[i] += w.spinVel * DT; car.wsteer[i] = w.steer; car.wz[i] = w.relPos.z - z0[i];
    }
    car.grassWheels = grass; car.off = dirt >= 3; car.kerb = kerb > 0 && Math.abs(car.vx) > 5 ? 1 : 0;
    car.wheelRot = car.wrot[2];
    car.hit = Math.max(0, car.hit - DT * 3);
    // a barrier takes away half of the speed into it each step it is touched (rebound 0.5), so twice the change is the speed of the hit
    if (g.collision & SEM_COLLISION_XYSCENE) car.hit = Math.max(car.hit, Math.min(1, 2 * Math.hypot(g.DynGCg.vel.x - pvx, g.DynGCg.vel.y - pvy) / 12));
  }

  // How quickly the steering answers the player (the settings screen): keys = how fast a held key turns the wheel, times
  // TORCS's own rate; stick = the power the stick's travel is raised to. Only what the player's hands ask for changes.
  let sens = null;
  let handsK = 1; // the tuning panel's key steering speed, on top of the setting
  function setSens(keys, stick) { sens = { keys, stick }; if (human) human.setSteerSens(keys * handsK, stick); }

  // skillLevel 0 = "rookie", the player setting TORCS ships with (human.xml): tyres keep more grip while sliding
  function place(s, d = 0, turned = 0, speed = 0) { // turned = radians to the left of the track's direction; speed = m/s along the car, for tests
    const i = Math.round(s / T.ds) % T.N;
    ground.reset();
    // fuelFactor 0 (TORCS's own race rule for fuel use): the tank never empties. Every car drives every lap at the weight of a
    // full tank (100 l), so no car runs dry (a tank lasted 15 to 49 laps), and a lap late in a session is driven at the same
    // weight as an early one (on 10 l the car was up to 2.7 s a lap quicker at Monza).
    sim = createSim(setupXml(xml, setup), ground, { skillLevel: 0, fuelFactor: 0, ...simOptions, x: T.z[i] + T.nz[i] * d, y: T.x[i] + T.nx[i] * d, yaw: T.th[i] + turned, speed });
    plain = { fuel: sim.simu.fuel, scx: sim.simu.aero.SCx2, mu: sim.simu.wheel.map(w => w.mu) }; fit();
    human = createHuman(humanPrefs);
    if (sens) human.setSteerSens(sens.keys * handsK, sens.stick); else if (handsK !== 1) human.setSteerSens(handsK, 1);
    human.newRace(sim.car, GfParmGetStr(sim.carHandle, 'Drivetrain', 'type', 'RWD'));
    if (!speed) for (let k = 0; k < 500; k++) sim.step({ brakeCmd: 1, accelCmd: 0, steer: 0, gear: 0 }); // let it settle on its springs with the brakes on, as TORCS does before a start
    const P = sim.simu.DynGCg.pos;
    if (!speed) zRest = P.z - ground.RtTrackHeightG(null, P.x, P.y);
    for (let k = 0; k < 4; k++) { z0[k] = sim.simu.wheel[k].relPos.z; car.wrot[k] = 0; car.wradius[k] = sim.simu.wheel[k].radius; }
    car.axleF = sim.simu.wheel[0].staticPos.x; car.axleR = sim.simu.wheel[2].staticPos.x;
    tick = 0; time = 1.5; car.idx = -1; car.hit = 0; car.gear = 0; bot.still = 0; bot.back = 0;
    sync(); sync(); car.prevS = car.s;
  }

  // One 0.002 s step (hold = true keeps the car on the grid). input: { left, right, accel, brake } key states, or analog { steer (stick, + = right), accelAxis, brakeAxis },
  // or { wheel } = a steering command in [-1, 1] (+ = left) that goes straight to the car (the test driver uses it).
  function step(input, hold) {
    if (hold) { bot.still = 0; bot.back = 0; } // waiting for the lights is not being stuck: without this the driver that drives the AI cars took it for that, and after some waits backed away from the grid when the lights went out
    if ((tick & 1) === 0) {
      const pull = input.help && !hold ? assist(input) : null;
      human.drive(sim.car, input, 2 * DT, time);
      if (input.wheel !== undefined) sim.car.ctrl.steer = input.wheel;
      else if (pull !== null) sim.car.ctrl.steer += (pull - sim.car.ctrl.steer) * 0.6;
      else if (input.help && input.help.keys && !hold && input.steer === undefined) keySteer(sim.car.ctrl, input);
      else if (input.help && input.help.steer === 1 && !hold) { ks = 0; steady(sim.car.ctrl); }
      if (hold) { const c = sim.car.ctrl; c.gear = 0; c.brakeCmd = 1; c.steer = 0; } // waiting for the start lights: out of gear, brakes on, the engine can still be revved
    }
    if (rebuildAt && time >= rebuildAt) rebuild();
    tick++; time += DT;
    pvx = sim.simu.DynGCg.vel.x; pvy = sim.simu.DynGCg.vel.y;
    sim.step();
    sync();
  }

  // Help for a person driving, as the official game's braking assist and steering assist. input.help = { line, brake, steer, pace },
  // steer: 0 = none, 1 = light (see steady), 2 = the wheel is pulled towards the racing line (tests only: no screen offers it).
  // It asks the game's own driver what it would do here at a careful pace. Braking: the brake goes on, and the throttle
  // off, whenever that driver would be braking (the person can still brake earlier or harder). Steering: returns where
  // that driver would hold the wheel, and step() pulls the person's wheel most of the way there.
  const aid = {};
  function assist(input) {
    const h = input.help;
    if (car.vx < 3 || Math.abs(wrapPi(car.h - T.th[car.idx])) > 1.2) return null; // stopped, reversing or turned round: the person has it all
    bot.back = 0; autoInput(h.line.v, aid, h.pace || 0.9, h.line); // pace: how careful a driver is asked (lower brakes earlier)
    if (h.brake && aid.brakeAxis > 0) { input.brakeAxis = Math.max(aid.brakeAxis, input.brakeAxis || 0, input.brake ? 1 : 0); input.accelAxis = 0; }
    return h.steer === 2 && aid.wheel !== undefined ? aid.wheel : null;
  }
  // Light steering help. A keyboard gives full lock (21 degrees) half a second after a key goes down, whatever the speed,
  // and at 200 km/h that is ten times what the tyres can use: the car skids and spins. So (1) a full key press asks only
  // for as much lock as the tyres can use at this speed, and a part press for that share of it; (2) when the car does
  // start to slide, a little opposite lock and less throttle, as a steady driver gives. The car is not steered for the player.
  function steady(ctrl) {
    const v = Math.max(car.vx, 0); if (v < 6) return;
    const grip = 1.5 * (9.81 + 0.0035 * v * v), most = Math.min(1, 1.5 * wheelbase() * grip / (v * v) / steerLock()); // the lock that corners at the tyres' limit, and half as much again
    ctrl.steer *= Math.max(0.07, most);
    const slide = Math.atan2(car.vy, v);
    catchSlide(ctrl, slide);
  }

  // Steering and braking on keys, at the driving levels that steady the steering (help.keys). TORCS's own keyboard steering winds the wheel on
  // for as long as a key is down and snaps it straight when the key comes up, so a corner is driven in taps. Here a key
  // held down asks for the lock that follows the road ahead (or, on a straight or against the bend, a gentle lock for
  // moving across the road); held on for longer it winds on slowly towards the most the tyres can use, and when the key
  // comes up the wheel eases straight. The player still chooses when and which way: with no key down nothing steers.
  // The Keyboard steering setting (sens.keys, 1 = Normal) makes the gentle lock bigger and the winding on sooner and quicker.
  // A slide is caught as in steady().
  let ks = 0, kHeld = 0, kDir = 0; // the wheel as the keys have it (-1..1, + = left); how long the present key has been down; which way it was
  function keySteer(ctrl, input) {
    const dt = 2 * DT, v = Math.max(car.vx, 0), dir = (input.left ? 1 : 0) - (input.right ? 1 : 0), f = (sens ? sens.keys : 1) * handsK;
    const grip = 1.5 * (9.81 + 0.0035 * v * v), most = v < 6 ? 1 : Math.min(1, 1.5 * wheelbase() * grip / (v * v) / steerLock());
    if (!dir) { kHeld = 0; kDir = 0; ks *= Math.exp(-dt / 0.05); if (Math.abs(ks) < 0.002) ks = 0; }
    else {
      kHeld = dir === kDir ? kHeld + dt : 0; kDir = dir;
      const at = (car.s + 4 + v * 0.25) / T.ds, j0 = ((Math.floor(at) % T.N) + T.N) % T.N, fr = at - Math.floor(at), need = Math.atan(wheelbase() * (T.k[j0] * (1 - fr) + T.k[(j0 + 1) % T.N] * fr)) / steerLock(); // the lock that follows the road a quarter of a second ahead
      let target = Math.max(need * dir > 0 ? Math.min(most, Math.abs(need) * KEY_ROAD) : 0, Math.min(0.7, KEY_GENTLE * f) * most);
      if (kHeld > KEY_WAIT / f) target += (most - target) * Math.min(1, (kHeld - KEY_WAIT / f) * f / KEY_WIND);
      ks += clamp(dir * target - ks, -most * dt * f / 0.09, most * dt * f / 0.09);
    }
    ctrl.steer = ks;
    // The brake key is all or nothing, and full braking with the wheel turned spins the car: while the car is cornering the
    // key gives only the braking the tyres have left over (never less than a third). A brake the driving level's help asks for stands.
    if (input.brake && v >= 6) { const use = Math.min(1, v * v * Math.abs(Math.tan(ks * steerLock())) / wheelbase() / (grip / 1.5)); ctrl.brakeCmd = Math.min(ctrl.brakeCmd, Math.max(KEY_BRAKE, Math.sqrt(1 - use * use), input.brakeAxis || 0)); }
    const slide = Math.atan2(car.vy, v);
    if (v >= 6) catchSlide(ctrl, slide);
  }
  // A slide caught with a little opposite lock and less throttle. It fades in between 0.03 and 0.07 rad of slide; it used
  // to switch on whole at 0.05, and a car near the limit crossed that line every few frames, so the front wheels flicked.
  function catchSlide(ctrl, slide) {
    const into = clamp((Math.abs(slide) - 0.03) / 0.04, 0, 1); if (!into) return;
    ctrl.steer = clamp(ctrl.steer + slide * 1.1 / steerLock() * into, -1, 1); ctrl.accelCmd = Math.min(ctrl.accelCmd, 1 - into * (1 - Math.max(0.15, 1 - Math.abs(slide) * 5)));
  }
  const KEY_ROAD = 1.15, KEY_GENTLE = 0.3, KEY_WAIT = 0.45, KEY_WIND = 0.9, KEY_BRAKE = 0.33; // share of the road's own lock; the gentle lock as a share of the most usable; seconds held before winding on, and seconds it takes

  // Test driver: aims at a point ahead on the middle of the road and holds a safe speed.
  const steerLock = () => sim.simu.steer.steerLock, wheelbase = () => sim.simu.wheel[0].staticPos.x - sim.simu.wheel[2].staticPos.x;
  // The driver that takes over in Auto drive (and laps the car in tests). Called every step.
  // prof = speed allowed at each track sample, path = { x, z } to follow in place of the middle of the road (the racing line).
  // From wherever the car is, it first gets itself pointing the right way and back onto the road, the way a person would:
  // backs away if it is stopped against something, turns round if it faces the wrong way, crosses grass gently.
  // lane (opponents in a race use it): { off } = metres to the left of the path to drive at, to go round another car;
  // { cap } = a speed in m/s not to go above, to follow one.
  const bot = { still: 0, back: 0, hand: 0 };
  const HAND = 0.07; // s: how quickly the AI driver's hands follow what it wants on the wheel (a person cannot correct 15 times a second)
  const hands = (out, now) => { bot.hand = now ? out.wheel : bot.hand + (out.wheel - bot.hand) * (1 - Math.exp(-DT / HAND)); out.wheel = bot.hand; return out; };
  function autoInput(prof, out, pace = 0.85, path = T, lane = null) {
    // v = speed along the car, below zero when it is rolling backwards. In TORCS's controls the brake pedal becomes the
    // throttle of reverse gear whenever the car is not moving forwards, so the brake is only ever used while v is well above zero.
    // The top level's plan may itself have wheels off the road (a searched lap, pro.js): such a car is only "off the road"
    // with all four off, far past the edge, or with two or more off somewhere its plan does not go.
    const v = car.vx, rel = wrapPi(car.h - T.th[car.idx]), away = lane && lane.pro ? Math.abs(car.d - path.d[car.idx] - (lane.off || 0)) : 0;
    const offRoad = lane && lane.pro ? car.grassWheels === 4 || Math.abs(car.d) > T.halfW + 2.4 || (car.grassWheels >= 2 && away > 2.6) : car.grassWheels >= 2 || Math.abs(car.d) > T.halfW + 0.5;
    out.accelAxis = 0; out.brakeAxis = 0;
    // stopped but trying to move: nose is against the barrier or the wheels are spinning on the spot. Back away for a moment.
    bot.still = Math.hypot(car.vx, car.vy) < 0.6 && bot.back <= 0 ? bot.still + DT : 0;
    if (bot.still > 1.3) { bot.back = 1.8; bot.still = 0; }
    if (bot.back > 0) {
      bot.back -= DT;
      out.wheel = clamp(rel * 1.5, -1, 1) * (v < -0.5 ? 1 : 0); // while rolling backwards, steering this way swings the nose towards the track's direction
      if (bot.back > 0.3) out.brakeAxis = v > -6 ? 0.7 : 0; else out.accelAxis = 0.5; // reverse with the brake pedal, then stop with the throttle
      return hands(out);
    }
    // rolling backwards without meaning to (after a spin, or taking over from a driver who was reversing): the throttle stops it
    if (v < -1) { out.accelAxis = 0.8; out.wheel = clamp(rel * 1.5, -1, 1); return hands(out); }
    // facing the wrong way: turn round at low speed, swinging the nose across the road rather than at the nearer barrier
    if (Math.abs(rel) > 1.75) {
      out.wheel = Math.abs(rel) > 2.7 ? (car.d > 0 ? -1 : 1) : -Math.sign(rel);
      if (v > 9) out.brakeAxis = 0.5; else out.accelAxis = car.grassWheels >= 2 ? 0.3 : 0.45;
      return hands(out);
    }
    const sp = Math.max(v, 0);
    if (lane && lane.pro && !offRoad) return hands(proHands(prof, out, pace, path, lane, sp), true); // the top level keeps its own hands (its plan was practised with them)
    // The point aimed at, ld metres ahead, slides smoothly along the line: taken between the two samples either side of
    // it, not the nearest one (at low speed it is only about 8 m ahead, and jumping a sample at a time made the wheel
    // flick from side to side).
    const ld = (offRoad ? 16 : 8) + sp * 0.28, at = (car.s + ld) / T.ds, j0 = ((Math.floor(at) % T.N) + T.N) % T.N, j1 = (j0 + 1) % T.N, fr = at - Math.floor(at);
    const off = lane ? lane.off : 0;
    const aim = q => { const home = off && path.d ? path.d[q] : 0, dq = off ? clamp(home + off, 1.15 - T.halfW, T.halfW - 1.15) - home : 0; return [path.x[q] + T.nx[q] * dq, path.z[q] + T.nz[q] * dq]; }; // beside another car, the point aimed at is held on the road (the line may cross the road faster than the car's place beside the other is looked at again)
    const A0 = aim(j0), A1 = aim(j1);
    const px = A0[0] + (A1[0] - A0[0]) * fr - car.x, pz = A0[1] + (A1[1] - A0[1]) * fr - car.z, alpha = wrapPi(Math.atan2(px, pz) - car.h), dist = Math.hypot(px, pz) || 1;
    out.wheel = clamp(Math.atan(2 * wheelbase() * Math.sin(alpha) / dist) / steerLock(), -1, 1);
    let vt = prof[(car.idx + 3 + Math.round(sp * 0.12 / T.ds)) % T.N] * pace, top = 1;
    if (offRoad) { vt = Math.min(vt, 17); top = 0.4; } // on the grass: no more than about 60 km/h and a light foot, or the car spins
    else if (Math.abs(car.d - off - (path.d0 ? path.d0(car.idx) : 0)) > 3) vt = Math.min(vt, 0.8 * vt + 8); // back on the road but not yet on the line: ease up to speed
    // A tyre that is busy cornering has little grip left for driving the car forwards: the harder the corner, the lighter the throttle.
    const bend = Math.abs(path.kap ? path.kap[car.idx] : T.k[car.idx]), cornering = Math.min(1, bend * sp * sp / (1.5 * (9.81 + 0.0035 * sp * sp)));
    top = Math.min(top, Math.max(0.12, Math.sqrt(1 - cornering * cornering)));
    // Away from the ideal line a corner is tighter than the speeds were worked out for: slower, by more the further off and the
    // sharper the corner. And never faster than a car being followed.
    if (lane) { const ahead = path.kap ? Math.max(bend, path.kap[(car.idx + Math.round(sp * 0.9 / T.ds)) % T.N]) : bend; vt *= 1 - Math.min(2.5, Math.abs(off)) * Math.min(0.09, ahead * 12); if (lane.cap < vt) vt = lane.cap; } // nothing is given up on a straight, or a car could never get past another at top speed
    // sliding sideways: ease off and steer into the slide, as a driver does
    const slide = sp > 4 ? Math.atan2(car.vy, sp) : 0;
    if (Math.abs(slide) > 0.06) top = Math.min(top, 0.18);
    const into = clamp((Math.abs(slide) - 0.04) / 0.04, 0, 1); // the opposite lock comes in over a range of slide angles, not all at once at one angle (it flickered on and off there)
    if (into > 0) out.wheel = clamp(out.wheel + into * slide * 1.2 / steerLock(), -1, 1);
    if (sp > vt + 0.5) { if (v > 2.5) out.brakeAxis = clamp((sp - vt) / 6, 0.1, 1); } else out.accelAxis = clamp((vt - sp) / 3, Math.min(0.15, top), top);
    return hands(out);
  }

  // The hands of the top level of opponents (lane.pro; rivals.js). The same car on the same physics: what differs is that
  // prof is a plan this driver has practised on this circuit (tools/circuits/practice.mjs), close to what the car can
  // really do, so it has to be followed closely. The brake goes on by as much as the plan itself slows at this point
  // (the usual driver brakes only once it is over the plan's speed, which is late), the wheel is also pulled by how far
  // the car is from its line, and the throttle is shared with cornering by the car's real grip.
  function proHands(prof, out, pace, path, lane, sp) {
    const N = T.N, off = lane.off || 0, j = (car.idx + Math.round((7 + sp * 0.25) / T.ds)) % N;
    // Off its line to go round a car, the point it aims at is held on the road: the line may cross from one edge to the other
    // faster than the car's place beside it is looked at again, and at speed an aim past the edge is a car on the grass.
    const dj = off ? clamp(path.d[j] + off, Math.min(1.15 - T.halfW, path.d[j]), Math.max(T.halfW - 1.15, path.d[j])) : 0, ax = off ? T.x[j] + T.nx[j] * dj : path.x[j], az = off ? T.z[j] + T.nz[j] * dj : path.z[j];
    const px = ax - car.x, pz = az - car.z, alpha = wrapPi(Math.atan2(px, pz) - car.h), dist = Math.hypot(px, pz) || 1;
    const err = path.d[car.idx] + off - car.d; // above zero: the line is to the left of the car
    out.wheel = clamp((Math.atan(2 * wheelbase() * Math.sin(alpha) / dist) + Math.atan(0.9 * err / (sp + 8)) * 0.6) / steerLock(), -1, 1);
    const bend = path.kap[car.idx], ahead = Math.max(bend, path.kap[(car.idx + Math.round(sp * 0.9 / T.ds)) % N]);
    // Off its line to go round a car, a bend is tighter than the plan was made for: slower, by more the further off and the
    // sharper the bend. On a straight nothing is taken off (the usual driver gives up 5% there, and so cannot pass at top speed).
    const give = lane.slow || 0.09, k = pace * (1 - Math.min(2.5, Math.abs(off)) * Math.min(give, ahead * 12)); // lane.slow: racing the player's car for a corner, it gives up less (rivals.js)
    const i = (car.idx + 2 + Math.round(sp * 0.06 / T.ds)) % N, vn = prof[(i + 1) % N] * k, grip = PRO_GRIP.mu * (works && works.grip || 1) * (9.81 + PRO_GRIP.kDown * sp * sp);
    let vt = prof[i] * k, slowing = (vt * vt - vn * vn) / (2 * T.ds); // how hard the plan slows here, m/s2
    if (lane.cap < vt) { vt = lane.cap; slowing = 0; } // following a car: its speed, not the plan's
    const cornering = Math.min(1, bend * sp * sp / grip); let top = Math.max(0.12, Math.sqrt(1 - cornering * cornering));
    // A plan made with path.full (lap-search.mjs): at speed the engine can only use a small share of the tyres' grip, so the
    // throttle is held back only by as much of that share as the cornering leaves (a person keeps it flat through a fast bend;
    // the rule above lifted there). At low speed it comes to the same thing as the rule above.
    if (path.full) top = Math.max(0.12, Math.min(1, top / Math.min(1, PRO_GRIP.push / (Math.max(sp, 1) * grip)))); // push / (speed x grip): the share of the grip full throttle takes at this speed (all of it at low speed)
    const slide = sp > 4 ? Math.atan2(car.vy, sp) : 0;
    if (Math.abs(slide) > 0.06) { top = Math.min(top, 0.25); out.wheel = clamp(out.wheel + slide * 1.2 / steerLock(), -1, 1); }
    const want = clamp(slowing / grip, 0, 1) + (sp - vt) / 2.5; // the share of the grip the plan uses to slow here, plus catching up with it
    if ((slowing > 1.5 && want > 0.03) || sp > vt + 0.8) { if (car.vx > 2.5) out.brakeAxis = clamp(want, 0.05, 1); } else out.accelAxis = clamp((vt - sp) / 2, Math.min(0.15, top), top);
    return out;
  }

  // The tuning panel (src/tune.js, test copy only): numbers in the car file, applied by making the car again from the
  // edited file where it is, at its speed, a quarter of a second after the last change (a slider being dragged changes
  // many times). The cars nobody tunes keep the file as it is.
  const stock = torcsStock(baseXml); let tuned = {}, rebuildAt = 0;
  // The new car takes over the old one's motion: where it is and how it moves, every wheel's spin and suspension, the
  // engine's revs, the gear and the clutch. Only numbers are copied, into fields the new car has; its own masses, grips
  // and sizes (the edited file) stay its own.
  const MOVING = ['DynGC', 'DynGCg', 'preDynGC', 'corner', 'trkPos', 'speed', 'airSpeed2', 'Cosz', 'Sinz', 'worldPosX', 'worldPosY', 'publishedPosX', 'publishedPosY', 'restPos'];
  const WHEEL = ['susp', 'relPos', 'bodyVel', 'spinVel', 'prespinVel', 'spinTq', 'rideHeight', 'zRoad', 'worldPosX', 'worldPosY', 'worldPosZ', 'state', 'steer', 'sa', 'sx', 'trkPos', 'forces', 'rel_vel', 'axleFz', 'preFn', 'preFt'];
  function copyNums(from, to, depth = 0) {
    if (!from || !to || typeof from !== 'object' || depth > 4) return;
    for (const k of Object.keys(to)) {
      const f = from[k];
      if (typeof f === 'number' && typeof to[k] === 'number') to[k] = f;
      else if (k === 'seg' && f) to[k] = f;
      else if (f && typeof f === 'object' && to[k] && typeof to[k] === 'object') copyNums(f, to[k], depth + 1);
    }
  }
  function carry(from, to) {
    const a = from.simu, b = to.simu;
    for (const k of MOVING) if (k in a) { if (typeof a[k] === 'number') b[k] = a[k]; else copyNums(a[k], b[k]); }
    a.wheel.forEach((w, i) => { for (const k of WHEEL) if (k in w) { if (typeof w[k] === 'number') b.wheel[i][k] = w[k]; else copyNums(w[k], b.wheel[i][k]); } });
    b.engine.rads = a.engine.rads;
    const ta = a.transmission, tb = b.transmission;
    tb.gearbox.gear = ta.gearbox.gear; copyNums(ta.clutch, tb.clutch); tb.curOverallRatio = tb.overallRatio[tb.gearbox.gear + 1]; tb.curI = ta.curI;
    ta.differential.forEach((d, k) => { for (const f of ['in', 'feedBack']) copyNums(d[f], tb.differential[k][f]); d.inAxis.forEach((x, j) => copyNums(x, tb.differential[k].inAxis[j])); d.outAxis.forEach((x, j) => copyNums(x, tb.differential[k].outAxis[j])); });
    to.car.priv.gear = from.car.priv.gear; copyNums(from.car.ctrl, to.car.ctrl); copyNums(from.car.pub, to.car.pub);
  }
  function rebuild() {
    rebuildAt = 0; const next = torcsXml(baseXml, { ...stock, ...tuned }, stock); if (next === xml || !sim) { xml = next; return; }
    xml = next; const old = sim, P = old.simu.DynGCg.pos;
    sim = createSim(xml, ground, { skillLevel: 0, fuelFactor: 0, ...simOptions, x: P.x, y: P.y, yaw: P.az, speed: old.simu.DynGC.vel.x });
    carry(old, sim);
    plain = { fuel: sim.simu.fuel, scx: sim.simu.aero.SCx2, mu: sim.simu.wheel.map(w => w.mu) }; fit();
  }
  const tune = {
    knobs: TORCS_KNOBS, stock, get values() { return Object.fromEntries(TORCS_KNOBS.map(k => [k.key, tuned[k.key] ?? stock[k.key]])); }, get pending() { return false; },
    set(vals) {
      const took = {};
      for (const [k, v] of Object.entries(vals || {})) { const x = snapTorcs(k, v); if (x !== null) { tuned[k] = x; took[k] = x; } }
      if ('keys' in took) { handsK = took.keys / 100; if (sens) setSens(sens.keys, sens.stick); else if (human) human.setSteerSens(handsK, 1); }
      if (Object.keys(took).some(k => k !== 'keys')) rebuildAt = time + 0.25;
      return took;
    },
    reset() { tuned = {}; handsK = 1; if (sens) setSens(sens.keys, sens.stick); rebuildAt = time + 0.25; },
    get live() { return sim && { mu: sim.simu.wheel.map(w => +w.mu.toFixed(3)), handsK, file: xml !== baseXml }; },
  };
  return { H: DT, car, setSetup(v) { setup = v; }, place, step, autoInput, setSens, works: setWorks, tune, easyGrass: on => ground.easyGrass(on), get sim() { return sim; }, get human() { return human; } };
}
