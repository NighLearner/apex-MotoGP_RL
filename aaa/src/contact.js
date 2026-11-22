// Contact between cars. Each car runs in its own copy of the physics (torcsCar.js); this looks at every pair after a
// step and, where two cars touch, pushes them apart and changes their speeds.
// What happens when they touch is TORCS's own rule, ported from SimCarCollideResponse in simuv2/collide.cpp: the same
// impulse, the same full bounce (e = 1), the same turning effect, the same limits. TORCS finds the touch with the SOLID
// library; here that part is a test of the two cars' outlines (the four body corners the physics already keeps).
// Damage is not applied.
const FR = 0, FL = 1, RR = 2, REACH = 6.6, VELMAX = 3.0, E = 1.0, ROT_K = 1.0; // corner order as TORCS; REACH = no two cars further apart than this can touch

const box = { cx: 0, cy: 0, ux: 0, uy: 0, wx: 0, wy: 0, hx: 0, hy: 0 }, boxB = { ...box };
function outline(g, b) { // a car's body as a rectangle: middle, the unit vectors along and across it, half length and half width
  const c = g.corner, fx = c[FR].pos.ax - c[RR].pos.ax, fy = c[FR].pos.ay - c[RR].pos.ay, sx = c[FL].pos.ax - c[FR].pos.ax, sy = c[FL].pos.ay - c[FR].pos.ay;
  const lf = Math.hypot(fx, fy), ls = Math.hypot(sx, sy);
  b.ux = fx / lf; b.uy = fy / lf; b.wx = sx / ls; b.wy = sy / ls; b.hx = lf / 2; b.hy = ls / 2;
  b.cx = (c[0].pos.ax + c[1].pos.ax + c[2].pos.ax + c[3].pos.ax) / 4; b.cy = (c[0].pos.ay + c[1].pos.ay + c[2].pos.ay + c[3].pos.ay) / 4;
  return b;
}
const inside = (b, x, y) => Math.abs((x - b.cx) * b.ux + (y - b.cy) * b.uy) <= b.hx && Math.abs((x - b.cx) * b.wx + (y - b.cy) * b.wy) <= b.hy;

// A stand-in for a car that is driven somewhere else (another player's car in a room). It has the shape and weight of
// `like` and is put in place with set() before every collideCars. A real car that touches it is pushed and bounced as
// it would be by a real car; what is done to the stand-in is thrown away, because its own player's browser works that out.
// All in the physics' axes: x, y on the ground, z up, az = heading, then the speeds along x and y and the turning speed.
export function makeStandIn(like) {
  const g0 = like.sim.simu, P = g0.DynGCg.pos, c = Math.cos(P.az), s = Math.sin(P.az);
  const local = g0.corner.map(k => { const dx = k.pos.ax - P.x, dy = k.pos.ay - P.y; return [dx * c + dy * s, -dx * s + dy * c]; });
  const g = { DynGCg: { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, az: 0 } }, corner: local.map(() => ({ pos: { ax: 0, ay: 0 } })), Minv: g0.Minv, Iinv: { z: g0.Iinv.z }, blocked: 1 };
  return { standIn: true, sim: { simu: g }, car: { hit: 0, bumped: 0 }, coll: null,
    set(x, y, z, az, vx, vy, vaz) {
      const P = g.DynGCg.pos, v = g.DynGCg.vel, c = Math.cos(az), s = Math.sin(az); P.x = x; P.y = y; P.z = z; v.x = vx; v.y = vy; v.az = vaz; g.blocked = 1;
      for (let k = 0; k < 4; k++) { const q = g.corner[k].pos, l = local[k]; q.ax = x + l[0] * c - l[1] * s; q.ay = y + l[0] * s + l[1] * c; }
    } };
}

