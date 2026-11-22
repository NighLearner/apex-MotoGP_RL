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

export function buildTrack(def) {
  const P = def.pts, n = P.length, dense = [];
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let j = 0; j < 32; j++) { const t = j / 32; dense.push([0, 1, 2].map(k => cr(p0[k], p1[k], p2[k], p3[k], t))); }
  }
  const m = dense.length, cum = [0];
  for (let i = 1; i <= m; i++) { const a = dense[i - 1], b = dense[i % m]; cum[i] = cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]); }
  const len = cum[m], N = Math.round(len / 2), ds = len / N;
  const T = { name: def.name, N, ds, len, halfW: def.width / 2 };
  for (const k of ['x', 'z', 'y', 'tx', 'tz', 'nx', 'nz', 'th', 'k', 'slope']) T[k] = new Float32Array(N);
  let j = 0;
  for (let i = 0; i < N; i++) {
    const s = i * ds; while (cum[j + 1] < s) j++;
    const f = (s - cum[j]) / (cum[j + 1] - cum[j]), a = dense[j], b = dense[(j + 1) % m];
    T.x[i] = a[0] + (b[0] - a[0]) * f; T.z[i] = a[1] + (b[1] - a[1]) * f; T.y[i] = a[2] + (b[2] - a[2]) * f;
  }
  const smooth = (src, r) => { const d = new Float32Array(N); for (let i = 0; i < N; i++) { let s = 0; for (let q = -r; q <= r; q++) s += src[(i + q + N) % N]; d[i] = s / (2 * r + 1); } return d; };
  T.y = smooth(T.y, 12);
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N, b = (i + 1) % N, dx = T.x[b] - T.x[a], dz = T.z[b] - T.z[a], l = Math.hypot(dx, dz);
    T.tx[i] = dx / l; T.tz[i] = dz / l; T.nx[i] = T.tz[i]; T.nz[i] = -T.tx[i]; // n points to the driver's left
    T.th[i] = Math.atan2(dx, dz); T.slope[i] = (T.y[b] - T.y[a]) / (2 * ds);
  }
  const raw = new Float32Array(N);
  for (let i = 0; i < N; i++) raw[i] = wrapPi(T.th[(i + 1) % N] - T.th[(i - 1 + N) % N]) / (2 * ds);
  T.k = smooth(raw, 3); // + = turning left
  return T;
}

// Nearest track sample to a point. hint < 0 searches the whole lap.
export function locate(T, x, z, hint, out) {
  const N = T.N; let best = 1e18, bi = 0;
  const test = i => { const dx = x - T.x[i], dz = z - T.z[i], d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } };
  if (hint < 0) for (let i = 0; i < N; i++) test(i);
  else for (let q = -40; q <= 40; q++) test((hint + q + N) % N);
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
