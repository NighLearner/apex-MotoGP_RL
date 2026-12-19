// Sector times, the gap to the best lap, the optimal and the predicted lap (src/sectors.js), with no browser: a pretend
// car is moved round a pretend lap at speeds chosen so that every time is known beforehand. The car is stepped as the
// game steps its own (0.002 s; the place reported, then the line looked for, a lap counted only once the car has been
// through each quarter in turn), and what is kept goes through text, as it does in a browser.
//   node tools/checks/sectors-check.mjs
import { makeSectors, fmtSector, fmtGap } from '../../src/sectors.js';

const LEN = 3000, H = 0.002, KEY = 'apex.sectors.test';
let bad = 0; process.on('uncaughtException', e => { console.log('FAIL the check ran to its end -> ' + e.message); console.log(bad + 1 + ' FAILED'); process.exit(1); });
const check = (n, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' -> ' + JSON.stringify(got))); if (!ok) bad++; };
const is = (a, b, tol = 0.003) => typeof a === 'number' && Math.abs(a - b) <= tol, all = (a, b, tol) => Array.isArray(a) && a.length === b.length && a.every((x, i) => is(x, b[i], tol));
const shop = () => { const m = new Map(); return { m, get: k => m.has(k) ? JSON.parse(m.get(k)) : null, set: (k, v) => m.set(k, JSON.stringify(v)), text: () => m.get(KEY) }; };
const kept = (s = st) => { let o = null; try { o = JSON.parse(s.text()); } catch { /* nothing kept, or not JSON */ } return { d: [], b: [], ...o }; };
const states = v => v.sectors.map(x => x.state).join(), times = v => v.sectors.map(x => x.time);
// speeds for the three thirds of the lap
const thirds = (a, b, c) => s => s < LEN / 3 ? a : s < 2 * LEN / 3 ? b : c;

// The pretend car: 100 m before the line to begin with (and 5 cm, so that no step lands on the line itself and every lap
// begins the same 1 ms past it). every = the place is reported once in that many steps; wobble = the place reported steps
// back by that many metres every 2 m, as the game's does a little in a bend; late = the place is reported after the line
// is looked for, not before. c.valid is what each report says of the lap, c.atLine what is said at the line (left alone:
// the same).
const BACK = 100.05;
function car(sec, { length = LEN, every = 1, wobble = 0, late = false } = {}) {
  const L = length, c = { pos: L - BACK, now: 0, on: false, q: 0, valid: true, laps: [], n: 0 }, mod = x => ((x % L) + L) % L;
  c.s = () => mod(c.pos);
  c.step = v => {
    const prev = mod(c.pos); c.pos += v * H; c.now += H; const s = mod(c.pos);
    const tell = () => { if (++c.n % every === 0) sec.update(wobble ? mod(s + wobble * (s / 2 % 1)) : s, c.now, c.valid); };
    if (!late) tell();
    const q = Math.min(3, Math.floor(4 * s / L)); if (q === c.q + 1) c.q = q;
    if (prev > L * 0.75 && s < L * 0.25 && v > 0 && (!c.on || c.q === 3)) { if (c.on) c.laps.push(sec.finish(c.now, c.atLine ?? c.valid) || { none: true }); sec.start(c.now); c.on = true; c.valid = true; c.atLine = undefined; c.q = 0; }
    if (late) tell();
  };
  const speed = v => typeof v === 'function' ? v(mod(c.pos)) : v;
  // metres at a speed (backwards with a speed below zero); forwards to a place on this lap; to the end of the lap
  c.go = (v, m) => { const from = c.pos; while (Math.abs(c.pos - from) < m) c.step(speed(v)); return c; };
  c.to = (v, s) => { while (!c.on || mod(c.pos) < s) c.step(speed(v)); return c; };
  c.lap = v => { const k = c.laps.length; if (!c.on) c.to(v, 0); while (c.laps.length === k) c.step(speed(v)); return c.laps[k]; };
  c.jump = m => { c.pos += m; return c.go(50, 1); };
  c.again = () => { c.on = false; c.pos = L - BACK; sec.reset(); return c; };
  return c;
}

