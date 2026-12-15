// Track line: a closed spline sampled every ~2 m, with direction, side vector, curvature and height.
const TAU = Math.PI * 2;
export const wrapPi = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

// Harbor Ring layout in metres: [x, z, height]
export const HARBOR = {
  name: 'Harbor Ring', width: 13,
  pts: [
    [-100, -350, 0], [150, -350, 0], [350, -350, 0], [500, -335, 1], [575, -265, 3], [570, -150, 6],
    [480, -50, 8], [440, 60, 10], [500, 170, 12], [520, 290, 12], [440, 380, 11], [300, 390, 9],
    [180, 320, 7], [100, 200, 5], [0, 140, 4], [-120, 180, 5], [-200, 290, 7], [-320, 370, 9],
    [-480, 350, 9], [-600, 250, 7], [-650, 80, 5], [-620, -60, 3], [-700, -170, 2], [-690, -290, 0.5],
    [-610, -345, 0], [-400, -350, 0]
  ]
};

// Two stretches of a lap that run side by side (the two carriageways at Baku) are sometimes drawn closer together in
// the source than two roads of this width with a wall between them can be. Move them apart, each by half, until their
// middles are `need` metres apart. Only stretches running the same or the opposite way are moved: where the lap
// crosses over itself (Suzuka) the roads are meant to meet.
function spread(T, need) {
  const N = T.N, skip = Math.round(80 / T.ds), R = Math.round(30 / T.ds);
  for (let pass = 0; pass < 60; pass++) {
    const cells = new Map(), key = (x, z) => Math.floor(x / need) + ',' + Math.floor(z / need), mx = new Float32Array(N), mz = new Float32Array(N); let worst = 0;
    for (let i = 0; i < N; i++) { const k = key(T.x[i], T.z[i]); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
    for (let i = 0; i < N; i++) {
      const cx = Math.floor(T.x[i] / need), cz = Math.floor(T.z[i] / need), a = (i - 1 + N) % N, b = (i + 1) % N, tx = T.x[b] - T.x[a], tz = T.z[b] - T.z[a], tl = Math.hypot(tx, tz);
      let best = need, bx = 0, bz = 0;
      for (let u = -1; u <= 1; u++) for (let w = -1; w <= 1; w++) for (const j of cells.get((cx + u) + ',' + (cz + w)) || []) {
        const gap = Math.abs(i - j); if (Math.min(gap, N - gap) < skip) continue;
        const dx = T.x[i] - T.x[j], dz = T.z[i] - T.z[j], d = Math.hypot(dx, dz); if (d >= best || d < 0.5) continue;
        const c = (j - 1 + N) % N, e = (j + 1) % N, ux = T.x[e] - T.x[c], uz = T.z[e] - T.z[c];
        if (Math.abs(tx * ux + tz * uz) / (tl * Math.hypot(ux, uz)) < 0.8) continue; // crossing, not side by side
        best = d; bx = dx / d; bz = dz / d;
      }
      if (best < need) { mx[i] = bx * (need - best) / 2; mz[i] = bz * (need - best) / 2; worst = Math.max(worst, need - best); }
    }
    if (worst < 0.15) break;
    for (let i = 0; i < N; i++) { let sx = 0, sz = 0, sw = 0; for (let q = -R; q <= R; q++) { const w = 1 - Math.abs(q) / (R + 1), k = (i + q + N) % N; sx += mx[k] * w; sz += mz[k] * w; sw += w; } T.x[i] += sx / sw; T.z[i] += sz / sw; }
  }
}

export function buildTrack(def) {
  const P = def.pts.map(p => [p[0], p[1], p[2], p[3] ?? def.width]), n = P.length, dense = []; // a fourth number is the road's real width at that point
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let j = 0; j < 32; j++) { const t = j / 32; dense.push([0, 1, 2, 3].map(k => cr(p0[k], p1[k], p2[k], p3[k], t))); }
  }
  const m = dense.length, cum = [0];
  for (let i = 1; i <= m; i++) { const a = dense[i - 1], b = dense[i % m]; cum[i] = cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]); }
  const len = cum[m], N = Math.round(len / 2), ds = len / N;
  const T = { name: def.name, N, ds, len, halfW: def.width / 2 };
  for (const k of ['x', 'z', 'y', 'tx', 'tz', 'nx', 'nz', 'th', 'k', 'slope', 'hw']) T[k] = new Float32Array(N); // hw: half the road's width at each sample (T.halfW where the circuit gives one width)
  let j = 0;
  for (let i = 0; i < N; i++) {
    const s = i * ds; while (cum[j + 1] < s) j++;
    const f = (s - cum[j]) / (cum[j + 1] - cum[j]), a = dense[j], b = dense[(j + 1) % m];
    T.x[i] = a[0] + (b[0] - a[0]) * f; T.z[i] = a[1] + (b[1] - a[1]) * f; T.y[i] = a[2] + (b[2] - a[2]) * f; T.hw[i] = (a[3] + (b[3] - a[3]) * f) / 2;
  }
  const smooth = (src, r) => { const d = new Float32Array(N); for (let i = 0; i < N; i++) { let s = 0; for (let q = -r; q <= r; q++) s += src[(i + q + N) % N]; d[i] = s / (2 * r + 1); } return d; };
  T.y = smooth(T.y, 12);
  if (def.pts.some(p => p.length > 3)) T.hw = smooth(T.hw, 4);
  spread(T, def.width + 3.4);
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N, b = (i + 1) % N, dx = T.x[b] - T.x[a], dz = T.z[b] - T.z[a], l = Math.hypot(dx, dz);
    T.tx[i] = dx / l; T.tz[i] = dz / l; T.nx[i] = T.tz[i]; T.nz[i] = -T.tx[i]; // n points to the driver's left
    T.th[i] = Math.atan2(dx, dz); T.slope[i] = (T.y[b] - T.y[a]) / (2 * ds);
  }
  const raw = new Float32Array(N);
  for (let i = 0; i < N; i++) raw[i] = wrapPi(T.th[(i + 1) % N] - T.th[(i - 1 + N) % N]) / (2 * ds);
  T.k = smooth(raw, 3); // + = turning left
  if (def.gravel) realGravel(T, def.gravel, def.sides);
  if (def.scene) T.scene = def.scene; // what really stands round it (realscene.js)
  if (def.tunnels) { T.tunnel = new Uint8Array(N); for (const [m0, m1] of def.tunnels) for (let i = 0; i < N; i++) { const m = i * ds; if (m >= m0 && m <= m1) T.tunnel[i] = 1; } } // roofed stretches, in metres along the lap (world.js draws the roof, walls and lights)
  if (def.kerbs) realKerbs(T, def.kerbs, def.paint || [], def.paved || []);
  if (def.sides) { T.sides = def.sides; realAreas(T, def.sides); }
  // Asphalt run-off read off the aerial photo at every sample (ground_map.py, circuits with nothing traced by hand): how
  // far clearly paved ground reaches from the road's edge. Used with the map's gravel traps (realSides).
  const PP = def.sides && def.sides.photoPaved;
  if (PP && PP.n === N && !T.pavedL) { T.pavedL = Float32Array.from(PP.L); T.pavedR = Float32Array.from(PP.R); }
  if (def.kerbColours) T.kerbColours = def.kerbColours; if (def.kerbBlock) T.kerbBlock = def.kerbBlock;
  return T;
}

