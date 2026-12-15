// Braking, measured wheel by wheel. It changes nothing in the game: it only drives the physics and prints numbers.
//   node tools/physics/brake-check.mjs            both cars (stock all-wheel drive, eight-speed trial)
//   node tools/physics/brake-check.mjs eight      one car        PART=straight|repeat|sweep|t1 runs one part
// Parts:
//   straight  stops on a flat straight: the full pedal with the game's anti-lock brakes (the test eight-check.mjs has),
//             the full pedal without them, and threshold braking (the pedal held where the most-slipping wheel sits at a
//             chosen slip). Per wheel: most slip, seconds locked. Also brake demand, distance, time, peak and mean g, yaw.
//   repeat    the same stops begun a few steps apart and from different places across the road: how much they vary.
//   sweep     threshold braking at each slip from 3% to 20%: where this tyre stops shortest.
//   tyre      the tyre's grip at each slip, as the game runs it (TORCS's "rookie" rule) and without that rule.
//   keys      the brake key and a steering key held together at 250 km/h: what the anti-lock rule does to the brake. It reads
//             TORCS's own key steering (which winds to full lock in 0.8 s), not the wheel the car is really given (keySteer).
//   lap       (only when asked: PART=lap) a flying lap of Monza on the game's own driver, and seconds with four wheels off.
//   t1        Monza's first corner from full speed: the latest place each way of braking can start and still make it,
//             on analog controls and on keys (a phone's buttons press the same keys, src/touch.js).
// Reference: LibreCorsa's LC26 test (scripts/lib/lc26-measure.ts at 9c0b432) starts at 300 km/h, holds 60% throttle for
// 0.5 s, then holds the pedal where the most-slipping wheel sits at 7%; it accepts 80 to 92 m and a 4.5 to 5.0 g peak on
// discs at 250 C. Differences here: no brake heat, no brake-by-wire lag, fixed drag, TORCS's "rookie" tyre rule.
// The threshold pedal below is our own (a PI rule on slip seen 10 ms ahead), not theirs.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const variant = process.argv[2];
if (!variant) {
  for (const name of ['stock', 'eight']) execFileSync(process.execPath, [fileURLToPath(import.meta.url), name], { stdio: 'inherit' });
  process.exit(0);
}
globalThis.location = { search: '?phys=' + variant };
const { loadTorcs } = await import('../../src/torcsCar.js');
const { buildTrack, fitRunoff } = await import('../../src/track.js');
const { raceLine } = await import('../../src/raceline.js');
const { awdXml, EIGHT, CAR_FILE } = await import('../../src/phys.js');
const base = readFileSync(new URL('../../public' + CAR_FILE, import.meta.url), 'utf8'), xml = EIGHT ? base : awdXml(base);
const PART = process.env.PART || 'tyre,straight,repeat,sweep,keys,t1', has = p => PART.split(',').includes(p);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, f = (v, n = 1) => Number.isFinite(v) ? v.toFixed(n) : '-';
const pad = (s, n) => String(s).padEnd(n), lpad = (s, n) => String(s).padStart(n);
// SKILL=3: TORCS's "pro" tyre rule (a sliding tyre gets no extra grip) in place of the "rookie" rule the game runs. For measuring only.
const SIM = process.env.SKILL ? { skillLevel: +process.env.SKILL } : undefined;
const G = 9.81, H = 0.002, FROM = EIGHT ? 300 : 280, TO = 100, LOCK = 0.9, DEEP = 0.2;
const out = { car: variant, from: FROM, to: TO };

// The pedal a careful right foot gives: up while the most-slipping wheel is under the target, down when over, looking
// 10 ms ahead so it does not hunt. Called once a step with the largest slip of the four wheels.
function footAt(target) {
  let hold = 1, last = 0, rate = 0;
  return slip => {
    rate += ((slip - last) / H - rate) * 0.25; last = slip;
    const err = target - (slip + rate * 0.010);
    hold = clamp(hold + clamp(err * 9, -12, 5) * H, 0.15, 1);
    return clamp(hold + err * 1.5, 0.1, 1);
  };
}

