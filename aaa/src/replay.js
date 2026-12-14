// Race replays: where every car was, 20 times a second, kept while a race is driven and packed small enough to share.
// A tape holds, for each car, a column of whole numbers per quantity (position in cm, heading in 1/4096 rad, ...).
// Packing stores each column as differences (twice over for the smooth ones: a car's position changes by about the
// same amount from one sample to the next), written as variable-length numbers, then gzip. The file starts with a
// small JSON header that says what is in it; the game cleans every name and number in it again when it is opened.
export const HZ = 20, VERSION = 1, MAX_BYTES = 1 << 20;
// [name, scale, how many times differenced]
const COLS = [['x', 100, 2], ['y', 100, 2], ['z', 100, 2], ['h', 4096, 2], ['roll', 1000, 1], ['pitch', 1000, 1], ['delta', 1000, 1], ['v', 20, 1], ['dist', 10, 2], ['rpm', 0.02, 1], ['thr', 20, 1], ['gear', 1, 1], ['flags', 1, 1]];
export const FLAG_HIDDEN = 1, FLAG_BRAKE = 2;
const NC = COLS.length;

// A tape being recorded. cars: [{ team, name, paint, me, bot }] in a fixed order; add() takes the same order. Kept in
// whole-number arrays that grow as the race goes; a race past 30 minutes of samples drops every other one (half the rate).
const FULL = HZ * 60 * 30;
export function makeTape(head) {
  let cap = HZ * 60, n = 0, every = 1;
  const cols = head.cars.map(() => COLS.map(() => new Int32Array(cap))), prevH = head.cars.map(() => null); let at = new Float64Array(cap);
  const tape = {
    head, cols, get n() { return n; }, get at() { return at; }, get rate() { return HZ / every; }, get seconds() { return n * every / HZ; },
    // one sample: for each car { x, y, z, h, roll, pitch, delta, v, dist, rpm, thr, gear, brake, hidden }; when: the room's
    // clock time of the sample (ms), in a room race (0 otherwise), so other players' real reports can be matched to it
    add(poses, when = 0) {
      if (n === cap) {
        if (cap >= FULL) { for (const car of cols) for (const c of car) for (let i = 0; i < n / 2; i++) c[i] = c[2 * i]; for (let i = 0; i < n / 2; i++) at[i] = at[2 * i]; n = Math.floor(n / 2); every *= 2; tape.skip = every; }
        else { cap *= 2; for (const car of cols) for (let f = 0; f < NC; f++) { const b = new Int32Array(cap); b.set(car[f]); car[f] = b; } const b = new Float64Array(cap); b.set(at); at = b; }
      }
      if (tape.skip && --tape.skip > 0) return; tape.skip = every; // after halving: keep one sample in every `every`
      for (let k = 0; k < cols.length; k++) {
        const p = poses[k] || {}, c = cols[k];
        let h = p.h || 0; if (prevH[k] !== null) h = prevH[k] + Math.atan2(Math.sin(h - prevH[k]), Math.cos(h - prevH[k])); prevH[k] = h; // turned into one unbroken angle, so the differences stay small
        const v = [p.x, p.y, p.z, h, p.roll, p.pitch, p.delta, p.v, p.dist, p.rpm, p.thr, p.gear, (p.hidden ? FLAG_HIDDEN : 0) | (p.brake ? FLAG_BRAKE : 0)];
        for (let f = 0; f < NC; f++) c[f][n] = Math.round((Number.isFinite(v[f]) ? v[f] : 0) * COLS[f][1]);
      }
      at[n] = when; n++;
    },
  };
  return tape;
}

