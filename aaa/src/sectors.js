import { keep } from './phys.js';
// Sector times, the gap to the best lap, the optimal lap and the predicted lap, for one circuit. Sums only: no page, no
// drawing. The game says where the car is (metres round the lap) and what the race clock reads; this keeps, per circuit,
// the best lap with the time it reached every 10 m, and the best time ever in each of the three sectors.
import { MIN_LAP } from './laps.js';

// STEP: metres between the times kept of a lap. JUMP: a move of more than this between two reports is no driving (the car
// was put somewhere else), and that lap sets no best. SHORT: a lap may end this far short of the full distance and still be
// a lap (reports can come a frame apart); anything shorter was not driven round and is not a lap at all.
const STEP = 10, JUMP = 100, SHORT = 30;
const whole = a => Array.isArray(a) && a.every(x => Number.isInteger(x) && x >= 0), three = a => whole(a) && a.length === 3 && a.every(x => x > 0);
const sum = a => a.reduce((x, y) => x + y, 0);

export const fmtSector = t => t == null ? '' : t < 60 ? t.toFixed(3) : Math.floor(t / 60) + ':' + (t % 60 < 10 ? '0' : '') + (t % 60).toFixed(3);
export const fmtGap = g => g == null ? '' : (g < 0 ? '-' : '+') + Math.abs(g).toFixed(3);

// What is kept, all in whole milliseconds: t = the best lap, s = its three sectors, b = the best time ever in each sector,
// d = how long the best lap took over each 10 m; with the lap's length and the two sector lines it was measured on. A
// record that does not add up (another length, a lap of 20 s or less, sectors that are not the lap) is ignored whole.
function load(store, key, L, at, n) {
  let r; try { r = store.get(key); if (typeof r === 'string') r = JSON.parse(r); } catch { return null; }
  if (!r || typeof r !== 'object' || r.v !== 1 || !(Math.abs(r.len - L) < 0.5) || !Array.isArray(r.lines) || r.lines.length !== 2 || !at.every((x, i) => Math.abs(r.lines[i] - x) < 0.5)) return null;
  if (!Number.isInteger(r.t) || !(r.t > MIN_LAP * 1000) || !three(r.s) || sum(r.s) !== r.t || !three(r.b) || !r.b.every((x, i) => x <= r.s[i])) return null;
  if (!whole(r.d) || r.d.length !== n || sum(r.d) > r.t) return null;
  const trace = new Float64Array(n + 1); for (let k = 0; k < n; k++) trace[k + 1] = trace[k] + r.d[k];
  return { t: r.t, sec: [...r.s], bs: [...r.b], trace };
}