// ── nothing yet, then a first lap at 50 m/s: 20 s a sector, 60 s the lap ──
let st = shop(), sec = makeSectors({ length: LEN, circuit: 'test', store: st }), c = car(sec), v = sec.view();
check('before any lap: no times, no gap, no bests', !v.on && times(v).every(t => t === null) && states(v) === 'none,none,none' && v.gap === null && v.predicted === null && v.optimal === null && v.best === null && v.bestSectors === null, v);
check('finish with no lap started: nothing', sec.finish(5, true) === null && st.text() === undefined, st.text());
c.to(50, 1500); v = sec.view();
check('first lap, half way: sector one timed (20 s) and purple, sector two being driven', is(v.sectors[0].time, 20) && v.sectors[0].state === 'purple' && v.sectors[1].live && !v.sectors[0].live && v.sectors[1].time === null && is(v.running, 10) && is(v.time, 30), v);
check('first lap: no gap and no predicted lap, there is nothing to compare with', v.gap === null && v.predicted === null, [v.gap, v.predicted]);
let f = c.lap(50);
check('first lap: 60 s, three sectors of 20 s that add up to it', is(f.time, 60) && all(f.sectors, [20, 20, 20]) && Math.abs(f.sectors[0] + f.sectors[1] + f.sectors[2] - f.time) < 1e-9, f);
check('first lap: counted, a best, all three sectors purple', f.counted && f.pb && f.states.join() === 'purple,purple,purple' && f.gap === null, f);
v = sec.view();
check('bests after it: lap 60 s, optimal 60 s', is(v.best, 60) && is(v.optimal, 60) && all(v.bestSectors, [20, 20, 20]), v);
check('just over the line: the finished lap\'s sectors still show (old), sector one is live', v.on && v.sectors.every(x => x.old) && states(v) === 'purple,purple,purple' && v.sectors[0].live && is(v.sectors[2].time, 20), v);

// ── a slower lap: 49, 40, 52 m/s. Sectors 20.408 (yellow), 25 (yellow), 19.231 (the best third sector ever: purple) ──
const e2 = [1000 / 49, 25, 1000 / 52];
c.to(thirds(49, 40, 52), 1000.2); v = sec.view();
check('slower lap, after sector one: yellow, and the gap is +0.408', v.sectors[0].state === 'yellow' && !v.sectors[0].old && is(v.sectors[0].time, e2[0]) && is(v.gap, e2[0] - 20, 0.006), v);
check('the other two still show the lap before', v.sectors[1].old && v.sectors[2].old && v.sectors[1].live && states(v) === 'yellow,purple,purple', v);
c.to(thirds(49, 40, 52), 2000.2); v = sec.view();
check('after sector two: gap +5.408, predicted lap 65.408', is(v.gap, e2[0] - 15, 0.006) && is(v.predicted, 45 + e2[0], 0.006), [v.gap, v.predicted]);
f = c.lap(thirds(49, 40, 52));
check('slower lap: sectors and colours', all(f.sectors, e2) && f.states.join() === 'yellow,yellow,purple' && f.counted && !f.pb && is(f.gap, sum3(e2) - 60), f);
v = sec.view();
check('best lap unchanged, optimal now 59.231 (20 + 20 + 19.231)', is(v.best, 60) && is(v.optimal, 40 + e2[2]) && all(v.bestSectors, [20, 20, e2[2]]), v);