// What is recorded while the brakes are on. w = the four wheels (front right, front left, rear right, rear left).
function meter() {
  const m = { n: 0, lock: [0, 0, 0, 0], deep: [0, 0, 0, 0], most: [0, 0, 0, 0], ped: 0, peak: 0, peak50: 0, yaw: 0, yawRate: 0, drift: 0, win: [], sum: 0 };
  m.add = (c, w, h0, d0) => {
    m.n++; m.ped += c.brk;
    for (let i = 0; i < 4; i++) { const s = w[i].sx; if (s > LOCK) m.lock[i] += H; if (s > DEEP) m.deep[i] += H; if (Math.abs(s) > m.most[i]) m.most[i] = Math.abs(s); }
    const g = -c.ax / G; m.peak = Math.max(m.peak, g); m.win.push(g); m.sum += g;
    if (m.win.length > 25) m.sum -= m.win.shift();
    if (m.win.length === 25) m.peak50 = Math.max(m.peak50, m.sum / 25);
    m.yaw = Math.max(m.yaw, Math.abs(c.h - h0)); m.yawRate = Math.max(m.yawRate, Math.abs(c.r)); m.drift = Math.max(m.drift, Math.abs(c.d - d0));
  };
  return m;
}
const row = (name, r) => pad(name, 44) + lpad(f(r.v0), 7) + lpad(f(r.dist), 8) + lpad(f(r.time, 2), 7) + lpad(f(r.peak, 2), 7) + lpad(f(r.peak50, 2), 7) + lpad(f(r.mean, 2), 7) + lpad(f(r.ped, 2), 7)
  + lpad(f(Math.max(r.most[0], r.most[1]) * 100, 0) + '/' + f(Math.max(r.most[2], r.most[3]) * 100, 0), 9) + lpad(f(Math.max(r.lock[0], r.lock[1]), 2) + '/' + f(Math.max(r.lock[2], r.lock[3]), 2), 11)
  + lpad(f(Math.max(r.deep[0], r.deep[1]), 2) + '/' + f(Math.max(r.deep[2], r.deep[3]), 2), 11) + lpad(f(r.yaw * 180 / Math.PI, 1), 6) + lpad(f(r.drift, 2), 7);
const head = pad('', 44) + lpad('from', 7) + lpad('metres', 8) + lpad('s', 7) + lpad('peak g', 7) + lpad('g 50ms', 7) + lpad('mean g', 7) + lpad('pedal', 7) + lpad('slip% F/R', 9) + lpad('locked F/R', 11) + lpad('>20% F/R', 11) + lpad('yaw', 6) + lpad('drift', 7);

const straight = buildTrack({ width: 16, pts: [[0, -2000, 0], [0, 0, 0], [0, 2000, 0], [0, 4000, 0], [0, 6000, 0], [0, 8000, 0], [1000, 8000, 0], [1000, 4000, 0], [1000, 0, 0], [1000, -2000, 0]] });
const keepStraight = (c, d0) => clamp(-0.024 * (c.d - d0) - 0.6 * c.h, -0.15, 0.15);