// tcs = the cars (what loadTorcs returns, or stand-ins). Call once after every car has taken its step. Returns how many pairs touched.
export function collideCars(tcs) {
  const n = tcs.length; let touches = 0;
  for (let i = 0; i < n; i++) tcs[i].coll = null; // { x, y, az } = the car's speeds after its contacts this step
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const g0 = tcs[i].sim.simu, g1 = tcs[j].sim.simu, P0 = g0.DynGCg.pos, P1 = g1.DynGCg.pos;
    if (tcs[i].standIn && tcs[j].standIn) continue;
    if (Math.abs(P0.x - P1.x) > REACH || Math.abs(P0.y - P1.y) > REACH || Math.abs(P0.z - P1.z) > 2) continue; // 2 m: one road passing over another
    const a = outline(g0, box), b = outline(g1, boxB), dx = a.cx - b.cx, dy = a.cy - b.cy;
    // the two rectangles overlap if they overlap along all four of their directions; the one with least overlap is where they are pushed apart
    let depth = 1e9, nx = 0, ny = 0, apart = false;
    for (let k = 0; k < 4 && !apart; k++) {
      const ax = k === 0 ? a.ux : k === 1 ? a.wx : k === 2 ? b.ux : b.wx, ay = k === 0 ? a.uy : k === 1 ? a.wy : k === 2 ? b.uy : b.wy, d = dx * ax + dy * ay;
      const over = a.hx * Math.abs(a.ux * ax + a.uy * ay) + a.hy * Math.abs(a.wx * ax + a.wy * ay) + b.hx * Math.abs(b.ux * ax + b.uy * ay) + b.hy * Math.abs(b.wx * ax + b.wy * ay) - Math.abs(d);
      if (over <= 0) apart = true; else if (over < depth) { depth = over; nx = d < 0 ? -ax : ax; ny = d < 0 ? -ay : ay; } // n points from the second car to the first
    }
    if (apart) continue;
    // where they touch: the middle of the corners of each that are inside the other
    let px = 0, py = 0, m = 0;
    for (let k = 0; k < 4; k++) {
      let c = g0.corner[k].pos; if (inside(b, c.ax, c.ay)) { px += c.ax; py += c.ay; m++; }
      c = g1.corner[k].pos; if (inside(a, c.ax, c.ay)) { px += c.ax; py += c.ay; m++; }
    }
    if (m) { px /= m; py /= m; } else { px = (a.cx + b.cx) / 2; py = (a.cy + b.cy) / 2; }
    touches++;
    // ── from here on, SimCarCollideResponse ──
    const car = [g0, g1], rg = [[px - P0.x, py - P0.y], [px - P1.x, py - P1.y]], vp = [[0, 0], [0, 0]]; // rg = the touching point from each car's centre of gravity
    for (let k = 0; k < 2; k++) { const v = car[k].DynGCg.vel; vp[k][0] = v.x - v.az * rg[k][1]; vp[k][1] = v.y + v.az * rg[k][0]; }
    const vabx = vp[0][0] - vp[1][0], vaby = vp[0][1] - vp[1][1], push = Math.min(depth, 0.05);
    if (g0.blocked === 0) { P0.x += nx * push; P0.y += ny * push; g0.blocked = 1; }
    if (g1.blocked === 0) { P1.x -= nx * push; P1.y -= ny * push; g1.blocked = 1; }
    const closing = vabx * nx + vaby * ny; if (closing > 0) continue; // already moving apart
    const rpn = [rg[0][0] * nx + rg[0][1] * ny, rg[1][0] * nx + rg[1][1] * ny];
    const rpsign = [nx * rg[0][1] - ny * rg[0][0], -nx * rg[1][1] + ny * rg[1][0]];
    const J = -(1 + E) * closing / (g0.Minv + g1.Minv + rpn[0] * rpn[0] * g0.Iinv.z + rpn[1] * rpn[1] * g1.Iinv.z);
    for (let k = 0; k < 2; k++) {
      const g = car[k], tc = k ? tcs[j] : tcs[i], js = k ? -J : J, v = tc.coll || (tc.coll = { x: g.DynGCg.vel.x, y: g.DynGCg.vel.y, az: g.DynGCg.vel.az });
      v.x += nx * js * g.Minv; v.y += ny * js * g.Minv;
      v.az += js * rpsign[k] * rpn[k] * g.Iinv.z * ROT_K; if (Math.abs(v.az) > VELMAX) v.az = Math.sign(v.az) * VELMAX;
      tc.car.hit = Math.max(tc.car.hit, Math.min(1, Math.abs(J) * g.Minv / 8)); tc.car.bumped = (tc.car.bumped || 0) + 1; // for the camera, the sound and the tests
    }
  }
  for (let i = 0; i < n; i++) { const v = tcs[i].coll; if (v) { const w = tcs[i].sim.simu.DynGCg.vel; w.x = v.x; w.y = v.y; w.az = v.az; } }
  return touches;
}