// ── a faster lap: 50.5, 49, 51 m/s. Sectors 19.802 (purple), 20.408 (yellow), 19.608 (not the best ever, better than the best lap's: green) ──
const e3 = [1000 / 50.5, 1000 / 49, 1000 / 51];
f = c.lap(thirds(50.5, 49, 51));
check('faster lap: purple, yellow, green; a best by 0.182', all(f.sectors, e3) && f.states.join() === 'purple,yellow,green' && f.pb && is(f.gap, sum3(e3) - 60), f);
v = sec.view();
check('best lap is now 59.818, optimal 59.033', is(v.best, sum3(e3)) && is(v.optimal, e3[0] + 20 + e2[2]), v);
c.to(50, 1000.2); let g1 = sec.view().gap; c.to(50, 2000.2); v = sec.view();
check('next lap at 50 m/s against the new best: +0.198 after sector one, -0.210 after two', is(g1, 20 - e3[0], 0.006) && is(v.gap, 40 - e3[0] - e3[1], 0.006) && v.gap < 0, [g1, v.gap]);
check('predicted lap = best lap + gap', is(v.predicted, v.best + v.gap, 1e-9), [v.predicted, v.best, v.gap]);
check('how they are written: sector, gap', fmtSector(19.802) === '19.802' && fmtSector(83.4561) === '1:23.456' && fmtSector(null) === '' && fmtGap(0.3124) === '+0.312' && fmtGap(-0.145) === '-0.145' && fmtGap(null) === '', [fmtSector(83.4561), fmtGap(-0.145)]);

// ── a lap exactly 1 s slower by half distance ──
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); c = car(sec); c.lap(50);
const slow = s => s < 1500 ? 1500 / 31 : 50, gaps = [];
for (const at of [750, 1500, 2250, 2990]) { c.to(slow, at); gaps.push(sec.view().gap); }
check('1 s lost by half distance: gap +0.5 a quarter round, +1.0 at half, three quarters and the end', all(gaps, [0.5, 1, 1, 1], 0.006), gaps);
check('and the predicted lap is 61 s', is(sec.view().predicted, 61, 0.006), sec.view().predicted);
f = c.lap(slow);
check('that lap: 61 s, +1.000 to the best', is(f.time, 61) && is(f.gap, 1) && !f.pb, f);

// ── laps that do not count change nothing ──
let before = st.text();
c.to(60, 1200); v = sec.view();
check('a quick lap, still counting: sector one purple', v.sectors[0].state === 'purple' && v.counts, v);
c.valid = false; c.to(60, 1300); v = sec.view();
check('all four wheels off: the colour goes, the time stays, the gap is still given', v.sectors[0].state === 'none' && is(v.sectors[0].time, 1000 / 60) && !v.counts && v.gap < 0, v);
f = c.lap(60);
check('the invalid lap: 50 s, not counted, no colours', is(f.time, 50) && !f.counted && !f.pb && f.states.join() === 'none,none,none', f);
v = sec.view();
check('no best changed by it, and what is kept is the same to the letter', st.text() === before && is(v.best, 60) && is(v.optimal, 60) && all(v.bestSectors, [20, 20, 20]), [v.best, v.optimal, v.bestSectors]);
// the game says so only at the line: every report called the lap good
c.again().to(60, 2900); c.atLine = false; f = c.lap(60);
check('told only at the line that the lap is off: nothing kept either', is(f.time, 50) && !f.counted && f.states.join() === 'none,none,none' && st.text() === before, f);
// one report says the lap is off, the line says it is good (the game's test hook sets its flag back)
c.again().to(60, 1500); c.valid = false; c.go(60, 1); c.valid = true; c.atLine = true; f = c.lap(60);
check('told once in mid-lap that the lap is off, and "good" at the line: it stays off', is(f.time, 50) && !f.counted && st.text() === before && is(sec.view().best, 60), f);
// a lap of 20 s or less is no lap of any circuit
f = c.again().lap(200);
check('a clean lap of 15 s is never a best', is(f.time, 15) && !f.counted && st.text() === before && is(sec.view().best, 60), f);
// the game's test hook ends a "lap" in the middle of one
c.again().to(50, 1500); const mid = sec.finish(c.now, true); v = sec.view();
check('a finish half way round is no lap: nothing returned, nothing kept, the lap carries on', mid === null && st.text() === before && v.on && is(v.time, 30) && is(v.sectors[0].time, 20) && !v.sectors[0].old, [mid, v]);
f = c.lap(50);
check('and it ends as the 60 s lap it is', is(f.time, 60) && f.counted, f);
sec.reset(); v = sec.view();
check('reset: no lap being timed, nothing on show, the bests stay', !v.on && times(v).every(t => t === null) && v.gap === null && v.last === null && is(v.best, 60), v);