// One stop on the straight. o: abs (anti-lock on), how ('key' = the brake key, 'pedal' = full analog pedal, 'foot' = threshold),
// slip (the threshold's target), lead ('lc' = 60% throttle for 0.5 s before the brake, as LibreCorsa's test), wait (steps the
// brake comes on after the mark), d0 (metres left of the road's middle), go (km/h at which the run-up ends).
async function stop(o) {
  const tc = await loadTorcs(straight, 11, xml, SIM), c = tc.car, d0 = o.d0 || 0; tc.place(2500, d0);
  const w = () => tc.sim.simu.wheel;
  let n = 0;
  while (c.vx * 3.6 < (o.go || FROM) && n++ < 30000) tc.step({ accel: true, wheel: keepStraight(c, d0) });
  if (c.vx * 3.6 < (o.go || FROM)) return null;
  if (o.lead === 'lc') for (let k = 0; k < 250; k++) tc.step({ accelAxis: 0.6, wheel: keepStraight(c, d0) });
  for (let k = 0; k < (o.wait || 0); k++) tc.step({ accel: true, wheel: keepStraight(c, d0) });
  tc.human.HCtx.ParamAbs = o.abs ? 1 : 0;
  const v0 = c.vx, s0 = c.s, h0 = c.h, m = meter(), foot = o.how === 'foot' ? footAt(o.slip || 0.07) : null, inp = {};
  let k = 0;
  for (; k < 6000 && c.vx * 3.6 > TO; k++) {
    inp.wheel = keepStraight(c, d0); inp.brake = o.how === 'key'; inp.brakeAxis = undefined;
    if (o.how === 'pedal') inp.brakeAxis = 1;
    else if (foot) inp.brakeAxis = foot(Math.max(...w().map(x => Math.abs(x.sx))));
    tc.step(inp); m.add(c, w(), h0, d0);
  }
  const dist = c.s - s0, time = k * H;
  return { v0: v0 * 3.6, dist, time, peak: m.peak, peak50: m.peak50, mean: (v0 * v0 - c.vx * c.vx) / (2 * dist) / G, ped: m.ped / m.n, most: m.most, lock: m.lock, deep: m.deep, yaw: m.yaw, drift: m.drift, done: c.vx * 3.6 <= TO };
}
// the run-up speed from which 0.5 s at 60% throttle ends at FROM (it differs per car: the throttle may hold, gain or lose speed)
async function lcGo() {
  let lo = FROM - 12, hi = FROM + 12;
  for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2, r = await stop({ abs: 0, how: 'pedal', lead: 'lc', go: mid }); if (!r || r.v0 > FROM) hi = mid; else lo = mid; }
  return (lo + hi) / 2;
}

console.log('\n==== ' + variant + ' car' + (SIM ? ' with TORCS skill level ' + SIM.skillLevel : '') + ': ' + (EIGHT ? 'eight-speed trial, rear-wheel drive' : 'stock, all-wheel drive') + ' ====');
{
  const tc = await loadTorcs(straight, 11, xml, SIM); tc.place(2500, 0);
  const s = tc.sim.simu, w = s.wheel, b = s.brkSyst, fT = w[0].brake.coeff * b.coeff * b.rep, rT = w[2].brake.coeff * b.coeff * (1 - b.rep);
  out.brakes = { massKg: s.mass + s.fuel * 0.75, frontShare: fT / (fT + rT), frontNm: fT, rearNm: rT, mostForceN: 2 * (fT / w[0].radius + rT / w[2].radius) };
  console.log('Brakes at full pedal: ' + f(fT, 0) + ' N m a front wheel, ' + f(rT, 0) + ' N m a rear wheel (' + f(100 * fT / (fT + rT), 0) + '% of the torque at the front), '
    + f(out.brakes.mostForceN, 0) + ' N at the road if no wheel slips = ' + f(out.brakes.mostForceN / out.brakes.massKg / G, 2) + ' g on ' + f(out.brakes.massKg, 0) + ' kg (car ' + s.mass + ' kg + ' + s.fuel + ' l of fuel)');
}

