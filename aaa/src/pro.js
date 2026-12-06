// The top level of opponents ("Pro"): what it drives by on a circuit.
//
// The other levels drive the racing line of raceline.js at speeds worked out from a careful guess of the car's grip. Pro
// drives its own line, which uses more of the road's width, at speeds it has practised: tools/circuits/practice.mjs laps
// the circuit many times on the game's physics, slows the plan before every place the car ran wide or slid and raises it
// where it had room, and writes what it ends with to public/circuits/pro/<id>.json. Same car, same physics: only the
// driver knows the circuit better. A circuit with no such file (or one whose shape has changed since) has no Pro
// driver, and the opponents then drive there as on Hard.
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

// file = the practice file's contents ({ n, sum, v: speeds in tenths of m/s }); gives { line, v } or null
export function proFrom(T, file) {
  if (!file || file.n !== T.N || !Array.isArray(file.v) || file.v.length !== T.N) return null;
  const line = proLine(T); if (lineSum(line) !== file.sum) return null;
  const v = new Float32Array(T.N); for (let i = 0; i < T.N; i++) v[i] = file.v[i] / 10;
  const h = file.help, help = h && typeof h === 'object' ? { fuel: Number.isFinite(h.fuel) ? h.fuel : undefined, grip: h.grip > 0 ? h.grip : undefined, drag: h.drag > 0 ? h.drag : undefined } : null;
  return { line, v, lap: file.lap, help };
}
export async function loadPro(T, id) {
  try { const r = await fetch('/circuits/pro/' + id + '.json'); return r.ok ? proFrom(T, await r.json()) : null; } catch { return null; }
}