// ── backwards 50 m in the middle of sector two (5 s back, 1 s to come forward again) ──
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); c = car(sec); c.lap(50);
c.to(50, 1500); const gHalf = sec.view().gap; c.go(-10, 50); v = sec.view();
check('backing up: no sector ended twice, the gap grows by the 5 s spent', is(v.sectors[0].time, 20) && v.sectors[1].old && v.sectors[1].live && is(v.gap - gHalf, 5, 0.01), [gHalf, v]);
c.go(50, 20); v = sec.view();
check('coming forward again over ground already covered: the gap goes on by the time that takes (5.4 s by now)', is(v.gap - gHalf, 5.4, 0.01) && v.sectors[1].old, [gHalf, v.gap]);
f = c.lap(50);
check('the lap: 66 s, sector two 26 s, the others 20 s', is(f.time, 66) && all(f.sectors, [20, 26, 20]) && f.counted && !f.pb, f);
// the same as the only lap kept: its trace must still run forwards
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); c = car(sec);
c.to(50, 1500).go(-10, 50); f = c.lap(50); let r = kept();
check('kept as a best lap, its times every 10 m never run backwards and end inside the lap', f.pb && is(r.t / 1000, 66) && r.d.length === 300 && r.d.every(x => Number.isInteger(x) && x >= 0) && sum3(r.d) <= r.t && sum3(r.d) > r.t - 300, [r.t, sum3(r.d)]);
check('the 6 s lost sit where they were lost (between 1500 and 1510 m)', r.d[150] > 6000 && r.d[150] < 6400 && r.d.filter(x => x > 250).length === 1, r.d.slice(146, 154));
c.to(50, 1400); g1 = sec.view().gap; c.to(50, 2000); v = sec.view();
check('a clean lap against it: level before the place, 6 s up after it', is(g1, 0, 0.006) && is(v.gap, -6, 0.006), [g1, v.gap]);

// ── backwards over the line just after the lap began (the game does not count the second crossing) ──
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); c = car(sec); c.lap(50); before = st.text();
c.to(50, 5).go(-10, 30); v = sec.view();
check('backed over the line: no sector ended, no best changed', c.s() > LEN - 30 && v.on && v.sectors.every(x => x.old) && st.text() === before && c.laps.length === 1, [c.s(), v]);
check('the gap is the time spent, not a lap\'s worth', v.gap > 2.9 && v.gap < 3.3, v.gap);
f = c.lap(50);
check('forward again and round: one lap, 3.6 s longer (3 s back, 0.6 s forward), all of it in sector one', c.laps.length === 2 && is(f.time, 63.6) && all(f.sectors, [23.6, 20, 20]) && f.counted, f);

// ── jumps ──
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); c = car(sec); c.lap(50); before = st.text();
c.to(50, 900).jump(40); f = c.lap(50);
check('a 40 m skip (a hairpin cut short): still a lap, 0.8 s quicker, kept with a trace that runs forwards', f.counted && f.pb && is(f.time, 59.2) && all(f.sectors, [19.2, 20, 20]) && kept().d.length === 300 && kept().d.every(x => x >= 0) && sum3(kept().d) <= 59200, f);
before = st.text();
c.to(50, 900).jump(300); v = sec.view();
check('put 300 m further on, over a sector line: that sector ends once, without a colour', !v.sectors[0].old && Number.isFinite(v.sectors[0].time) && v.sectors[0].state === 'none' && !v.counts && v.sectors[1].live, v);
f = c.lap(50);
check('and the lap sets no best though the game calls it clean', is(f.time, 54) && !f.counted && st.text() === before && Number.isFinite(sum3(f.sectors)), f);
c.to(50, 900).jump(-300).to(50, 2990); v = sec.view();
f = c.lap(50);
check('put 300 m back: no best either, every number still a number', !f.counted && st.text() === before && is(f.time, 66) && [v.gap, v.predicted, ...times(v)].every(Number.isFinite), [f, v.gap]);
f = c.lap(50);
check('the lap after a jump counts again', f.counted && is(f.time, 60), f);