// Another player's car, drawn from what that player's game really reported instead of where this game drew it during
// the race. During the race a report arrives late, so the car is shown at a guess carried on from the last one and
// corrected when the next comes: with a slow connection the drawn path is jerky and off by metres. Once the race is
// over every report is known, so nothing has to be guessed. Each sample is put on a smooth curve through the two reports
// either side of its moment, using their speeds and turning (Hermite: it passes through both with the speed each
// reported). Where reports stopped for a while (a connection that stood still, lost messages: more than 0.3 s), fill()
// carries the car along the road from the report before the gap to the one after it; a gap fill() cannot explain (the
// car put back on the road, more than 10 s) keeps the samples as recorded, as do samples before the first report and
// after the last. hist: reports [x, y, z, heading, roll, pitch, forward speed, steering, lap distance, crossings, speed
// along x, speed along z, turning speed, clock time ms], oldest first. Returns the tape with that car's columns changed.
const H = new Float64Array(4), Q = {};
export function trueCar(tape, k, hist, fill) {
  const n = tape.n, at = tape.at, src = tape.cols[k], out = src.map(c => c.slice(0, n)), S = COLS.map(c => c[1]);
  let j = 0, done = 0;
  for (let i = 0; i < n && hist.length > 1; i++) {
    const t = at[i]; if (!t || (src[12][i] & FLAG_HIDDEN)) continue;
    while (j + 1 < hist.length && hist[j + 1][13] <= t) j++;
    const a = hist[j], b = hist[j + 1]; if (!b || a[13] > t) continue;
    const G = (b[13] - a[13]) / 1000, u = (t - a[13]) / (b[13] - a[13]); if (!(G > 0)) continue;
    if (G <= 0.3) {
      const u2 = u * u, u3 = u2 * u; H[0] = 2 * u3 - 3 * u2 + 1; H[1] = u3 - 2 * u2 + u; H[2] = -2 * u3 + 3 * u2; H[3] = u3 - u2;
      const hb = a[3] + Math.atan2(Math.sin(b[3] - a[3]), Math.cos(b[3] - a[3])), L = f => a[f] + (b[f] - a[f]) * u;
      Q.x = H[0] * a[0] + H[1] * G * a[10] + H[2] * b[0] + H[3] * G * b[10]; Q.z = H[0] * a[2] + H[1] * G * a[11] + H[2] * b[2] + H[3] * G * b[11];
      Q.h = H[0] * a[3] + H[1] * G * a[12] + H[2] * hb + H[3] * G * b[12]; Q.y = L(1); Q.roll = L(4); Q.pitch = L(5); Q.v = L(6); Q.delta = L(7);
    } else if (!(G <= 10 && fill(a, b, u, Q))) continue;
    const prev = (i ? out[3][i - 1] : src[3][i]) / S[3], h = prev + Math.atan2(Math.sin(Q.h - prev), Math.cos(Q.h - prev)); // one unbroken angle, as add() keeps it
    const v = [Q.x, Q.y, Q.z, h, Q.roll, Q.pitch, Q.delta, Q.v]; for (let f = 0; f < 8; f++) out[f][i] = Math.round(v[f] * S[f]);
    done++;
  }
  return { head: tape.head, n, rate: tape.rate, at, cols: tape.cols.map((c, q) => q === k ? out : c), done };
}

function putVar(out, v) { let z = v < 0 ? -2 * v - 1 : 2 * v; while (z >= 128) { out.push((z % 128) | 128); z = Math.floor(z / 128); } out.push(z); }
function getVar(b, at) { let z = 0, m = 1, x; do { x = b[at.i++]; z += (x & 127) * m; m *= 128; } while (x & 128); return z % 2 ? -(z + 1) / 2 : z / 2; }

async function gz(bytes, how) { const s = new Blob([bytes]).stream().pipeThrough(how === 'pack' ? new CompressionStream('gzip') : new DecompressionStream('gzip')); return new Uint8Array(await new Response(s).arrayBuffer()); }

// The tape as a file, every stride-th sample (stride 2 = 10 a second). Returns a Uint8Array (gzip).
export async function packTape(tape, stride = 1, extra = {}) {
  const head = { ...tape.head, ...extra, v: VERSION, hz: (tape.rate || HZ) / stride, n: Math.ceil(tape.n / stride), cols: COLS.map(c => c[0]) };
  const body = [];
  for (const car of tape.cols) for (let f = 0; f < NC; f++) {
    const src = car[f], order = COLS[f][2]; let a = 0, b = 0; // the last value and the last difference
    for (let i = 0; i < tape.n; i += stride) { const v = src[i], d = v - a; putVar(body, order === 2 ? d - b : d); b = d; a = v; }
  }
  const h = new TextEncoder().encode(JSON.stringify(head)), all = new Uint8Array(8 + h.length + body.length);
  all.set([66, 71, 80, 82, VERSION], 0); new DataView(all.buffer).setUint16(5, h.length); all[7] = 0; all.set(h, 8); all.set(body, 8 + h.length); // BGPR
  return gz(all, 'pack');
}

// The smallest sample rate (20, 10, 5 a second) that fits in MAX_BYTES; a race too long even then keeps its last part.
export async function packToFit(tape, extra) {
  for (const stride of [1, 2, 4]) { const b = await packTape(tape, stride, extra); if (b.length <= MAX_BYTES) return b; }
  const keep = Math.floor(tape.n * 0.6), rate = tape.rate || HZ, cut = { head: tape.head, n: keep, rate, cols: tape.cols.map(c => c.map(col => col.slice(tape.n - keep, tape.n))) };
  return packToFit(cut, { ...extra, cut: +(((extra && extra.cut) || 0) + (tape.n - keep) / rate).toFixed(2) });
}

// A file back into a tape for playing: { head, n, hz, data: [car][col] Float32Array }. Throws on anything that is not one.
export async function unpackTape(file) {
  const all = await gz(file, 'unpack');
  if (all[0] !== 66 || all[1] !== 71 || all[2] !== 80 || all[3] !== 82 || all[4] !== VERSION) throw new Error('not a replay');
  const hl = new DataView(all.buffer, all.byteOffset).getUint16(5), head = JSON.parse(new TextDecoder().decode(all.subarray(8, 8 + hl)));
  const n = head.n | 0, cars = Array.isArray(head.cars) ? head.cars.length : 0;
  if (!(n > 0 && n <= 20 * 60 * 120 && cars > 0 && cars <= 24)) throw new Error('not a replay');
  const at = { i: 8 + hl }, data = [];
  for (let k = 0; k < cars; k++) {
    const car = [];
    for (let f = 0; f < NC; f++) {
      const col = new Float32Array(n), order = COLS[f][2], s = COLS[f][1]; let a = 0, b = 0;
      for (let i = 0; i < n; i++) { if (at.i >= all.length) throw new Error('not a replay'); const r = getVar(all, at); const d = order === 2 ? b + r : r; a += d; b = d; col[i] = a / s; }
      car.push(col);
    }
    data.push(car);
  }
  return { head, n, hz: head.hz, data };
}