// Kerbs and painted run-off traced from an aerial photo: def.kerbs = [side 'L' | 'R', from, to] in metres round the lap,
// def.paint = [side, from, to, metres out from the edge where it begins and ends, 'green' | 'blue' | ...]. T.kerbL / kerbR
// mark the samples with a kerb; T.paint keeps the list in samples. Without them the corner rule decides (kerbAt).
function realKerbs(T, kerbs, paint, paved) {
  const N = T.N, at = m => ((Math.round(m / T.ds) % N) + N) % N;
  T.kerbL = new Uint8Array(N); T.kerbR = new Uint8Array(N);
  T.kerbWL = new Float32Array(N); T.kerbWR = new Float32Array(N); // each kerb's own width where the photo gave one (def.kerbs' fourth number), else 0 = the usual 1.3 m
  T.kerbPal = ['red/white']; T.kerbPL = new Uint8Array(N); T.kerbPR = new Uint8Array(N); // each kerb's paint (def.kerbs' fifth entry: 'blue/white', 'yellow/red', ...; none = red/white), an index into T.kerbPal
  for (const [s, a, b, w, pal] of kerbs) {
    const K = s === 'L' ? T.kerbL : T.kerbR, W = s === 'L' ? T.kerbWL : T.kerbWR, PP = s === 'L' ? T.kerbPL : T.kerbPR;
    let pi = 0; if (pal && pal !== 'red/white') { pi = T.kerbPal.indexOf(pal); if (pi < 0) pi = T.kerbPal.push(pal) - 1; }
    for (let i = at(a); i !== at(b); i = (i + 1) % N) { K[i] = 1; W[i] = w || 0; PP[i] = pi; }
  }
  T.paint = paint.map(([s, a, b, lo, hi, kind]) => ({ s: s === 'L' ? 1 : -1, a: at(a), b: at(b), lo, hi, kind }));
  T.pavedL = new Float32Array(N); T.pavedR = new Float32Array(N); // metres of paved ground out from each edge (def.paved)
  for (const [s, a, b, w] of paved) { const P = s === 'L' ? T.pavedL : T.pavedR; for (let i = at(a); i !== at(b); i = (i + 1) % N) P[i] = w; }
}
// Is there a kerb on side s (1 left, -1 right) at sample j: the traced kerbs where the circuit has them, else the rule
// (through corners, where there is room for one: a bare apex, with no barrier at all, has room)
export function kerbAt(T, s, j, corner, room) { return T.kerbL ? (s > 0 ? T.kerbL : T.kerbR)[j] === 1 : corner && (room || !!(T.bareL && (s > 0 ? T.bareL : T.bareR)[j])); }
// How wide the kerb at sample j on side s is, metres (1.3 unless the circuit's traced kerbs say otherwise).
// Which paint the kerb at sample j on side s has: an index into T.kerbPal (0 = red and white).
export function kerbPaint(T, s, j) { return T.kerbPL ? (s > 0 ? T.kerbPL : T.kerbPR)[j] : 0; }
export function kerbWidth(T, s, j) { return (T.kerbWL ? (s > 0 ? T.kerbWL : T.kerbWR)[j] : 0) || 1.3; }

