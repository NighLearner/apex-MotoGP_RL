// The top level of opponents ("Pro"): what it drives by on a circuit.
//
// The other levels drive the racing line of raceline.js at speeds worked out from a careful guess of the car's grip. Pro
// drives its own line, which uses more of the road's width, at speeds it has practised: tools/circuits/practice.mjs laps
// the circuit many times on the game's physics, slows the plan before every place the car ran wide or slid and raises it
// where it had room, and writes what it ends with to public/circuits/pro/<id>.json. Same car, same physics: only the
// driver knows the circuit better. A circuit with no such file (or one whose shape has changed since) has no Pro
// driver, and the opponents then drive there as on Hard.
//
// Searched laps. tools/circuits/lap-search.mjs goes further: it tries many thousands of laps, each a little different,
// and keeps what is quicker. It is not tied to any line: the path it ends with goes anywhere on the road and a little
// past its edge (one to three wheels off, never all four: the rule a player's lap is held to). Where a circuit's file
// carries such a path (d), Pro drives that path at that lap's speeds, in the plain car.
//
// Help. Gourav asked that Pro beat the best lap on every circuit's leaderboard. The plain car at its limit does not:
// those laps were set on a light tank, in a slipstream, or across grass that grips for a player at the Beginner level.
// So a file may carry help = { fuel, grip, drag } (torcsCar.js, works): the Pro AI cars on that circuit are lighter, have
// more tyre grip and less air drag than the player's car, by the least that made the practised lap quicker than the
// board's best when the file was made (practice.mjs BEAT=1). This is the one place where an AI car is not the player's car.
import { raceLine } from './raceline.js';

export const PRO_MARGIN = 1.3; // metres Pro's line stays from the road's edge (the usual line: 1.9)

export const proLine = T => raceLine(T, undefined, PRO_MARGIN);
// a number that changes if the line does, kept in the file so that a plan is never driven on a line it was not made for
export const lineSum = line => { let s = 0; for (let i = 0; i < line.d.length; i++) s += Math.abs(line.d[i]); return Math.round(s * 10); };

// A path of the car's own: d = metres to the left of the road's middle at every sample (it may be past the road's edge).
// Gives what a racing line gives: where it is and how sharply it bends (worked out as raceline.js does).
export function pathFrom(T, d) {
  const N = T.N, x = new Float32Array(N), z = new Float32Array(N), raw = new Float32Array(N), kap = new Float32Array(N);
  for (let i = 0; i < N; i++) { x[i] = T.x[i] + T.nx[i] * d[i]; z[i] = T.z[i] + T.nz[i] * d[i]; }
  for (let i = 0; i < N; i++) {
    const a = (i - 3 + N) % N, b = (i + 3) % N, ax = x[i] - x[a], az = z[i] - z[a], bx = x[b] - x[i], bz = z[b] - z[i];
    raw[i] = 2 * Math.abs(ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(x[b] - x[a], z[b] - z[a]) || 1);
  }
  for (let i = 0; i < N; i++) { let s = 0; for (let j = -2; j <= 2; j++) s += raw[(i + j + N) % N]; kap[i] = s / 5; }
  return { x, z, d, kap };
}

// file = the plan file's contents; gives { line, v, lap, help } or null.
//   from practice.mjs: { n, sum, v: speeds in tenths of m/s } on the Pro line.
//   from lap-search.mjs: also d = the path it found (mm to the left of the road's middle) and q = what its speeds are divided by.
// sum is the Pro line's own number for this circuit either way: a plan made for another shape of the circuit is refused.
export function proFrom(T, file) {
  if (!file || file.n !== T.N || !Array.isArray(file.v) || file.v.length !== T.N) return null;
  let line = proLine(T); if (lineSum(line) !== file.sum) return null;
  if (Array.isArray(file.d)) { if (file.d.length !== T.N) return null; line = pathFrom(T, Float32Array.from(file.d, x => x / 1000)); line.full = !!file.full; } // full: searched with the driver that holds full throttle in fast bends (torcsCar.js, proHands)
  const v = new Float32Array(T.N), q = file.q || 10; for (let i = 0; i < T.N; i++) v[i] = file.v[i] / q;
  const h = file.help, help = h && typeof h === 'object' ? { fuel: Number.isFinite(h.fuel) ? h.fuel : undefined, grip: h.grip > 0 ? h.grip : undefined, drag: h.drag > 0 ? h.drag : undefined } : null;
  return { line, v, lap: file.lap, help };
}
export async function loadPro(T, id) {
  try { const r = await fetch('/circuits/pro/' + id + '.json'); return r.ok ? proFrom(T, await r.json()) : null; } catch { return null; }
}
