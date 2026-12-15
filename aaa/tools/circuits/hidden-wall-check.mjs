// Is there a wall the physics has and the picture does not? For a circuit with traced open ground (T.openL / openR):
//   node tools/circuits/hidden-wall-check.mjs [circuit=monza]
// 1. every point of the lap whose barrier is not drawn (open ground) must have its physics wall within 3.5 m of a drawn
//    barrier or of a row of tyres (openEnds, the rule world.js draws by);
// 2. across open ground the wall may not step more than 2 m between neighbouring points (a step throws the car sideways);
// 3. a car driven off the road 42 times at each open stretch (seven places, six moments to turn in, half of them weaving along the wall) is never moved more than 3 m sideways in one
//    physics step (an ordinary slanting barrier moves a car up to 2.4 m: the port sets a corner back inside its wall),
//    and where it stops there is a drawn barrier or a tyre row within 5 m.
import fs from 'node:fs';
const { buildTrack, fitRunoff, openEnds } = await import('../../src/track.js'), { loadTorcs } = await import('../../src/torcsCar.js');
const id = process.argv[2] || 'monza', def = JSON.parse(fs.readFileSync(new URL(`../../public/circuits/${id}.json`, import.meta.url), 'utf8'));
const xml = fs.readFileSync(new URL('../../public/torcs/apex-f1.xml', import.meta.url), 'utf8');
const T = fitRunoff(buildTrack(def)), N = T.N, H = T.hw; let bad = 0;
if (!T.openL) { console.log(id + ': no open ground traced, nothing to check'); process.exit(0); }
const opened = (s, j) => (s > 0 ? T.openL : T.openR)[j], R = (s, j) => (s > 0 ? T.runL : T.runR)[j];
const run = (s, j) => opened(s, j) || R(s, j), hasWall = (s, j) => run(s, j) > 0.3 && !opened(s, j) && !((s > 0 ? T.bareL : T.bareR) || [])[(j + 1) % N]; // as in world.js
const at = (s, j, r) => [T.x[j] + T.nx[j] * s * (H[j] + r), T.z[j] + T.nz[j] * s * (H[j] + r)];
const drawn = []; for (const s of [1, -1]) for (let j = 0; j < N; j++) if (hasWall(s, j)) drawn.push(at(s, j, R(s, j)));
const rows = openEnds(T, hasWall, run), tyres = [];
for (const { p } of rows) for (let k = 0; k + 1 < p.length; k++) { const L = Math.hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1]), n = Math.max(1, Math.ceil(L)); for (let q = 0; q <= n; q++) tyres.push([p[k][0] + (p[k + 1][0] - p[k][0]) * q / n, p[k][1] + (p[k + 1][1] - p[k][1]) * q / n]); }
const nearest = (p, list) => { let b = 1e9; for (const q of list) b = Math.min(b, Math.hypot(q[0] - p[0], q[1] - p[1])); return b; };
let open = 0, worst = 0, step = 0, stepAll = 0; const STEP = 2;
for (const s of [1, -1]) for (let j = 0; j < N; j++) {
  for (const k of [(j + 1) % N]) { const st = Math.abs(R(s, j) - R(s, k)); stepAll = Math.max(stepAll, st); }
  if (!opened(s, j)) continue; open++;
  const p = at(s, j, R(s, j)), d = Math.min(nearest(p, drawn), nearest(p, tyres)); worst = Math.max(worst, d);
  if (d > 3.5) { bad++; console.log(`  FAIL hidden wall: ${(j * T.ds).toFixed(0)} m ${s > 0 ? 'left' : 'right'}, ${R(s, j).toFixed(1)} m out, nothing drawn within ${d.toFixed(1)} m`); }
  for (const k of [(j + 1) % N, (j + N - 1) % N]) { const st = R(s, j) - R(s, k); step = Math.max(step, st); if (st > STEP + 0.01) { bad++; console.log(`  FAIL step: ${(j * T.ds).toFixed(0)} m ${s > 0 ? 'left' : 'right'}: ${R(s, j).toFixed(1)} against ${R(s, k).toFixed(1)} next to it`); } }
}
console.log(`${id}: ${open} points on open ground, ${rows.length} tyre rows (${tyres.length} m) | furthest a physics wall is from anything drawn ${worst.toFixed(1)} m | biggest step on open ground ${step.toFixed(1)} m, anywhere ${stepAll.toFixed(1)} m`);
// 3. drive into every open stretch, and every sharp apex whose barrier was taken away (track.js T.bareL / bareR)
//    (FORCE_BARE=side:from:to, e.g. 1:3747:3769, drives into that stretch as well: run on older code, its cars must hit a barrier)
const [fs_, fa, fb] = (process.env.FORCE_BARE || '0:0:0').split(':').map(Number);
const bare = (s, j) => ((s > 0 ? T.bareL : T.bareR) || [])[j] || (s === fs_ && j * T.ds >= fa && j * T.ds <= fb);
const into = (s, j) => opened(s, j) || bare(s, j);
const tc = await loadTorcs(T, 11, xml), car = tc.car; let runs = 0, jump = 0, far = 0, touched = 0;
for (const s of [1, -1]) for (let j = 0; j < N; j++) {
  if (!into(s, j) || into(s, (j + N - 1) % N)) continue;                  // the first point of each such stretch
  let e = j; while (into(s, (e + 1) % N)) e = (e + 1) % N; const len = ((e - j + N) % N + 1) * T.ds;
  for (let q = 0; q < 42; q++) {
    const late = [700, 400, 1000, 250, 550, 850][Math.floor(q / 7)], weave = q >= 21; tc.place(((j * T.ds - 70 + (q % 7) * (len + 40) / 6) + T.len) % T.len, 0); runs++;
    let px = car.x, pz = car.z, worstJump = 0, pd = car.d, pi = car.idx, why = ''; let w0 = 0; const wStart = car.walled || 0;
    for (let n = 1; n <= 7000; n++) {
      if (n === 6400) w0 = car.walled || 0;
      const out = n > late && !(weave && n > 2200 && n % 1400 < 500); // weave: along the wall, turning back towards the road now and then
      tc.step({ accel: n < 900 || n > 1500, left: (s > 0) === out && n > late, right: (s < 0) === out && n > late });
      const dj = Math.hypot(car.x - px, car.z - pz) - Math.hypot(car.vx, car.vy) * 0.002; if (n > 1 && dj > worstJump) { worstJump = dj; const lim = i => `L ${(H[i] + T.runL[i]).toFixed(1)} R ${(H[i] + T.runR[i]).toFixed(1)}`; why = `point ${(pi * T.ds).toFixed(0)} -> ${(car.idx * T.ds).toFixed(0)} m, ${pd.toFixed(1)} -> ${car.d.toFixed(1)} m out, barriers there ${lim(pi)} -> ${lim(car.idx)}`; } px = car.x; pz = car.z; pd = car.d; pi = car.idx;
    }
    jump = Math.max(jump, worstJump); if ((car.walled || 0) > wStart) touched++;
    if (worstJump > 3) { bad++; console.log(`  FAIL thrown ${worstJump.toFixed(1)} m in one step near ${car.s.toFixed(0)} m (${s > 0 ? 'left' : 'right'}, started ${(j * T.ds).toFixed(0)} m, try ${q}): ${why}`); }
    // held = against a barrier for much of the last second
    if (Math.abs(car.d) > H[car.idx] + 3 && (car.walled || 0) - w0 > 100) { const d = Math.min(nearest([car.x, car.z], drawn), nearest([car.x, car.z], tyres)); far = Math.max(far, d); if (d > 5) { bad++; console.log(`  FAIL held by a barrier at ${car.s.toFixed(0)} m, ${car.d.toFixed(1)} m out, nothing drawn within ${d.toFixed(1)} m`); } }
  }
}
console.log(`drove into the open stretches ${runs} times (${touched} touched a barrier): biggest sideways throw in one step ${jump.toFixed(2)} m | a car held by a barrier was at most ${far.toFixed(1)} m from something drawn`);
// 4. from inside: a car standing on the open ground itself, at spots across it and four headings, drives off for 2.5 s
//    and then brakes and backs for 2.5 s (this is how a person finds a wall: nosing about in a run-off, not at speed)
let inside = 0, jumpIn = 0, farIn = 0;
const spots = [];
for (const s of [1, -1]) for (let j = 0; j < N; j += 4) {
  let near = false; for (let q = -6; q <= 6; q++) if (opened(s, (j + q + N) % N)) near = true; if (!near) continue;
  for (let t = 3; t <= R(s, j) - 3; t += 6) spots.push([j * T.ds, s * (H[j] + t)]);
}
for (const [a, b] of [[918.6, 15], [922.3, 30], [923.4, 24], [924, 13], [927.4, 12]]) spots.push([a, b]);
for (const s of [1, -1]) for (let j = 0; j < N; j++) if ((s > 0 ? T.bareL : T.bareR)[j] === 1) for (const t of [0.3, 1.5, 3]) spots.push([j * T.ds, s * (H[j] + t)]); // behind each sharp apex whose barrier was taken away (track.js) // where a person's car was stopped and thrown on 13 Dec 2026, before this check existed
for (const [s0, d0] of spots) for (const turned of [0.8, -0.8, 2.4, -2.4]) {
  tc.place(s0, d0, turned); inside++;
  let px = car.x, pz = car.z, worstJump = 0, w0 = 0, why = '';
  for (let n = 1; n <= 2500; n++) {
    if (n === 2000) w0 = car.walled || 0;
    tc.step({ accel: n < 1250, brake: n >= 1250 });
    const dj = Math.hypot(car.x - px, car.z - pz) - Math.hypot(car.vx, car.vy) * 0.002;
    if (n > 5 && dj > worstJump) { worstJump = dj; why = `at step ${n}, ${car.s.toFixed(0)} m, ${car.d.toFixed(1)} m out`; }
    px = car.x; pz = car.z;
  }
  jumpIn = Math.max(jumpIn, worstJump);
  if (worstJump > 3) { bad++; if (bad < 40) console.log(`  FAIL thrown ${worstJump.toFixed(1)} m in one step, car set down at ${s0.toFixed(0)} m, ${d0.toFixed(0)} m out, turned ${turned}: ${why}`); }
  if ((car.walled || 0) - w0 > 100) { const d = Math.min(nearest([car.x, car.z], drawn), nearest([car.x, car.z], tyres)); farIn = Math.max(farIn, d); if (d > 5) { bad++; if (bad < 40) console.log(`  FAIL held by a barrier at ${car.s.toFixed(0)} m, ${car.d.toFixed(1)} m out, nothing drawn within ${d.toFixed(1)} m (set down at ${s0.toFixed(0)} m, ${d0.toFixed(0)} m out, turned ${turned})`); } }
}
console.log(`set a car down on the open ground ${inside} times (${spots.length} spots, four headings): biggest sideways throw ${jumpIn.toFixed(2)} m | a car held by a barrier was at most ${farIn.toFixed(1)} m from something drawn`);
let area = 0; for (const s of [1, -1]) for (let j = 0; j < N; j++) if (opened(s, j)) area += R(s, j) * T.ds;
console.log(`open ground a car can reach: ${Math.round(area)} m2 (the real walls would allow ${Math.round([1, -1].reduce((q, s) => q + Array.from({ length: N }, (_, j) => opened(s, j) ? (s > 0 ? T.farL : T.farR)[j] * T.ds : 0).reduce((x, y) => x + y, 0), 0))} m2)`);
console.log(bad ? `FAILED: ${bad}` : 'all passed'); process.exit(bad ? 1 : 0);