// The real gravel traps (def.gravel: outlines from the map, in the game's x, z) as seen from the road: for every sample and
// side, how far from the road's edge the gravel begins and ends along the line square to the road. T.gravelL / gravelR
// hold [begin, end] pairs in metres (end 0 = no gravel there). fitRunoff puts the barrier just behind the gravel's end,
// and the plan of the road's sides lays gravel exactly there in place of the corner rule.
const GRAVEL_REACH = 70, GRAVEL_STEP = 0.5;
// Traced from the aerial photo beside the road (def.sides): areas of tarmac run-off (and 'open' ground the barrier keeps
// out of), and the lines where tyre walls and
// fences stand. Along each sample's sideways line: tarmac that starts at the road's edge widens T.pavedL / pavedR to its
// far side; the nearest traced wall or fence sets T.wallL / wallR (metres from the edge; 0 = none traced there).
function realAreas(T, { areas = [], lines = [] }) {
  const N = T.N, H = T.hw, tarmac = areas.filter(a => a.k === 'tarmac').map(a => a.p);
  // an area marked snap starts right at the kerb's outer edge (or the road's edge where there is no kerb): the photo is
  // too soft to trace that line to the 30 cm, and a sliver of grass left between them shows at once
  for (const ar of areas) if (ar.snap && !ar.dense) { const d = []; ar.p.forEach((q, k) => { const r = ar.p[(k + 1) % ar.p.length], n = Math.max(1, Math.ceil(Math.hypot(r[0] - q[0], r[1] - q[1]) / 2)); for (let t = 0; t < n; t++) d.push([q[0] + (r[0] - q[0]) * t / n, q[1] + (r[1] - q[1]) * t / n]); }); ar.p = d; ar.dense = true; } // 2 m steps, so the edge follows the curve
  for (const ar of areas) if (ar.snap) for (const q of ar.p) {
    let b = 1e18, i = 0; for (let j = 0; j < N; j++) { const d = (q[0] - T.x[j]) ** 2 + (q[1] - T.z[j]) ** 2; if (d < b) { b = d; i = j; } }
    const side = (q[0] - T.x[i]) * T.nx[i] + (q[1] - T.z[i]) * T.nz[i], s = Math.sign(side), out = Math.abs(side) - H[i];
    if (out < -0.5 || out > 5) continue;
    const edge = H[i] + ((s > 0 ? T.kerbL : T.kerbR)?.[i] === 1 ? kerbWidth(T, s, i) : 0);
    q[0] = T.x[i] + T.nx[i] * s * edge; q[1] = T.z[i] + T.nz[i] * s * edge;
  }
  const inPoly = (p, x, z) => { let c = false; for (let a = 0, b = p.length - 1; a < p.length; b = a++) if ((p[a][1] > z) !== (p[b][1] > z) && x < (p[b][0] - p[a][0]) * (z - p[a][1]) / (p[b][1] - p[a][1]) + p[a][0]) c = !c; return c; };
  if (!T.pavedL) { T.pavedL = new Float32Array(N); T.pavedR = new Float32Array(N); }
  T.wallL = new Float32Array(N); T.wallR = new Float32Array(N);
  const open = areas.filter(a => a.k === 'open').map(a => a.p); // 'open': ground with no barrier in it, drawn by the ground map, its grip left as it was
  T.onTarmac = (x, z) => tarmac.some(p => inPoly(p, x, z)) || open.some(p => inPoly(p, x, z)); // one open area shared by two stretches: no barrier between them
  for (const [s, P, Wl] of [[1, T.pavedL, T.wallL], [-1, T.pavedR, T.wallR]]) for (let i = 0; i < N; i++) {
    const ox = T.x[i] + T.nx[i] * s * H[i], oz = T.z[i] + T.nz[i] * s * H[i], dx = T.nx[i] * s, dz = T.nz[i] * s;
    for (const p of tarmac) {
      let e = 0; while (e < 3 && !inPoly(p, ox + dx * e, oz + dz * e)) e += 0.5; if (e >= 3) continue;
      while (e < 80 && inPoly(p, ox + dx * e, oz + dz * e)) e += 0.5;
      if (e > P[i]) P[i] = e;
    }
    let best = 0;
    for (const { p } of lines) for (let k = 0; k + 1 < p.length; k++) { // where the sideways line crosses each piece of the wall
      const ax = p[k][0], az = p[k][1], bx = p[k + 1][0] - ax, bz = p[k + 1][1] - az, den = dx * bz - dz * bx; if (Math.abs(den) < 1e-9) continue;
      const t = ((ax - ox) * bz - (az - oz) * bx) / den, u = ((ax - ox) * dz - (az - oz) * dx) / den;
      if (u >= 0 && u <= 1 && t > 4 && t < 80 && (!best || t < best)) best = t; // nearer than 4 m is a wall seen across another stretch
    }
    Wl[i] = best;
  }
  for (const Wl of [T.wallL, T.wallR]) for (const [i, mid] of tips(Wl)) Wl[i] = mid;
}

// A barrier distance far nearer than the middle one of the 12 m around it, that at most one neighbour shares: one
// sideways line caught the tip of another stretch of wall, or fell in the gap between two traced areas, where its
// neighbours 2 m away did not. Drawn, it is a wall jutting into the run-off for a couple of metres. Returns [sample, the
// middle value] for each.
function tips(a) {
  const N = a.length, fix = [];
  for (let i = 0; i < N; i++) {
    if (!a[i]) continue;
    const v = []; let near = 0;
    for (let q = -3; q <= 3; q++) { const w = a[(i + q + N) % N]; if (w) { v.push(w); if (Math.abs(w - a[i]) < 4) near++; } }
    v.sort((x, y) => x - y); const mid = v[v.length >> 1];
    if (v.length >= 5 && near <= 2 && a[i] < mid - 8) fix.push([i, mid]);
  }
  return fix;
}

function realGravel(T, polys, sides) {
  const N = T.N, H = T.hw, box = polys.map(p => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, x1, z0, z1]; });
  const insideMap = (x, z) => { for (let k = 0; k < polys.length; k++) { const b = box[k]; if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue; const p = polys[k]; let c = false; for (let a = 0, q = p.length - 1; a < p.length; q = a++) { const [xa, za] = p[a], [xq, zq] = p[q]; if ((za > z) !== (zq > z) && x < (xq - xa) * (z - za) / (zq - za) + xa) c = !c; } if (c) return true; } return false; };
  // where the sides were traced from the photo (sides.zone), the traced pale run-off replaces the map's gravel
  const inP = (p, x, z) => { let c = false; for (let a = 0, b = p.length - 1; a < p.length; b = a++) if ((p[a][1] > z) !== (p[b][1] > z) && x < (p[b][0] - p[a][0]) * (z - p[a][1]) / (p[b][1] - p[a][1]) + p[a][0]) c = !c; return c; };
  const pale = sides ? (sides.areas || []).filter(a => a.k === 'pale').map(a => a.p) : [];
  const inside = (x, z) => sides && sides.zone && inP(sides.zone, x, z) ? pale.some(p => inP(p, x, z)) : insideMap(x, z);
  for (const s of [1, -1]) {
    const G = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      let a = -1, b = -1, gap = 0;
      for (let e = 0; e <= GRAVEL_REACH; e += GRAVEL_STEP) {
        const d = s * (H[i] + e);
        if (inside(T.x[i] + T.nx[i] * d, T.z[i] + T.nz[i] * d)) { if (a < 0) a = e; b = e; gap = 0; }
        else if (a >= 0 && (gap += GRAVEL_STEP) > 1.5) break; // a gap of more than 1.5 m ends this trap
      }
      if (a >= 0 && a < 25 && b - a >= 1.5) { G[i * 2] = Math.max(1, a); G[i * 2 + 1] = b + GRAVEL_STEP; }
    }
    // no slivers: gravel must be there for at least 3 samples in a row
    for (let i = 0; i < N; i++) { if (!G[i * 2 + 1]) continue; let n = 0; for (let q = -2; q <= 2; q++) if (G[((i + q + N) % N) * 2 + 1]) n++; if (n < 3) G[i * 2] = G[i * 2 + 1] = 0; }
    // the outlines' edges meet the square-on lines at a slant: a running middle value over 5 samples irons out the steps
    const M = new Float32Array(G), med = (i, k) => { const v = []; for (let q = -2; q <= 2; q++) { const j = ((i + q + N) % N) * 2; if (G[j + 1]) v.push(G[j + k]); } v.sort((x, y) => x - y); return v[v.length >> 1]; };
    for (let i = 0; i < N; i++) if (G[i * 2 + 1]) { M[i * 2] = med(i, 0); M[i * 2 + 1] = med(i, 1); }
    if (s > 0) T.gravelL = M; else T.gravelR = M;
  }
}