// Taken out of the samples before playing: the shake. Other players' cars are recorded where the game drew them, which
// is a guess from their last report corrected as reports arrive, so their path jumps by up to about 0.75 m between
// samples; the player's own car shakes a little too (a sample is moved back to its exact moment from one frame's
// speed). Each car's position, heading, lean and steering are averaged over the samples around each one (a bell
// curve 75 ms wide for the player's own car, 125 ms for the others), never across a jump of more than 15 m (a car put
// back on the road) or a stretch where the car is not shown. A car on a 100 m bend at 180 km/h is moved inwards by
// under 0.1 m by this.
export function smoothTape(tape) {
  const n = tape.n, hidden = FLAG_HIDDEN, F = IDX.flags;
  tape.data.forEach((d, k) => {
    const sd = tape.head.cars[k]?.me ? 1.5 : 2.5, R = Math.ceil(sd * 2.5), wts = []; for (let q = -R; q <= R; q++) wts.push(Math.exp(-q * q / (2 * sd * sd)));
    // where the car's path is broken: a jump, or shown/hidden changing
    const cut = new Uint8Array(n); for (let i = 1; i < n; i++) if (Math.hypot(d[0][i] - d[0][i - 1], d[2][i] - d[2][i - 1]) > 15 || ((d[F][i] ^ d[F][i - 1]) & hidden)) cut[i] = 1;
    for (const c of [0, 1, 2, 3, 4, 5, 6]) {
      const src = d[c].slice(), out = d[c];
      for (let i = 0; i < n; i++) {
        let s = src[i] * wts[R], w = wts[R];
        for (let q = 1; q <= R && i - q >= 0 && !cut[i - q + 1]; q++) { s += src[i - q] * wts[R - q]; w += wts[R - q]; }
        for (let q = 1; q <= R && i + q < n && !cut[i + q]; q++) { s += src[i + q] * wts[R + q]; w += wts[R + q]; }
        out[i] = s / w;
      }
    }
  });
  tape.smooth = true; return tape;
}

// Car k at time t (seconds from the tape's start), written into o. Position and heading follow a smooth curve through
// the samples (Catmull-Rom: it passes through each sample, and its speed does not jump at them as straight lines
// between samples did, 20 times a second); the rest is taken on a straight line between the two samples.
const IDX = Object.fromEntries(COLS.map((c, i) => [c[0], i]));
export function poseAt(tape, k, t, o) {
  const d = tape.data[k], x = Math.max(0, Math.min(tape.n - 1, t * tape.hz)), i = Math.min(tape.n - 2, Math.floor(x)), a = Math.max(0, x - Math.max(0, i));
  const j = Math.max(0, i), j2 = Math.min(tape.n - 1, j + 1), L = c => d[c][j] + (d[c][j2] - d[c][j]) * a;
  const j0 = Math.max(0, j - 1), j3 = Math.min(tape.n - 1, j2 + 1), a2 = a * a, a3 = a2 * a;
  const C = c => { const p0 = d[c][j0], p1 = d[c][j], p2 = d[c][j2], p3 = d[c][j3]; return 0.5 * (2 * p1 + (p2 - p0) * a + (2 * p0 - 5 * p1 + 4 * p2 - p3) * a2 + (3 * p1 - p0 - 3 * p2 + p3) * a3); };
  const far = Math.hypot(d[0][j2] - d[0][j], d[2][j2] - d[2][j]) > 15 || Math.hypot(d[0][j] - d[0][j0], d[2][j] - d[2][j0]) > 15 || Math.hypot(d[0][j3] - d[0][j2], d[2][j3] - d[2][j2]) > 15, P = far ? L : C;
  o.x = P(0); o.y = P(1); o.z = P(2); o.h = P(3); o.roll = L(4); o.pitch = L(5); o.delta = L(6); o.v = L(7); o.dist = L(8); o.rpm = L(9); o.thr = L(10);
  o.gear = d[IDX.gear][j]; const fl = d[IDX.flags][j]; o.hidden = !!(fl & FLAG_HIDDEN); o.brake = !!(fl & FLAG_BRAKE);
  return o;
}

// The circuit's shape as a short number, so a replay of a circuit that has since been changed is not played on the new road.
export function shapeOf(pts) { let h = 2166136261 >>> 0; for (const p of pts) for (const v of p) { h ^= Math.round(v * 10) & 0xffffffff; h = Math.imul(h, 16777619) >>> 0; } return h.toString(36) + '.' + pts.length; }

export function dailyTape(record, head) {
  const data = record.cols.map((col,i) => Float32Array.from(col, v => v / COLS[i][1]));
  return smoothTape({ head, hz:HZ, n:data[0].length, data:[data], dailyLap:true });
}
