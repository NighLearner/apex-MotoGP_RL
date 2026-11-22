// Track geometry: closed spline -> evenly spaced samples with tangent, curvature, slope and banking.
const TAU = Math.PI * 2;
export const wrapPi = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

function ovalPts() {
  const R = 230, H = 350, p = [];
  for (const x of [0, 120, 240, 350]) p.push([x, R, 0]);
  for (let i = 1; i < 8; i++) { const a = i * Math.PI / 8; p.push([H + R * Math.sin(a), R * Math.cos(a), 0]); }
  for (const x of [350, 240, 120, 0, -120, -240, -350]) p.push([x, -R, 0]);
  for (let i = 1; i < 8; i++) { const a = i * Math.PI / 8; p.push([-H - R * Math.sin(a), -R * Math.cos(a), 0]); }
  for (const x of [-350, -240, -120]) p.push([x, R, 0]);
  return p;
}

// Original layouts (metres). [x, z, height]
export const TRACK_DEFS = {
  harbor: {
    name: 'Harbor Ring', width: 14, runL: 10, runR: 10, bankDeg: 0, defaultLaps: 3,
    pts: [
      [-100, -350, 0], [150, -350, 0], [350, -350, 0], [500, -335, 1], [575, -265, 3], [570, -150, 6],
      [480, -50, 8], [440, 60, 10], [500, 170, 12], [520, 290, 12], [440, 380, 11], [300, 390, 9],
      [180, 320, 7], [100, 200, 5], [0, 140, 4], [-120, 180, 5], [-200, 290, 7], [-320, 370, 9],
      [-480, 350, 9], [-600, 250, 7], [-650, 80, 5], [-620, -60, 3], [-700, -170, 2], [-690, -290, 0.5],
      [-610, -345, 0], [-400, -350, 0]
    ]
  },
  bowl: { name: 'Thunder Bowl', width: 18, runL: 9, runR: 2.5, bankDeg: 16, defaultLaps: 8, pts: ovalPts() }
};

export function buildTrack(def) {
  const P = def.pts, n = P.length, dense = [];
  const cr = (a, b, c, d, t) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let j = 0; j < 32; j++) { const t = j / 32; dense.push([cr(p0[0], p1[0], p2[0], p3[0], t), cr(p0[1], p1[1], p2[1], p3[1], t), cr(p0[2], p1[2], p2[2], p3[2], t)]); }
  }
  const m = dense.length, cum = [0];
  for (let i = 1; i <= m; i++) { const a = dense[i - 1], b = dense[i % m]; cum[i] = cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]); }
  const len = cum[m], N = Math.round(len / 2), ds = len / N;
  const T = { name: def.name, N, ds, len, halfW: def.width / 2, runL: def.runL, runR: def.runR };
  for (const k of ['x', 'z', 'y', 'tx', 'tz', 'nx', 'nz', 'th', 'k', 'slope', 'bank']) T[k] = new Float32Array(N);
  let j = 0;
  for (let k = 0; k < N; k++) {
    const target = k * ds;
    while (cum[j + 1] < target) j++;
    const f = (target - cum[j]) / (cum[j + 1] - cum[j]), a = dense[j], b = dense[(j + 1) % m];
    T.x[k] = a[0] + (b[0] - a[0]) * f; T.z[k] = a[1] + (b[1] - a[1]) * f; T.y[k] = a[2] + (b[2] - a[2]) * f;
  }
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N, b = (i + 1) % N;
    const dx = T.x[b] - T.x[a], dz = T.z[b] - T.z[a], l = Math.hypot(dx, dz);
    T.tx[i] = dx / l; T.tz[i] = dz / l; T.nx[i] = T.tz[i]; T.nz[i] = -T.tx[i];
    T.th[i] = Math.atan2(dx, dz); T.slope[i] = (T.y[b] - T.y[a]) / (2 * ds);
  }
  const raw = new Float32Array(N);
  for (let i = 0; i < N; i++) raw[i] = wrapPi(T.th[(i + 1) % N] - T.th[(i - 1 + N) % N]) / (2 * ds);
  const smooth = (src, dst, r) => { for (let i = 0; i < N; i++) { let s = 0; for (let q = -r; q <= r; q++) s += src[(i + q + N) % N]; dst[i] = s / (2 * r + 1); } };
  smooth(raw, T.k, 3);
  if (def.bankDeg) {
    let kmax = 0; for (let i = 0; i < N; i++) kmax = Math.max(kmax, Math.abs(T.k[i]));
    const b0 = new Float32Array(N), B = def.bankDeg * Math.PI / 180;
    for (let i = 0; i < N; i++) b0[i] = B * Math.max(-1, Math.min(1, T.k[i] / (kmax * 0.9)));
    smooth(b0, T.bank, 25);
    for (let i = 0; i < N; i++) T.y[i] += (T.halfW + def.runL) * Math.tan(Math.abs(T.bank[i]));
    for (let i = 0; i < N; i++) T.slope[i] = (T.y[(i + 1) % N] - T.y[(i - 1 + N) % N]) / (2 * ds);
  }
  // DRS zones: the two longest straights
  const runs = []; let start = 0;
  while (start < N && Math.abs(T.k[start]) < 0.0015) start++;
  if (start < N) {
    let runStart = -1;
    for (let q = 1; q <= N; q++) {
      const i = (start + q) % N, straight = Math.abs(T.k[i]) < 0.0015;
      if (straight && runStart < 0) runStart = i;
      if (!straight && runStart >= 0) { const L = ((i - runStart + N) % N) * ds; if (L > 350) runs.push([runStart, i, L]); runStart = -1; }
    }
  }
  runs.sort((a, b) => b[2] - a[2]);
  T.drs = runs.slice(0, 2).map(r => [((r[0] * ds) + 70) % len, r[1] * ds]);
  return T;
}

export function inDrsZone(T, s) { return T.drs.some(z => z[0] < z[1] ? (s >= z[0] && s < z[1]) : (s >= z[0] || s < z[1])); }

// Find the nearest track sample. hint<0 = search everything.
export function locate(T, x, z, hint, out) {
  const N = T.N; let best = 1e18, bi = 0;
  if (hint < 0) { for (let i = 0; i < N; i++) { const dx = x - T.x[i], dz = z - T.z[i], d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } } }
  else for (let q = -30; q <= 30; q++) { const i = (hint + q + N) % N, dx = x - T.x[i], dz = z - T.z[i], d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } }
  const dx = x - T.x[bi], dz = z - T.z[bi];
  out.idx = bi;
  out.s = (bi * T.ds + dx * T.tx[bi] + dz * T.tz[bi] + T.len) % T.len;
  out.d = dx * T.nx[bi] + dz * T.nz[bi];
  return out;
}