// Where the open ground of a run-off ends and no barrier is drawn (track.js: T.openL / openR), the physics still has its
// wall. A wall you cannot see is a fault, so each such stretch gets a row of tyres along the line the physics uses:
// returns those lines as [{ p: [[x, z], ...] }]. A point whose wall lies within 3.5 m of a barrier that is drawn (its own
// stretch's or another's) needs none.
export function openEnds(T, hasWall, run) {
  if (!T.openL) return [];
  const N = T.N, H = T.hw, at = (s, j, r) => [T.x[j] + T.nx[j] * s * (H[j] + r), T.z[j] + T.nz[j] * s * (H[j] + r)], drawn = [], out = [];
  for (const s of [1, -1]) for (let j = 0; j < N; j++) if (hasWall(s, j)) drawn.push(at(s, j, run(s, j)));
  const seen = p => drawn.some(q => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 < 3.5 * 3.5);
  for (const s of [1, -1]) {
    const open = s > 0 ? T.openL : T.openR, R = s > 0 ? T.runL : T.runR, hid = new Uint8Array(N);
    for (let j = 0; j < N; j++) if (open[j] && !seen(at(s, j, R[j]))) hid[j] = 1;
    for (let j = 0; j < N; j++) {
      if (!hid[j] || hid[(j + N - 1) % N]) continue;
      const p = [], a = (j + N - 1) % N; if (!open[a]) p.push(at(s, a, R[a])); // the row begins at the drawn barrier it leaves
      let k = j; while (hid[k]) { p.push(at(s, k, R[k])); k = (k + 1) % N; if (k === j) break; }
      if (!open[k]) p.push(at(s, k, R[k]));
      if (p.length > 1) out.push({ p });
    }
  }
  return out;
}

// Nearest track sample to a point. hint < 0 searches the whole lap.
export function locate(T, x, z, hint, out, span = 40) {
  const N = T.N; let best = 1e18, bi = 0;
  const test = i => { const dx = x - T.x[i], dz = z - T.z[i], d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } };
  if (hint < 0) for (let i = 0; i < N; i++) test(i);
  else for (let q = -span; q <= span; q++) test((hint + q + N) % N);
  const dx = x - T.x[bi], dz = z - T.z[bi], along = dx * T.tx[bi] + dz * T.tz[bi];
  out.idx = bi; out.s = (bi * T.ds + along + T.len) % T.len; out.d = dx * T.nx[bi] + dz * T.nz[bi];
  const j = along >= 0 ? (bi + 1) % N : (bi - 1 + N) % N, f = Math.min(1, Math.abs(along) / T.ds);
  out.y = T.y[bi] + (T.y[j] - T.y[bi]) * f;
  return out;
}

// Fastest speed (m/s) a car with the given grip and downforce can carry at each sample. Used by the test driver.
export function speedProfile(T, mu, kDown, vmax) {
  const N = T.N, v = new Float32Array(N), g = 9.81;
  for (let i = 0; i < N; i++) { const den = Math.abs(T.k[i]) - mu * kDown; v[i] = den <= 1e-5 ? vmax : Math.min(vmax, Math.sqrt(mu * g / den)); }
  for (let q = 2 * N; q >= 0; q--) { const i = q % N, vj = v[(i + 1) % N]; v[i] = Math.min(v[i], Math.sqrt(vj * vj + 2 * 0.8 * mu * (g + kDown * vj * vj) * T.ds)); }
  return v;
}

// Where car number k on the starting grid stands (0 = pole): two columns, each car 8 m behind the one ahead of it.
// s = metres round the lap, d = metres to the left of the road's middle.
export function gridSlot(T, k) { const side = Math.min(2.6, T.halfW - 1.9); return { s: T.len - 12 - 8 * k, d: k % 2 ? -side : side }; }

// Where a lap crosses over itself (Suzuka), one road has to pass well above the other. The height data usually has them
// almost level, so the higher one is lifted and the lower one sunk, smoothly over 150 m each way, until there is
// CLEAR metres between them. T.bridge marks the samples of the upper road that are over the lower road's strip (the
// bridge deck); T.under marks the lower road's samples near the crossing.
const CLEAR = 6;
export function bridges(T) {
  const N = T.N, skip = Math.round(60 / T.ds), W = T.halfW;
  T.bridge = new Uint8Array(N); T.under = new Uint8Array(N); T.crossings = [];
  const hit = (i, j) => {
    const ax = T.x[i], az = T.z[i], bx = T.x[(i + 1) % N], bz = T.z[(i + 1) % N], cx = T.x[j], cz = T.z[j], dx = T.x[(j + 1) % N], dz = T.z[(j + 1) % N];
    const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx); if (Math.abs(den) < 1e-9) return false;
    const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
    return t >= 0 && t < 1 && u >= 0 && u < 1;
  };
  for (let i = 0; i < N; i++) for (let j = i + skip; j < N; j++) {
    if (N - j + i < skip || Math.abs(T.x[i] - T.x[j]) > 3 || Math.abs(T.z[i] - T.z[j]) > 3 || !hit(i, j)) continue;
    const up = T.y[j] >= T.y[i] ? j : i, lo = up === j ? i : j, need = CLEAR - (T.y[up] - T.y[lo]), K = Math.round(150 / T.ds);
    if (need > 0) for (let k = -K; k <= K; k++) { const w = 0.5 * (1 + Math.cos(Math.PI * k / K)) * need / 2; T.y[(up + k + N) % N] += w; T.y[(lo + k + N) % N] -= w; }
    const R = Math.round(40 / T.ds);
    for (let k = -R; k <= R; k++) {
      const q = (lo + k + N) % N; T.under[q] = 1;
      const p = (up + k + N) % N; let near = 1e9; for (let m = -R; m <= R; m++) { const o = (lo + m + N) % N; near = Math.min(near, Math.hypot(T.x[p] - T.x[o], T.z[p] - T.z[o])); }
      if (near < 2 * W + 5) T.bridge[p] = 1; // this part of the upper road is over the lower road and its verges
    }
    T.crossings.push({ lower: lo, upper: up });
  }
  if (T.crossings.length) for (let i = 0; i < N; i++) T.slope[i] = (T.y[(i + 1) % N] - T.y[(i - 1 + N) % N]) / (2 * T.ds);
  return T;
}