// ── a reload ──
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); c = car(sec); c.lap(thirds(50, 40, 50)); c.lap(thirds(48, 50, 52)); c.to(49, 1500);
const live = sec.view(), again = makeSectors({ length: LEN, circuit: 'test', store: st }), c2 = car(again); v = again.view();
check('after a reload: the same best lap, best sectors and optimal', v.best === live.best && v.optimal === live.optimal && v.bestSectors.join() === live.bestSectors.join() && is(v.best, 1000 / 48 + 20 + 1000 / 52) && is(v.optimal, 20 + 20 + 1000 / 52), [v, live.best, live.optimal]);
c2.to(49, 1500); v = again.view();
check('and the same gap at the same place (-0.221 at half distance)', is(v.gap, live.gap, 0.002) && is(v.gap, 1500 / 49 - 1000 / 48 - 10, 0.006), [v.gap, live.gap]);
check('the colours go by what was kept: 20.408 is no best sector, but beats the best lap\'s 20.833: green', v.sectors[0].state === 'green' && live.sectors[0].state === 'green' && is(v.sectors[0].time, 1000 / 49), v.sectors[0]);
const other = makeSectors({ length: LEN, circuit: 'elsewhere', store: st });
check('another circuit has its own bests', other.view().best === null && st.m.size === 1, [...st.m.keys()]);
// kept as the object itself (a plain Map), not as text
const plain = new Map(), sp = makeSectors({ length: LEN, circuit: 'test', store: plain }), cp = car(sp); cp.lap(50); cp.lap(thirds(50, 40, 55));
const sp2 = makeSectors({ length: LEN, circuit: 'test', store: plain });
check('a store that keeps the object itself works too', is(sp2.view().best, 60) && is(sp2.view().optimal, 40 + 1000 / 55) && all(((plain.get(KEY) || {}).b || []).map(x => x / 1000), [20, 20, 1000 / 55]) && plain.get(KEY).b.every(Number.isInteger), plain.get(KEY) && plain.get(KEY).b);

// ── rubbish in the store ──
const good = kept(), spoil = fn => { const o = kept(); fn(o); return JSON.stringify(o); };
const rubbish = {
  'text that is not JSON': '{"v":1,"len":30', 'a number': '42', 'null': 'null', 'a list': '[1,2,3]', 'an empty object': '{}',
  'a lap of 20 s': spoil(o => { o.t = 20000; o.s = [7000, 7000, 6000]; o.b = [7000, 7000, 6000]; }),
  'a lap below zero': spoil(o => { o.t = -474000; }),
  'another lap length': spoil(o => { o.len = 3100; }),
  'other sector lines': spoil(o => { o.lines = [500, 2500]; }),
  'sectors that are not the lap': spoil(o => { o.s[1] += 500; }),
  'a best sector slower than the best lap\'s': spoil(o => { o.b[0] = o.s[0] + 1; }),
  'a best sector of nothing': spoil(o => { o.b[2] = 0; }),
  'a trace with a hole': spoil(o => { o.d[40] = null; }),
  'a trace running backwards': spoil(o => { o.d[40] = -200; }),
  'a trace too short': spoil(o => { o.d.length = 120; }),
  'a trace longer than the lap': spoil(o => { o.d[10] += 90000; }),
  'times that are not whole': spoil(o => { o.t += 0.5; }),
  'an older version': spoil(o => { o.v = 0; })
};
const failed = [];
for (const [name, text] of Object.entries(rubbish)) {
  const s2 = shop(); s2.m.set(KEY, text); let m, w;
  try { m = makeSectors({ length: LEN, circuit: 'test', store: s2 }); w = m.view(); const k = car(m); const l = k.lap(50); if (w.best !== null || w.optimal !== null || !l.pb || !is(m.view().best, 60) || !is(JSON.parse(s2.text()).t / 1000, 60)) failed.push(name); } catch (e) { failed.push(name + ': ' + e.message); }
}
check(`rubbish in the store (${Object.keys(rubbish).length} kinds): ignored, a clean start, and the next lap is kept`, !failed.length, failed);
check('while what was good is read', makeSectors({ length: LEN, circuit: 'test', store: { get: () => JSON.stringify(good), set() {} } }).view().best === good.t / 1000, good.t);
const broken = { get() { throw new Error('blocked'); }, set() { throw new Error('full'); } }, sb = makeSectors({ length: LEN, circuit: 'test', store: broken }); f = car(sb).lap(50);
check('a store that throws: the lap is timed all the same and the best lasts the visit', f.pb && is(sb.view().best, 60), f);

