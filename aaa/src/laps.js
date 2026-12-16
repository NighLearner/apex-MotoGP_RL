import { keep } from './phys.js';
// Lap times and the ghost lap, kept in the browser for now. The leaderboard server will replace the storage, not the calls.
const HZ = 20, KEEP = 20;
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked: the lap just is not kept */ } };

export const fmtLap = t => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3); };

// No lap of any circuit here takes 20 s or less (the leaderboard server uses the same floor). A stored time at or under it
// came from a fault in the lap clock (a second race in one visit kept the first race's clock, giving times below zero),
// so it is dropped wherever laps are read.
export const MIN_LAP = 20;
// fastest laps on one circuit, quickest first
export const topLaps = id => { const all = read(keep('apex.laps.' + id), []), ok = Array.isArray(all) ? all.filter(l => l && l.t > MIN_LAP) : []; if (ok.length !== all.length) write(keep('apex.laps.' + id), ok); return ok; };
export function addLap(id, time, info, team) {
  if (!(time > MIN_LAP)) return topLaps(id);
  const laps = topLaps(id); laps.push({ info, team, t: Math.round(time * 1000) / 1000, at: new Date().toISOString().slice(0, 10) });
  laps.sort((a, b) => a.t - b.t); laps.length = Math.min(laps.length, KEEP); write(keep('apex.laps.' + id), laps);
  return laps;
}
export const bestLap = id => { const l = topLaps(id); return l.length ? l[0].t : 0; };

// Ghost: where the car was through a lap, 20 times a second, in centimetres and milliradians.
export function makeGhost(id) {
  let best = read(keep('apex.ghost.' + id), null), rec = null, next = 0;
  if (best && !(best.t > MIN_LAP)) { best = null; try { localStorage.removeItem(keep('apex.ghost.' + id)); } catch { /* storage blocked */ } }
  return {
    get time() { return best ? best.t : 0; },
    begin() { rec = []; next = 0; },
    sample(t, car) { if (!rec || t < next) return; next += 1 / HZ; rec.push(Math.round(car.x * 100), Math.round(car.y * 100), Math.round(car.z * 100), Math.round(car.h * 1000), Math.round((car.pitch || 0) * 1000), Math.round((car.roll || 0) * 1000)); },
    // keep the lap just finished if it is the quickest valid one
    finish(time, valid) { if (rec && valid && time > MIN_LAP && (!best || time < best.t)) { best = { t: time, f: rec }; write(keep('apex.ghost.' + id), best); } rec = null; },
    // where the ghost is t seconds into its lap; false when there is none or its lap is over
    pose(t, out) {
      if (!best || t < 0 || t > best.t) return false;
      const f = best.f, n = f.length / 6, u = Math.min(t * HZ, n - 1.001), i = Math.floor(u), k = u - i, a = i * 6, b = a + 6;
      const mix = q => f[a + q] + (f[b + q] - f[a + q]) * k;
      let dh = (f[b + 3] - f[a + 3]) / 1000; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      out.x = mix(0) / 100; out.y = mix(1) / 100; out.z = mix(2) / 100; out.h = f[a + 3] / 1000 + dh * k; out.pitch = mix(4) / 1000; out.roll = mix(5) / 1000;
      return true;
    }
  };
}

// A real driver's lap from F1's own data (public/ghosts/, made by tools/physics/real/ghost.mjs), in the same format;
// nothing of the player's is kept in it
export function fixedGhost(data) {
  const best = { t: data.t, f: data.f };
  return { time: data.t, real: data, begin() {}, sample() {}, finish() {}, pose(t, out) { if (t < 0 || t > best.t) return false; return poseOf(best, t, out); } };
}
function poseOf(best, t, out) {
  const f = best.f, n = f.length / 6, u = Math.min(t * HZ, n - 1.001), i = Math.floor(u), k = u - i, a = i * 6, b = a + 6;
  const mix = q => f[a + q] + (f[b + q] - f[a + q]) * k;
  let dh = (f[b + 3] - f[a + 3]) / 1000; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  out.x = mix(0) / 100; out.y = mix(1) / 100; out.z = mix(2) / 100; out.h = f[a + 3] / 1000 + dh * k; out.pitch = mix(4) / 1000; out.roll = mix(5) / 1000;
  return true;
}

export const settings = { get: (k, d) => read('apex.set.' + k, d), set: (k, v) => write('apex.set.' + k, v) };