// How wide the strip between the road's edge and the barrier can be at each sample, per side: T.runL (driver's left) and
// T.runR, in metres, at most `base`. It is narrowed on the inside of tight corners (a strip wider than the corner's radius
// would fold over itself) and where another part of the lap runs close by (the barrier goes midway between the two).
// 0 means no barrier on that side: the other part of the lap is right there (a crossover).
export function fitRunoff(T, base = 11) {
  if (!T.bridge) bridges(T);
  const N = T.N, H = T.hw, L = new Float32Array(N).fill(base), R = new Float32Array(N).fill(base), skip = Math.round(50 / T.ds);
  // where real gravel lies beyond the usual run-off, the barrier stands just behind the gravel's far edge
  const wantL = new Float32Array(N).fill(base), wantR = new Float32Array(N).fill(base);
  if (T.gravelL) for (let i = 0; i < N; i++) { wantL[i] = Math.max(base, T.gravelL[i * 2 + 1] + 0.5); wantR[i] = Math.max(base, T.gravelR[i * 2 + 1] + 0.5); L[i] = wantL[i]; R[i] = wantR[i]; }
  if (T.pavedL) for (let i = 0; i < N; i++) { // and behind paved run-off measured from the photo (to 30 m: further out it is often a service road)
    if (T.pavedL[i] >= 4) { wantL[i] = Math.max(wantL[i], Math.min(T.wallL && T.wallL[i] ? 80 : 30, T.pavedL[i] + 0.5)); L[i] = wantL[i]; }
    if (T.pavedR[i] >= 4) { wantR[i] = Math.max(wantR[i], Math.min(T.wallR && T.wallR[i] ? 80 : 30, T.pavedR[i] + 0.5)); R[i] = wantR[i]; }
  }
  if (T.wallL) for (let i = 0; i < N; i++) { // a traced wall or fence is where the barrier really stands
    if (T.wallL[i]) { wantL[i] = L[i] = T.wallL[i] - 0.3; }
    if (T.wallR[i]) { wantR[i] = R[i] = T.wallR[i] - 0.3; }
  }
  let most = base; for (let i = 0; i < N; i++) most = Math.max(most, wantL[i], wantR[i]);
  for (let i = 0; i < N; i++) {
    const r = Math.abs(T.k[i]) > 1e-4 ? 1 / Math.abs(T.k[i]) : 1e9, inside = Math.max(0.6, r - H[i] - 1.5);
    if (T.k[i] > 0) L[i] = Math.min(L[i], inside); else R[i] = Math.min(R[i], inside); // k > 0 turns left, so the left is the inside
    for (let j = 0; j < N; j += 2) {
      const gap = Math.abs(i - j); if (Math.min(gap, N - gap) < skip) continue;
      const dx = T.x[j] - T.x[i], dz = T.z[j] - T.z[i], dist = Math.hypot(dx, dz); if (dist > H[i] + H[j] + 2 * most + 2) continue;
      if (Math.abs(dx * T.tx[i] + dz * T.tz[i]) > 12) continue; // only parts of the lap that are abeam of this point
      if ((T.bridge[i] && T.under[j]) || (T.under[i] && T.bridge[j])) continue; // one passes over the other here: they do not get in each other's way
      const left = dx * T.nx[i] + dz * T.nz[i] > 0, traced = T.wallL ? (left ? T.wallL[i] : T.wallR[i]) : 0;
      if (traced && traced < dist - H[i] - H[j] - 1) continue; // a traced wall stands between the two
      if (T.onTarmac && T.onTarmac((T.x[i] + T.x[j]) / 2, (T.z[i] + T.z[j]) / 2)) continue;
      const room = dist < H[i] + H[j] + 3 ? 0 : Math.min(left ? wantL[i] : wantR[i], (dist - H[i] - H[j]) / 2 - 1);
      if (left) L[i] = Math.min(L[i], room); else R[i] = Math.min(R[i], room);
    }
  }
  planPit(T, L, R, base);
  // no sudden steps: each sample takes the tightest value within 8 m, then an average, never more than its own limit
  const settle =a => { const m = new Float32Array(N), o = new Float32Array(N); for (let i = 0; i < N; i++) { let v = 1e9; for (let q = -4; q <= 4; q++) v = Math.min(v, a[(i + q + N) % N]); m[i] = v; } for (let i = 0; i < N; i++) { let s = 0; for (let q = -6; q <= 6; q++) s += m[(i + q + N) % N]; o[i] = Math.min(a[i], s / 13); if (m[i] === 0) o[i] = 0; } return o; };
  // on a bridge the barrier is a parapet at the deck's edge; under it the lower road keeps a narrow verge
  for (let i = 0; i < N; i++) { if (T.bridge[i]) { L[i] = Math.min(L[i], 1); R[i] = Math.min(R[i], 1); } else if (T.under[i]) { L[i] = Math.min(L[i], 2.5); R[i] = Math.min(R[i], 2.5); } }
  T.runL = settle(L); T.runR = settle(R);
  if (T.onTarmac) { // where the barrier would stand inside traced open tarmac: the real wall is further out, and nothing stands here
    T.openL = new Uint8Array(N); T.openR = new Uint8Array(N);
    for (const [s, run, wall, open] of [[1, T.runL, T.wallL, T.openL], [-1, T.runR, T.wallR, T.openR]]) for (let i = 0; i < N; i++) {
      const d = s * (H[i] + run[i]);
      if (wall[i] && run[i] < wall[i] - 1 && T.onTarmac(T.x[i] + T.nx[i] * d, T.z[i] + T.nz[i] * d)) { open[i] = Math.max(1, Math.min(255, Math.round(run[i]))); run[i] = wall[i] - 0.3; } // open[i] keeps the drawn sides' width
    }
    for (const [run, open] of [[T.runL, T.openL], [T.runR, T.openR]]) for (const [i, mid] of tips(run)) { open[i] = Math.max(1, Math.min(255, Math.round(run[i]))); run[i] = mid; }
    // Across open ground the barrier may not step: the physics takes the wall of the nearest point of the lap, so where one
    // point's wall is 10 m out and the next one's 50 m, a car driving along the far wall is suddenly 40 m past the near one
    // and is thrown back. So no point of the lap takes more than STEP beyond its neighbour (2 m further round the lap): open
    // ground ends on a slanting line, which world.js marks with a row of tyres where no barrier stands (T.openL / openR = 1+).
    // Ground that two parts of the lap share (the tarmac inside a chicane) needs no rule here: torcsGround.js keeps a car
    // with the part of the lap it came from for as long as it is inside that part's barrier.
    T.farL = Float32Array.from(T.runL); T.farR = Float32Array.from(T.runR); // the real walls round the open ground, for the tools that cut the ground picture out of the photo
    // Towards the inside of a bend the lines square to the road run together. Past the spot where this point's line meets
    // the line of a point up to 80 m further round the lap, "the nearest point of the lap" is no longer this one, and on
    // the way there it jumps about. An ordinary barrier stops 1.5 m short of the bend's middle (fitRunoff); deep ground
    // stops at six tenths of the way to the first such meeting, and never nearer than an ordinary barrier's 12 m.
    for (const [sg, run, open, wall] of [[1, T.runL, T.openL, T.wallL], [-1, T.runR, T.openR, T.wallR]]) for (let i = 0; i < N; i++) {
      if (run[i] <= 12) continue;
      let meet = 1e9; const dx = T.nx[i] * sg, dz = T.nz[i] * sg;
      for (let m = -40; m <= 40; m++) {
        if (!m) continue; const j = (i + m + N) % N, ex = T.nx[j] * sg, ez = T.nz[j] * sg, den = dx * ez - dz * ex; if (Math.abs(den) < 1e-6) continue;
        const ax = T.x[j] - T.x[i], az = T.z[j] - T.z[i], t = (ax * ez - az * ex) / den, u = (ax * dz - az * dx) / den;
        if (t > 0 && u > 0) meet = Math.min(meet, t);
      }
      const cap = Math.max(12, 0.6 * meet - H[i]); // 0.8 also passes hidden-wall-check, 0.9 does not
      if (run[i] > cap) { if (!open[i] && wall[i]) open[i] = Math.max(1, Math.min(255, Math.round(cap))); run[i] = cap; }
    }
    // open ground shorter than 32 m is a sliver the cap left between two drawn barriers: its barrier is drawn like theirs
    // (COTA at 1830 m, three points then six, and Imola at 4268 m, ten: a car stopped by a wall with nothing drawn within 5 m)
    for (const open of [T.openL, T.openR]) for (let i = 0; i < N; i++) {
      if (!open[i] || open[(i + N - 1) % N]) continue;
      let n = 0; while (n < N && open[(i + n) % N]) n++;
      if (n < 16) for (let q = 0; q < n; q++) open[(i + q) % N] = 0;
    }
    const STEP = 2; // tried 4 and 8 (13 Dec 2026): cars were thrown 6 and 12 m, and hardly any more ground opened
    const slope = () => { for (const [run, open] of [[T.runL, T.openL], [T.runR, T.openR]]) for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < 2 * N; i++) { const j = i % N; run[j] = Math.min(run[j], run[(j + N - 1) % N] + STEP); }
      for (let i = 2 * N - 1; i >= 0; i--) { const j = i % N; run[j] = Math.min(run[j], run[(j + 1) % N] + STEP); }
    } };
    slope();
    // A sharp apex read off the photo (COTA's turns 1 and 12) leaves the inside barrier less room than its kerb: the
    // barrier stood on the kerb. No barrier stands there (T.bareL / bareR), out to where it is 2.2 m off the road again;
    // the two arms' barriers end square either side of the tip (world.js). (Spa's La Source, 1.3 m: just behind the kerb,
    // where the photo has the car park's edge, so it stays.)
    T.bareL = new Uint8Array(N); T.bareR = new Uint8Array(N);
    const tight = (sg, run, i) => !T.bridge[i] && !T.under[i] && sg * T.k[i] > 0 && run[i] > 0.3;
    for (const [sg, run, bare] of [[1, T.runL, T.bareL], [-1, T.runR, T.bareR]]) {
      for (let i = 0; i < N; i++) if (tight(sg, run, i) && 1 / Math.abs(T.k[i]) - H[i] - 1.5 < 1.2) bare[i] = 1;
      for (let i = 0; i < N; i++) if (bare[i] === 1) for (const dir of [1, -1]) for (let j = (i + dir + N) % N; !bare[j] && tight(sg, run, j) && run[j] < 2.2; j = (j + dir + N) % N) bare[j] = 2;
      for (let i = 0; i < N; i++) if (bare[i]) run[i] = 0;
    }
  }
  return T;
}

