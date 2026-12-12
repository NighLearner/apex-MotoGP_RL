// The replay's director: which car the trackside cameras show, and when to cut. The whole race is on the tape, so the
// director knows what is coming and cuts to a car a moment before something happens to it, wherever it is in the field:
// cars touching, an overtake, a car spinning or leaving the road, two cars close together. With nothing going on it
// stays on a car for 8 s (12 s on two cars fighting) and then moves on; a shot is never cut for an event inside 4 s, so the back of the field is seen too.
const STEP = 0.25; // seconds between the moments judged
// points for what is happening to a car at a moment
const TOUCH = 10, SPIN = 8, PASS = 7, CLOSE = 3, OWN = 0.6;

// shots: [{ t0, t1, k, with }] covering the tape from `from` seconds; k = the car shown, with = the car beside it (or -1)
export function planShots(tp, from = 0) {
  const d = tp.data, hz = tp.hz, n = tp.n, N = d.length, X = 0, Z = 2, H = 3, V = 7, DIST = 8, FLAGS = 12;
  const steps = Math.floor((n - 1) / hz / STEP), score = [], near = [];
  const at = (k, c, t) => d[k][c][Math.min(n - 1, Math.round(t * hz))];
  const shown = (k, t) => !(at(k, FLAGS, t) & 1);
  const me = tp.head.cars.findIndex(c => c.me);
  for (let s = 0; s <= steps; s++) {
    const t = s * STEP, sc = new Float32Array(N), nb = new Int16Array(N).fill(-1), best = new Float32Array(N).fill(1e9);
    for (let a = 0; a < N; a++) {
      if (!shown(a, t)) { sc[a] = -1; continue; }
      const v = at(a, V, t);
      // spinning or off the road: the car points well away from where it is going, or loses speed fast
      const t2 = Math.min(t + STEP, (n - 1) / hz), mx = at(a, X, t2) - at(a, X, t), mz = at(a, Z, t2) - at(a, Z, t), h = at(a, H, t);
      if (v > 4 && Math.hypot(mx, mz) > 0.5) { let off = Math.atan2(mx, mz) - h; off = Math.atan2(Math.sin(off), Math.cos(off)); if (Math.abs(off) > 0.5) sc[a] = Math.max(sc[a], SPIN); }
      if (at(a, V, Math.max(0, t - 1)) - v > 18) sc[a] = Math.max(sc[a], SPIN);
      for (let b = 0; b < N; b++) {
        if (b === a || !shown(b, t)) continue;
        const g = Math.hypot(at(a, X, t) - at(b, X, t), at(a, Z, t) - at(b, Z, t));
        if (g < best[a]) { best[a] = g; nb[a] = b; }
        if (g < 3.2 && v > 3) sc[a] = Math.max(sc[a], TOUCH);
        else if (g < 14) sc[a] = Math.max(sc[a], CLOSE * (1 - g / 14) + 1);
        // an overtake: the two swap order on the road within the next second while close
        if (g < 30 && t >= 1) { const was = at(a, DIST, t - 1) - at(b, DIST, t - 1), now = at(a, DIST, t) - at(b, DIST, t); if (Math.sign(was) !== Math.sign(now) && Math.abs(was) < 40) sc[a] = Math.max(sc[a], PASS); }
      }
      if (a === me) sc[a] += OWN;
    }
    score.push(sc); near.push(nb);
  }
  // what is worth showing from each moment: the best of the next 3 s, a little less for what is further off
  const ahead = score.map((_, s) => { const o = new Float32Array(N); for (let k = 0; k < N; k++) { let m = -1; for (let q = 0; q < 12 && s + q < score.length; q++) m = Math.max(m, score[s + q][k] - q * 0.15); o[k] = m; } return o; });
  const shots = []; let s = Math.max(0, Math.floor(from / STEP)), cur = -1, start = s, seen = new Float32Array(N);
  const pick = (s, not) => { let k = -1, v = -1e9; for (let c = 0; c < N; c++) { if (ahead[s][c] < 0) continue; const w = ahead[s][c] - (c === not ? 1.5 : 0) - seen[c] * 0.08; if (w > v) { v = w; k = c; } } return k; };
  cur = pick(s, -1); if (cur < 0) cur = Math.max(0, me);
  for (s = start + 1; s < score.length; s++) {
    const len = (s - start) * STEP, here = ahead[s][cur], k = pick(s, -1);
    const gone = here < 0, event = k >= 0 && k !== cur && ahead[s][k] >= PASS && ahead[s][k] > here + 2 && len >= 4, done = len >= 8 + (here >= CLOSE ? 4 : 0);
    if (gone || event || done) {
      shots.push({ t0: start * STEP, t1: s * STEP, k: cur, with: near[start][cur] });
      seen[cur] += len; start = s; cur = event || gone ? k : pick(s, cur); if (cur < 0) cur = Math.max(0, me);
    }
  }
  shots.push({ t0: start * STEP, t1: (n - 1) / hz, k: cur, with: near[start]?.[cur] ?? -1 });
  return shots;
}

export function shotAt(shots, t) { let lo = 0, hi = shots.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (shots[m].t0 <= t) lo = m; else hi = m - 1; } return shots[lo]; }