if (has('tyre')) {
  // wheel.js, the "magic formula": grip = sin(C atan(B s (1 - E) + E atan(B s))) x (1 + s x skid), s = slip (1 = locked).
  // skid is 0.40 at the skill level the game runs (0, "rookie") and 0 at TORCS's "pro" level.
  const tc = await loadTorcs(straight, 11, xml, SIM); tc.place(2500, 0);
  const w = tc.sim.simu.wheel[0], grip = (s, skid) => Math.sin(w.mfC * Math.atan(w.mfB * s * (1 - w.mfE) + w.mfE * Math.atan(w.mfB * s))) * (1 + s * skid);
  const slips = [0.03, 0.05, 0.07, 0.10, 0.15, 0.20, 0.30, 0.50, 1.00];
  let top = 0, at = 0; for (let s = 0.005; s <= 1; s += 0.005) if (grip(s, 0) > top) { top = grip(s, 0); at = s; }
  out.tyre = { peakSlipNoRule: at, slips, game: slips.map(s => grip(s, 0.4)), noRule: slips.map(s => grip(s, 0)) };
  console.log('\nTyre grip at each slip, 1.00 = the most this tyre gives without the rookie rule (that is at ' + f(at * 100, 0) + '% slip)');
  console.log(pad('slip', 22) + slips.map(s => lpad(f(s * 100, 0) + '%', 7)).join(''));
  console.log(pad('as the game runs it', 22) + slips.map(s => lpad(f(grip(s, 0.4) / top, 2), 7)).join(''));
  console.log(pad('without that rule', 22) + slips.map(s => lpad(f(grip(s, 0) / top, 2), 7)).join(''));
}

if (has('straight')) {
  console.log('\nStops on a flat straight, ' + FROM + ' to ' + TO + ' km/h' + (EIGHT ? '' : ' (this car tops out at 289 km/h, so 300 cannot be tested)'));
  console.log(head);
  const go = await lcGo(), rows = [
    ['brake key, anti-lock on (as eight-check)', { abs: 1, how: 'key' }],
    ['full analog pedal, anti-lock on', { abs: 1, how: 'pedal' }],
    ['full analog pedal, anti-lock OFF', { abs: 0, how: 'pedal' }],
    ['brake key, anti-lock OFF', { abs: 0, how: 'key' }],
    ['threshold 7% slip, anti-lock off', { abs: 0, how: 'foot', slip: 0.07 }],
    ['threshold 7%, anti-lock on', { abs: 1, how: 'foot', slip: 0.07 }],
    ['LibreCorsa lead-in, threshold 7%', { abs: 0, how: 'foot', slip: 0.07, lead: 'lc', go }],
    ['LibreCorsa lead-in, full pedal + anti-lock', { abs: 1, how: 'pedal', lead: 'lc', go }]
  ];
  out.straight = {};
  for (const [name, o] of rows) { const r = await stop(o); out.straight[name] = r; console.log(r ? row(name, r) + (r.done ? '' : '   did not reach ' + TO) : pad(name, 44) + ' never reached ' + FROM); }
}

if (has('sweep')) {
  console.log('\nThreshold braking at each slip (anti-lock off), ' + FROM + ' to ' + TO + ' km/h');
  console.log(head);
  out.sweep = {};
  for (const slip of [0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.10, 0.12, 0.15, 0.20]) { const r = await stop({ abs: 0, how: 'foot', slip }); out.sweep[slip] = r; console.log(row('held at ' + f(slip * 100, 0) + '% slip', r)); }
}

if (has('repeat')) {
  console.log('\nThe same stop begun 0 to 9 steps (0 to 18 ms) late and from 3 m either side of the middle: shortest, longest, spread');
  out.repeat = {};
  for (const [name, o] of [['full pedal, anti-lock on', { abs: 1, how: 'pedal' }], ['full pedal, anti-lock OFF', { abs: 0, how: 'pedal' }], ['threshold 7%, anti-lock off', { abs: 0, how: 'foot', slip: 0.07 }]]) {
    const ds = [], gs = [], yaws = [];
    for (const d0 of [-3, 0, 3]) for (let wait = 0; wait < 10; wait += d0 ? 3 : 1) { const r = await stop({ ...o, d0, wait }); ds.push(r.dist); gs.push(r.peak50); yaws.push(r.yaw * 180 / Math.PI); }
    const lo = Math.min(...ds), hi = Math.max(...ds);
    out.repeat[name] = { runs: ds.length, shortest: lo, longest: hi, peak50: [Math.min(...gs), Math.max(...gs)], yawMost: Math.max(...yaws) };
    console.log(pad(name, 44) + ds.length + ' runs: ' + f(lo) + ' to ' + f(hi) + ' m (spread ' + f(hi - lo, 2) + ' m), peak g over 50 ms ' + f(Math.min(...gs), 2) + ' to ' + f(Math.max(...gs), 2) + ', most yaw ' + f(Math.max(...yaws), 1) + ' deg');
  }
}