// The pit lane: a lane behind a wall along the start straight, with the garages behind it (drawn by pit.js). This
// finds where it fits and brings that side's barrier in close to the road, as a pit wall is. T.pit = null where no
// stretch of the straight has the room, else:
//   side  1 = driver's left, -1 = right (the inside of the lap where there is room, as at most circuits)
//   from, count  the lap samples it runs along      wall  metres from the road's edge to the pit wall
//   depth  metres of room behind the wall, clear of every other part of the lap
export const PIT_WALL = 3, PIT_EASE = 80;
function planPit(T, L, R, base) {
  const N = T.N, H = T.hw, n = m => Math.round(m / T.ds), w = i => ((i % N) + N) % N;
  T.pit = null;
  // the straight the start line is on, as far back as 520 m and on as far as 260 m
  let a = 0, b = 0; while (a > -n(520) && Math.abs(T.k[w(a - 1)]) < 0.004) a--; while (b < n(260) && Math.abs(T.k[w(b + 1)]) < 0.004) b++;
  if ((b - a) * T.ds < 150) return;
  const own = new Uint8Array(N); for (let i = a; i <= b; i++) own[w(i)] = 1;
  // how deep the room is on side s abeam of sample i: out to the first point that is within reach of another part of the lap
  const STEP = 4, MAX = 48, cols = Math.floor((b - a) / STEP) + 1;
  const depth = s => { const out = new Float32Array(cols);
    for (let c = 0; c < cols; c++) { const i = w(a + c * STEP); let D = 0;
      scan: for (D = 0; D < MAX; D += 4) { const o = s * (H[i] + PIT_WALL + D + 4), x = T.x[i] + T.nx[i] * o, z = T.z[i] + T.nz[i] * o;
        for (let q = 0; q < N; q += 2) { if (own[q]) continue; const dx = x - T.x[q], dz = z - T.z[q], need = H[q] + Math.max(L[q], R[q]) + 4; if (dx * dx + dz * dz < need * need) break scan; } }
      out[c] = T.bridge[i] || T.under[i] ? 0 : D; }
    return out; };
  // the longest run of the straight with at least `min` metres of room; [first column, columns, room]
  const longest = (dep, min) => { let best = [0, 0, 0], c0 = -1; for (let c = 0; c <= cols; c++) { const ok = c < cols && dep[c] >= min; if (ok && c0 < 0) c0 = c; if (!ok && c0 >= 0) { if (c - c0 > best[1]) best = [c0, c - c0, min]; c0 = -1; } } return best; };
  let turn = 0; for (let i = 0; i < N; i++) turn += T.k[i];
  const inside = turn > 0 ? 1 : -1; let pick = null;
  for (const s of [inside, -inside]) { const dep = depth(s);
    for (const [min, len] of [[44, 240], [34, 200], [24, 150]]) { const r = longest(dep, min); if (r[1] * STEP * T.ds >= len) { pick = { s, c0: r[0], cn: r[1], dep }; break; } }
    if (pick) break; }
  if (!pick) return;
  // no longer than 420 m, and that much of it as lies nearest a point 40 m before the line
  let from = a + pick.c0 * STEP, count = (pick.cn - 1) * STEP; const most = n(420);
  if (count > most) { const mid = Math.max(from + most / 2, Math.min(from + count - most / 2, -n(40))); from = Math.round(mid - most / 2); count = most; }
  let room = MAX; for (let c = 0; c < cols; c++) { const i = a + c * STEP; if (i >= from && i <= from + count) room = Math.min(room, pick.dep[c]); }
  const run = pick.s > 0 ? L : R, ease = n(PIT_EASE);
  T.pit = { side: pick.s, from: w(from), count, depth: room, wall: Math.min(PIT_WALL, base) };
  // the wall comes in over 80 m before the lane, runs close to the road beside it, and goes back out after it
  for (let q = -ease; q <= count + ease; q++) { const i = w(from + q), t = q < 0 ? -q / ease : q > count ? (q - count) / ease : 0, sm = t * t * (3 - 2 * t); run[i] = Math.min(run[i], PIT_WALL + Math.max(0, base - PIT_WALL) * sm); }
}
// Metres along the pit lane from where it begins, for lap sample j; -1 when j is not beside it.
export function pitAlong(T, j) { if (!T.pit) return -1; const q = (j - T.pit.from + T.N) % T.N; return q <= T.pit.count ? q * T.ds : -1; }
// Where a point is against the pit lane's ground: u = metres along it, e = metres behind the pit wall's line, and
// out = how far outside that ground the point is (0 inside it). null where there is no pit lane.
export function pitSpot(T, x, z, o = {}) {
  const P = T.pit; if (!P) return null; let best = 1e18, bq = 0;
  for (let q = 0; q <= P.count; q += 2) { const i = (P.from + q) % T.N, dx = x - T.x[i], dz = z - T.z[i], d = dx * dx + dz * dz; if (d < best) { best = d; bq = q; } }
  const i = (P.from + bq) % T.N, dx = x - T.x[i], dz = z - T.z[i], al = dx * T.tx[i] + dz * T.tz[i];
  o.u = bq * T.ds + al; o.e = P.side * (dx * T.nx[i] + dz * T.nz[i]) - T.hw[i] - P.wall; o.i = i;
  const len = P.count * T.ds, ou = Math.max(0, -o.u, o.u - len), oe = Math.max(0, -o.e, o.e - P.depth - 4);
  o.out = Math.hypot(ou, oe); return o;
}