// ── the place reported once a frame, not every step; a lap whose length is no round number; lines given by hand ──
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); c = car(sec, { every: 8 });
f = c.lap(50); const f2 = c.lap(thirds(49, 40, 52)); c.to(50, 1500);
r = kept();
check('reported every 8th step: the same times to 3 ms, the best lap\'s trace whole to its last mark', r.d.length === 300 && r.d.every(x => x >= 198 && x <= 202) && is(f.time, 60) && all(f.sectors, [20, 20, 20]) && all(f2.sectors, e2) && f2.states.join() === 'yellow,yellow,purple' && is(sec.view().gap, 0, 0.006), [f, f2, sec.view().gap]);
st = shop(); sec = makeSectors({ length: 3057.3, circuit: 'test', store: st }); c = car(sec, { length: 3057.3 });
f = c.lap(50); c.to(50, 3055); v = sec.view();
check('a lap of 3057.3 m: sectors of a third each, gap level right to the line', is(f.time, 61.146) && all(f.sectors, [20.382, 20.382, 20.382]) && kept().d.length === 305 && is(v.gap, 0, 0.006), [f, v.gap]);
f = c.lap(50);
check('and the same lap again is no new best', f.counted && !f.pb && Math.abs(f.gap) <= 0.004, f);
sec = makeSectors({ length: LEN, circuit: 'test', store: shop(), lines: [500, 2500] }); f = car(sec).lap(50);
check('sector lines given by hand (500 m and 2500 m)', all(f.sectors, [10, 40, 10]) && sec.lines.join() === '500,2500', f);
sec = makeSectors({ length: LEN, circuit: 'test', store: shop(), lines: [2500, 500] });
check('lines that make no sense: thirds', sec.lines.join() === '1000,2000', sec.lines);

// ── the place reported steps back 0.4 m every 2 m ──
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); c = car(sec, { wobble: 0.5 }); f = c.lap(50); r = kept();
check('a place that steps back every 2 m: times within 10 ms, the trace still runs forwards', is(f.time, 60) && all(f.sectors, [20, 20, 20], 0.01) && r.d.every(x => x >= 190 && x <= 210), [f, Math.min(...r.d), Math.max(...r.d)]);
c.to(50, 1500); v = sec.view();
check('and the gap of the same lap driven again stays within 10 ms of nothing', Math.abs(v.gap) <= 0.01, v.gap);

// ── the lap begun before the place is reported in that step; and after a long silence ──
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); c = car(sec, { late: true }); f = c.lap(50); const fl = c.lap(thirds(49, 40, 52));
check('the place reported after the line is looked for: the same laps', f.counted && is(f.time, 60) && all(f.sectors, [20, 20, 20]) && fl.counted && all(fl.sectors, e2) && fl.states.join() === 'yellow,yellow,purple', [f, fl]);
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); sec.update(1500, 0); sec.start(100);
for (let k = 0; k < 30000; k++) sec.update((0.05 + k * 0.1) % LEN, 100 + k * H);
f = sec.finish(160, true);
check('a place last reported long ago (half a lap away) is not taken for where the lap begins', !!f && f.counted && is(f.time, 60) && all(f.sectors, [20, 20, 20]), f);

// ── a lap that does not begin at the line ──
st = shop(); sec = makeSectors({ length: LEN, circuit: 'test', store: st }); sec.update(1400, 10); sec.start(10); sec.update(1400.1, 10.002);
for (let k = 1; k <= 16500; k++) sec.update((1400.1 + k * 0.1) % LEN, 10.002 + k * H);
f = sec.finish(43.002, true);
check('begun 1400 m round: whatever is driven after, it is no best, and no time is below zero', (f === null || (!f.counted && f.sectors.every(x => x >= 0))) && sec.view().best === null && st.text() === undefined, f);

console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
function sum3(a) { return a.reduce((x, y) => x + y, 0); }