if (has('keys')) {
  console.log('\nBrake key and a steering key held together from 250 km/h on a straight (keys or a phone\'s buttons)');
  console.log(pad('', 44) + ['0.1 s', '0.2 s', '0.3 s', '0.4 s', '0.5 s', '0.6 s'].map(x => lpad(x, 17)).join('') + lpad('km/h lost in 0.5 s', 20));
  const line = raceLine(straight); out.keys = {};
  for (const [name, abs, keys] of [['steadied keys, anti-lock on (the default)', 1, true], ['steadied keys, anti-lock OFF', 0, true], ['TORCS\'s own keys, anti-lock on', 1, false], ['TORCS\'s own keys, anti-lock OFF', 0, false]]) {
    const tc = await loadTorcs(straight, 11, xml, SIM), c = tc.car; tc.place(2500, 0);
    let n = 0; while (c.vx * 3.6 < 250 && n++ < 30000) tc.step({ accel: true, wheel: keepStraight(c, 0) });
    tc.human.HCtx.ParamAbs = abs;
    const help = keys ? { line, brake: false, steer: 1, keys: true, pace: 1 } : null, lock = tc.sim.simu.steer.steerLock, v0 = c.vx * 3.6, cells = []; let lost = 0;
    for (let k = 1; k <= 300; k++) {
      tc.step({ brake: true, left: true, right: false, accel: false, help });
      if (k % 50 === 0) cells.push(f(c.brk, 2) + '  ' + f(tc.human.HCtx.prevLeftSteer, 2) + '/' + f(c.delta / lock, 2));
      if (k === 250) lost = v0 - c.vx * 3.6;
    }
    out.keys[name] = { cells, lost };
    console.log(pad(name, 44) + cells.map(x => lpad(x, 17)).join('') + lpad(f(lost), 20));
  }
  console.log('   each cell: the brake the car gets (1 = full), then the steering the anti-lock rule reads / the steering the car is given (1 = full lock)');
}

