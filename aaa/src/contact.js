// Contact between cars. Each car runs in its own copy of the physics (torcsCar.js); this looks at every pair after a
// step and, where two cars touch, pushes them apart and changes their speeds.
// What happens when they touch is the ordinary rule for two solid bodies meeting at a point: a push along the line
// between them, with little bounce (E: cars crumple, they do not spring apart), and a rubbing force across it (MU:
// tyres and bodywork drag on each other), each turning a car by how far off its middle it lands. So a car that runs
// into the back of another slows and shoves it on, and two cars that touch side by side lean on each other and carry
// on. (TORCS's own rule, used here before, bounced them apart in full and spun cars round after a light side touch.)
// The touch is found by a test of the two cars' outlines (the four body corners the physics already keeps). No damage.
const FR = 0, FL = 1, RR = 2, REACH = 6.6, VELMAX = 1.6, E = 0.15, MU = 0.4, ROT_K = 0.7; // corner order as TORCS; REACH = no two cars further apart than this can touch; VELMAX = the fastest a hit may leave a car turning (rad/s)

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
export function collideCars(tcs, onImpact) {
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
    const car = [g0, g1], rg = [[px - P0.x, py - P0.y], [px - P1.x, py - P1.y]], vp = [[0, 0], [0, 0]]; // rg = the touching point from each car's centre of gravity
    for (let k = 0; k < 2; k++) { const v = car[k].DynGCg.vel; vp[k][0] = v.x - v.az * rg[k][1]; vp[k][1] = v.y + v.az * rg[k][0]; }
    const vabx = vp[0][0] - vp[1][0], vaby = vp[0][1] - vp[1][1], push = Math.min(depth, 0.05);
    if (g0.blocked === 0) { P0.x += nx * push; P0.y += ny * push; g0.blocked = 1; }
    if (g1.blocked === 0) { P1.x -= nx * push; P1.y -= ny * push; g1.blocked = 1; }
    const closing = vabx * nx + vaby * ny; if (closing > 0) continue; // already moving apart
    // how hard a push along n (and across it, along t) it takes to change the two cars' speeds at that point by one
    const tx = -ny, ty = nx, arm = (r, x, y) => r[0] * y - r[1] * x, an = [arm(rg[0], nx, ny), arm(rg[1], nx, ny)], at = [arm(rg[0], tx, ty), arm(rg[1], tx, ty)];
    const J = -(1 + E) * closing / (g0.Minv + g1.Minv + an[0] * an[0] * g0.Iinv.z + an[1] * an[1] * g1.Iinv.z);
    if (onImpact && J > 0) onImpact(tcs[i], tcs[j], J*g0.Minv, J*g1.Minv);
    const slide = vabx * tx + vaby * ty, Jt = Math.max(-MU * J, Math.min(MU * J, -slide / (g0.Minv + g1.Minv + at[0] * at[0] * g0.Iinv.z + at[1] * at[1] * g1.Iinv.z)));
    for (let k = 0; k < 2; k++) {
      const g = car[k], tc = k ? tcs[j] : tcs[i], sg = k ? -1 : 1, v = tc.coll || (tc.coll = { x: g.DynGCg.vel.x, y: g.DynGCg.vel.y, az: g.DynGCg.vel.az });
      v.x += sg * (nx * J + tx * Jt) * g.Minv; v.y += sg * (ny * J + ty * Jt) * g.Minv;
      v.az += sg * (an[k] * J + at[k] * Jt) * g.Iinv.z * ROT_K; if (Math.abs(v.az) > VELMAX) v.az = Math.sign(v.az) * VELMAX;
      tc.car.hit = Math.max(tc.car.hit, Math.min(1, Math.abs(J) * g.Minv / 8)); tc.car.bumped = (tc.car.bumped || 0) + 1; // for the camera, the sound and the tests
    }
  }
  for (let i = 0; i < n; i++) { const v = tcs[i].coll; if (v) { const w = tcs[i].sim.simu.DynGCg.vel; w.x = v.x; w.y = v.y; w.az = v.az; } }
  return touches;
}