// What lies beside the road, for the newer look (the game runs without this plan unless it is asked for): on each side a
// strip of grass along the road's edge, and beyond it grass, a paved run-off or a gravel trap out to the barrier. Paved
// and gravel go on the outside of corners, from before the corner to after it, where there is room; their ends taper.
// The picture (world.js) and the grip (torcsGround.js) both read this, so what is seen is what is driven on.
//   T.side.gL / gR  = metres from the road's edge to where the grass strip ends (at least the run-off's width = grass all the way)
//   T.side.kindL / kindR = what is beyond the strip: 0 grass, 1 paved, 2 gravel
//   T.side.paintL / paintR = 0..1, how much of a painted band lies along the inner edge of a paved run-off (behind a kerb)
export const SIDE_GRASS = 0, SIDE_PAVED = 1, SIDE_GRAVEL = 2, SIDE_STRIP = 1.8, SIDE_MIN_ROOM = 6;
// Gravel traps on every circuit: the plan of the sides with its paved run-offs made gravel too (the newer look, ?look2, keeps both)
export function gravelTraps(T, line) { if (T.gravelL) return realSides(T, true); planSides(T, line, true); for (const k of [T.side.kindL, T.side.kindR]) for (let i = 0; i < k.length; i++) if (k[i]) k[i] = SIDE_GRAVEL; return T; }
export function planSides(T, line, grip = true) {
  if (T.gravelL) return realSides(T, grip);
  const N = T.N, at = m => Math.round(m / T.ds), wrap = i => ((i % N) + N) % N;
  const S = { grip, gL: new Float32Array(N), gR: new Float32Array(N), kindL: new Uint8Array(N), kindR: new Uint8Array(N), paintL: new Float32Array(N), paintR: new Float32Array(N) };
  const corner = i => Math.abs(T.k[i]) > 0.0035;
  // runs of corner, joined where less than 30 m of straight lies between two that turn the same way
  const runs = []; let i0 = 0; while (i0 < N && corner(i0)) i0++; // start the scan on a straight
  for (let q = 0; q < N; q++) {
    const i = wrap(i0 + q); if (!corner(i)) continue;
    let n = 1; while (n < N && corner(wrap(i + n))) n++;
    const sign = Math.sign(T.k[wrap(i + (n >> 1))]), last = runs[runs.length - 1];
    if (last && last.sign === sign && q - (last.q + last.n) < at(30)) last.n = q + n - last.q; else runs.push({ q, n, sign });
    q += n;
  }
  const wL = new Float32Array(N), wR = new Float32Array(N);
  for (const r of runs) {
    if (r.n < at(14)) continue; // a kink, not a corner
    let vmin = 1e9; for (let q = 0; q < r.n; q++) vmin = Math.min(vmin, line ? line.v[wrap(i0 + r.q + q)] : 40);
    const out = r.sign > 0 ? -1 : 1, kind = vmin < 46 ? SIDE_PAVED : SIDE_GRAVEL; // k > 0 turns left, so the outside is the right; slow corners are paved, quick ones have gravel
    const w = out > 0 ? wL : wR, k = out > 0 ? S.kindL : S.kindR, run = out > 0 ? T.runL : T.runR, lead = at(clamp01((vmin - 20) / 40) * 50 + 45), tail = at(40);
    for (let q = -lead; q < r.n + tail; q++) { const j = wrap(i0 + r.q + q); if (run[j] < SIDE_MIN_ROOM || (T.bridge && T.bridge[j]) || (T.under && T.under[j])) continue; w[j] = 1; k[j] = kind; }
  }
  // ends that taper over about 24 m, and no zone shorter than that
  const ease = (w, kind, run) => {
    const R = at(12), o = new Float32Array(N);
    for (let i = 0; i < N; i++) { let lo = 1; for (let q = -R; q <= R; q++) lo = Math.min(lo, w[wrap(i + q)]); o[i] = lo; }          // pull each end in by 12 m
    const s = new Float32Array(N); for (let i = 0; i < N; i++) { let a = 0; for (let q = -R; q <= R; q++) a += o[wrap(i + q)]; s[i] = a / (2 * R + 1); } // then soften it
    for (let i = 0; i < N; i++) { if (s[i] > 0 && !kind[i]) { for (let q = 1; q <= 2 * R; q++) { const a = kind[wrap(i - q)] || kind[wrap(i + q)]; if (a) { kind[i] = a; break; } } } if (s[i] <= 0.001) { s[i] = 0; kind[i] = SIDE_GRASS; } }
    return s;
  };
  const eL = ease(wL, S.kindL, T.runL), eR = ease(wR, S.kindR, T.runR);
  const kerb = (i, run) => (corner(i) || corner(wrap(i + 12)) || corner(wrap(i - 12))) && run[i] > 1.6; // the kerb rule of world.js and torcsGround.js
  for (let i = 0; i < N; i++) for (const [e, g, run, paint, kind] of [[eL, S.gL, T.runL, S.paintL, S.kindL], [eR, S.gR, T.runR, S.paintR, S.kindR]]) {
    const all = run[i] + 1, u = e[i] * e[i] * (3 - 2 * e[i]);
    // behind a kerb the run-off starts at the kerb's outer edge; elsewhere a strip of grass comes first
    let kb = 0; for (let q = -6; q <= 6; q++) kb += kerb(wrap(i + q), run) ? 1 : 0; kb /= 13;
    const strip = SIDE_STRIP + (1.3 - SIDE_STRIP) * kb;
    g[i] = all + (strip - all) * u; paint[i] = kind[i] === SIDE_PAVED ? kb * u : 0;
  }
  T.side = S; return T;
}
// The plan of the road's sides from the real gravel traps: grass from the road's edge to where the gravel begins, gravel
// from there to the barrier (which fitRunoff put just behind the gravel's far edge), grass everywhere else.
function realSides(T, grip) {
  const N = T.N, S = { grip, real: true, gL: new Float32Array(N), gR: new Float32Array(N), kindL: new Uint8Array(N), kindR: new Uint8Array(N), paintL: new Float32Array(N), paintR: new Float32Array(N) };
  for (const [G, run, g, kind] of [[T.gravelL, T.runL, S.gL, S.kindL], [T.gravelR, T.runR, S.gR, S.kindR]]) for (let i = 0; i < N; i++) {
    const a = G[i * 2], b = G[i * 2 + 1];
    if (b && a < run[i] - 0.5) { g[i] = a; kind[i] = SIDE_GRAVEL; } else g[i] = run[i] + 1;
  }
  // paved ground from the photo: to the barrier = a paved run-off; shorter = a paved band along the edge, then grass or gravel
  if (T.pavedL) { S.pvL = new Float32Array(N); S.pvR = new Float32Array(N);
    for (const [P, run, g, kind, pv] of [[T.pavedL, T.runL, S.gL, S.kindL, S.pvL], [T.pavedR, T.runR, S.gR, S.kindR, S.pvR]]) for (let i = 0; i < N; i++) {
      const w = Math.min(P[i], kind[i] ? g[i] : run[i]);
      if (w < 1.5) continue;
      if (!kind[i] && w >= run[i] - 2) { kind[i] = SIDE_PAVED; g[i] = 0; } else pv[i] = w;
    } }
  T.side = S; return T;
}
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