if (has('lap')) {
  const T = fitRunoff(buildTrack(JSON.parse(readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8')))), line = raceLine(T);
  const tc = await loadTorcs(T, 11, xml, SIM), c = tc.car, own = {}; tc.place(T.len - 26, 0);
  let laps = 0, start = 0, off = 0, top = 0; out.lap = [];
  for (let i = 0; i < 200000 && laps < 4; i++) {
    tc.step(tc.autoInput(line.v, own, 1, line));
    if (c.grassWheels === 4) off += H;
    top = Math.max(top, c.vx * 3.6);
    if (c.prevS > T.len * 0.75 && c.s < T.len * 0.25 && c.vx > 0) { if (laps) { out.lap.push({ time: (i - start) * H, off, top }); console.log('Monza lap ' + laps + ' on the game\'s own driver: ' + f((i - start) * H, 3) + ' s, top ' + f(top, 1) + ' km/h, four wheels off for ' + f(off, 2) + ' s'); } laps++; start = i; off = top = 0; }
  }
  if (laps < 4) console.log('Monza: the driver did not finish three laps (' + (laps - 1) + ' done)');
}

if (has('t1')) {
  const T = fitRunoff(buildTrack(JSON.parse(readFileSync(new URL('../../public/circuits/monza.json', import.meta.url), 'utf8')))), line = raceLine(T);
  // the first corner: the slowest point of the plan in the first 1,200 m
  let apex = 0; for (let i = 1; i < Math.round(1200 / T.ds); i++) if (line.v[i] < line.v[apex]) apex = i;
  const sApex = apex * T.ds, sFrom = sApex - 420, sEnd = sApex + 160, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  // A flying lap on the game's own driver, then the corner under test. o: how ('auto' = that driver all the way; else as
  // stop()), abs, keys (steer and brake with keys, the way a keyboard or a phone's buttons do), at = where the brake goes on.
  async function corner(o) {
    const tc = await loadTorcs(T, 11, xml, SIM), c = tc.car, own = {}, inp = {}, help = { line, brake: false, steer: 1, keys: true, pace: 1 }; tc.place(T.len - 26, 0);
    const w = () => tc.sim.simu.wheel;
    let laps = 0, n = 0;
    for (; n < 120000; n++) {
      tc.step(tc.autoInput(line.v, own, 1, line));
      if (c.prevS > T.len * 0.75 && c.s < T.len * 0.25 && c.vx > 0) laps++;
      if (laps === 2 && c.s >= sFrom) break;
    }
    tc.human.HCtx.ParamAbs = o.abs ? 1 : 0;
    const m = meter(), foot = o.how === 'foot' ? footAt(o.slip || 0.07) : null, t0 = n, vIn = c.vx * 3.6;
    let braking = false, done = false, on = 0, off4 = 0, spun = false, vMin = 1e9, wide = 0, press = 0, sOn = 0, k = 0, hit = 0;
    for (; k < 15000 && c.s < sEnd && c.s >= sFrom - 5; k++) {
      tc.autoInput(line.v, own, 1, line);
      const plan = line.v[c.idx];
      if (o.how === 'auto') { inp.wheel = own.wheel; inp.accelAxis = own.accelAxis; inp.brakeAxis = own.brakeAxis; inp.accel = inp.brake = inp.left = inp.right = false; inp.help = null; if (!sOn && own.brakeAxis > 0.05) sOn = c.s; }
      else {
        if (!braking && !done && c.s >= o.at) { braking = true; sOn = c.s; }
        if (braking && c.vx <= plan + 0.5) { braking = false; done = true; }
        inp.accelAxis = inp.brakeAxis = inp.wheel = undefined; inp.accel = inp.brake = inp.left = inp.right = false; inp.help = null;
        if (o.keys) {
          // a person on keys: looks every tenth of a second and holds the key until the car points at the line ahead
          const j = (c.idx + Math.round((10 + Math.max(0, c.vx) * 0.35) / T.ds)) % T.N, aim = wrap(Math.atan2(line.x[j] - c.x, line.z[j] - c.z) - c.h);
          if (k % 50 === 0) press = aim > 0.03 ? 1 : aim < -0.03 ? -1 : 0;
          inp.left = press > 0; inp.right = press < 0; inp.help = help;
          if (braking) inp.brake = true; else if (done) { inp.accel = own.accelAxis > 0.3; inp.brake = own.brakeAxis > 0.5; } else inp.accel = true;
        } else {
          inp.wheel = own.wheel;
          if (braking) inp.brakeAxis = foot ? foot(Math.max(...w().map(x => Math.abs(x.sx)))) : 1;
          else if (done) { inp.accelAxis = own.accelAxis; inp.brakeAxis = own.brakeAxis; } else inp.accelAxis = 1;
        }
      }
      tc.step(inp);
      if (braking || (o.how === 'auto' && c.brk > 0.05)) { m.add(c, w(), c.h, c.d); on += H; }
      if (c.grassWheels === 4) off4 += H;
      if (Math.abs(wrap(c.h - T.th[c.idx])) > 0.9) spun = true;
      hit = Math.max(hit, c.hit || 0);
      if (c.s < sApex + 60) vMin = Math.min(vMin, c.vx * 3.6);
      wide = Math.max(wide, Math.abs(c.d - line.d[c.idx]));
    }
    const made = c.s >= sEnd && !off4 && !spun && hit < 0.05;
    return { made, time: k * H, before: sApex - sOn, vIn, vMin, wide, off4, spun, on, most: m.most, lock: m.lock, deep: m.deep, peak50: m.peak50, yawRate: m.yawRate, ped: m.n ? m.ped / m.n : 0 };
  }
  // the latest brake point that still makes the corner (no four wheels off, no spin, no barrier), to the nearest metre
  async function latest(o) {
    let lo = sApex - 400, hi = sApex - 20, best = await corner({ ...o, at: lo });
    if (!best.made) return { ...best, none: true };
    while (hi - lo > 1) { const mid = (lo + hi) / 2, r = await corner({ ...o, at: mid }); if (r.made) { lo = mid; best = r; } else hi = mid; }
    return best;
  }
  console.log('\nMonza, first corner (slowest point of the plan ' + f(sApex, 0) + ' m after the line, ' + f(line.v[apex] * 3.6, 0) + ' km/h). Timed from ' + f(sFrom, 0) + ' m to ' + f(sEnd, 0) + ' m.');
  console.log(pad('', 50) + lpad('arrives', 8) + lpad('brakes at', 10) + lpad('time s', 8) + lpad('slowest', 8) + lpad('wide m', 7) + lpad('g 50ms', 7) + lpad('pedal', 7) + lpad('slip% F/R', 10) + lpad('locked F/R', 11) + lpad('>20% F/R', 11) + lpad('yaw/s', 7));
  const show = (name, r) => console.log(pad(name, 50) + lpad(f(r.vIn, 0), 8) + lpad(r.none ? 'never' : f(r.before, 0) + ' m', 10) + lpad(f(r.time, 2), 8) + lpad(f(r.vMin, 0), 8) + lpad(f(r.wide, 1), 7) + lpad(f(r.peak50, 2), 7) + lpad(f(r.ped, 2), 7)
    + lpad(f(Math.max(r.most[0], r.most[1]) * 100, 0) + '/' + f(Math.max(r.most[2], r.most[3]) * 100, 0), 10) + lpad(f(Math.max(r.lock[0], r.lock[1]), 2) + '/' + f(Math.max(r.lock[2], r.lock[3]), 2), 11)
    + lpad(f(Math.max(r.deep[0], r.deep[1]), 2) + '/' + f(Math.max(r.deep[2], r.deep[3]), 2), 11) + lpad(f(r.yawRate * 180 / Math.PI, 0), 7) + (r.none ? '   does not make the corner even braking 400 m before it' + (r.spun ? ' (spins)' : r.off4 ? ' (off the road)' : '') : ''));
  out.t1 = {};
  const ref = await corner({ how: 'auto', abs: 1 }); out.t1['the game\'s own driver'] = ref; show('the game\'s own driver (brakes by its plan)', ref);
  for (const [name, o] of [
    ['analog: full pedal, anti-lock on', { abs: 1, how: 'pedal' }],
    ['analog: full pedal, anti-lock OFF', { abs: 0, how: 'pedal' }],
    ['analog: threshold 7%, anti-lock off', { abs: 0, how: 'foot', slip: 0.07 }],
    ['keys or touch: brake key, anti-lock on', { abs: 1, how: 'key', keys: true }],
    ['keys or touch: brake key, anti-lock OFF', { abs: 0, how: 'key', keys: true }]
  ]) {
    const r = await latest(o); out.t1[name] = r; show(name + ', latest', r);
    if (r.none) continue;
    // the quickest: every 5 m from the latest point back to 80 m earlier
    let best = r; for (let back = 5; back <= 80; back += 5) { const q = await corner({ ...o, at: sApex - r.before - back }); if (q.made && q.time < best.time) best = q; }
    out.t1[name + ', quickest'] = best; show('   quickest', best);
  }
}
if (process.env.JSON_OUT) (await import('node:fs')).writeFileSync(process.env.JSON_OUT + '-' + variant + '.json', JSON.stringify(out, null, 1));