// length = the lap in metres; circuit = its id; store = { get(key), set(key, value) }, handed plain objects (it may keep
// them as text); lines = where sectors one and two end, in metres (left out: at one third and two thirds).
// Times go in and come out in seconds; inside they are milliseconds, whole wherever they are compared or kept.
export function makeSectors({ length: L, circuit, store, lines }) {
  const n = Math.floor(L / STEP), key = keep('apex.sectors.' + circuit);
  const at = lines && lines.length === 2 && 0 < lines[0] && lines[0] < lines[1] && lines[1] < L ? [lines[0], lines[1]] : [L / 3, 2 * L / 3];
  const kept = load(store, key, L, at, n);
  // best = the best lap { t, sec }, bs = the best three sectors, ref = when the best lap reached each 10 m, cur = the same for the lap being driven
  let best = kept && { t: kept.t, sec: kept.sec }, bs = kept && kept.bs, ref = kept ? kept.trace : new Float64Array(n + 1), cur = new Float64Array(n + 1);
  // p = how far round this lap the car is (below 0: it has backed over the line), far = the furthest it has been, next = the
  // next 10 m mark to time, sec = the sector being driven, cut = when that sector began, ok = no jump so far,
  // counts = the game has not said the lap is off, held = the lap finished last
  let on = false, t0 = 0, p = 0, far = 0, next = 1, sec = 0, cut = 0, ok = true, counts = true, lastS = -1, lastT = 0, held = null;
  const split = [0, 0, 0], st = ['none', 'none', 'none'];
  const colour = (i, t) => !bs || t < bs[i] ? 'purple' : t < best.sec[i] ? 'green' : 'yellow';
  const near = s => s > L / 2 ? s - L : s;
  // when the best lap was x metres round
  const refAt = x => { const k = Math.min(n, Math.floor(x / STEP)), x0 = k * STEP, x1 = k < n ? x0 + STEP : L, a = ref[k], b = k < n ? ref[k + 1] : best.t; return x1 > x0 ? a + (b - a) * Math.min(1, (x - x0) / (x1 - x0)) : b; };
  const save = () => {
    const d = new Array(n); for (let k = 0; k < n; k++) d[k] = ref[k + 1] - ref[k];
    try { store.set(key, { v: 1, len: +L.toFixed(1), lines: at.map(x => +x.toFixed(1)), t: best.t, s: [...best.sec], b: [...bs], d }); } catch { /* storage full or blocked: the bests last until the page is closed */ }
  };

  return {
    lines: [...at],
    // the car has just crossed the line and a timed lap begins
    start(now) {
      on = true; t0 = now; next = 1; sec = 0; cut = 0; ok = counts = true; cur[0] = 0;
      // where the car was last reported, if that was a moment ago; otherwise the first report of the lap says
      if (lastS >= 0 && Math.abs(now - lastT) < 0.5) { p = near(lastS); if (Math.abs(p) > JUMP) ok = false; } else { lastS = -1; p = 0; }
      far = Math.max(0, p);
    },
    // every step or every frame: s = metres round the lap, now = the race clock, valid = false once the lap will not count
    update(s, now, valid = true) {
      const from = lastS, was = lastT; lastS = s; lastT = now;
      if (!on) return;
      if (!valid) counts = false;
      if (from < 0) { p = near(s); far = Math.max(0, p); if (Math.abs(p) > JUMP) ok = false; return; }
      let d = s - from; if (d > L / 2) d -= L; else if (d < -L / 2) d += L;
      if (Math.abs(d) > JUMP) ok = false;
      const p0 = p; p += d;
      // Only new ground is timed, so backing up, or s stepping back a little as it does in a bend, changes nothing. Each
      // mark and line passed in this move gets the moment the move reached it (a lap begun past one: the moment it began).
      if (p <= far) return;
      const k = (now - was) * 1000 / (p - p0), base = (was - t0) * 1000;
      while (next <= n && next * STEP <= p) { cur[next] = base + Math.max(0, next * STEP - p0) * k; next++; }
      while (sec < 2 && at[sec] <= p) { const t = Math.round(base + Math.max(0, at[sec] - p0) * k); split[sec] = t - cut; cut = t; st[sec] = colour(sec, split[sec]); sec++; }
      far = p;
    },
    // The line is crossed again. valid = the game's word on the lap. Returns the lap's facts, or null (and changes nothing)
    // when no lap was being timed or the car has not been round: the lap then carries on.
    finish(now, valid = true) {
      if (!on || sec < 2 || far < L - SHORT) return null;
      const time = Math.round((now - t0) * 1000), a = Math.min(time, (lastT - t0) * 1000);
      for (; next <= n; next++) cur[next] = a + (next * STEP - far) * (time - a) / (L - far);
      split[2] = time - cut;
      const counted = valid && counts && ok && time > MIN_LAP * 1000, pb = counted && (!best || time < best.t), was = best ? best.t : 0;
      st[2] = colour(2, split[2]); if (!counted) st.fill('none');
      if (counted) {
        let change = pb;
        if (!bs) { bs = [...split]; change = true; } else for (let i = 0; i < 3; i++) if (split[i] < bs[i]) { bs[i] = split[i]; change = true; }
        if (pb) { for (let k = 1; k <= n; k++) cur[k] = Math.round(cur[k]); best = { t: time, sec: [...split] }; const x = ref; ref = cur; cur = x; }
        if (change) save();
      }
      on = false;
      return held = { time: time / 1000, sectors: split.map(x => x / 1000), states: [...st], counted, pb, gap: was ? (time - was) / 1000 : null };
    },
    // a new race or session: no lap is being timed, nothing is left on show
    reset() { on = false; lastS = -1; held = null; },
    // For the screen. Each sector shows its last finished time: this lap's once driven, until then the lap before's
    // (old: true). live = the sector being driven, running = seconds spent in it. A lap that will not count shows no colours.
    view() {
      const run = on ? Math.max(0, lastT - t0) * 1000 : 0, good = counts && ok;
      const gap = on && best ? (run - refAt(Math.min(L, far))) / 1000 : null;
      const sectors = split.map((t, i) => on && i < sec ? { time: t / 1000, state: good ? st[i] : 'none', live: false, old: false }
        : held ? { time: held.sectors[i], state: held.states[i], live: on && i === sec, old: true } : { time: null, state: 'none', live: on && i === sec, old: false });
      return { on, time: on ? run / 1000 : null, running: on ? (run - cut) / 1000 : null, sectors, gap, predicted: gap == null ? null : best.t / 1000 + gap,
        optimal: bs ? sum(bs) / 1000 : null, best: best ? best.t / 1000 : null, bestSectors: bs ? bs.map(x => x / 1000) : null, counts: !on || good, last: held };
    }
  };
}
