// The other cars in a race. Each one runs on the same physics as the player's car and is driven by the same driver
// that Auto drive uses (torcsCar.js), with two things added here: a pace of its own, and manners in traffic. A car
// that catches another moves to one side to go past if the road has room, and follows it if not; a car with another
// alongside holds its side. Cars do not touch: for now they pass through each other and through the player.
//
// With api.human on (including Quick Match) they also drive like people:
// each has its own level, drawn at random rather than by grid place; a reaction time at the lights; a pace that drifts
// a little from one stretch to the next; a line that wanders off the ideal one; and now and then a mistake: braking too
// late for a corner, lifting off for a moment, or running wide. The better the driver, the fewer and smaller.
//
// The top level ("Pro", api.setPro): the rivals drive a line and speeds they have practised on this circuit (pro.js), with
// hands that follow such a plan closely (torcsCar.js), and the whole field is quick: the slowest car is 5% off the quickest,
// where at the other levels it is a tenth off. Same physics as everyone; the car is the player's car, except where the
// circuit's plan carries help for it (pro.js: lighter, more grip, less drag). Not for drivers who drive like people.
import { loadTorcs } from './torcsCar.js';
import { gridSlot, locate } from './track.js';
export { gridSlot };

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const LEFT = 1, WIDE = 2.7, THINK = 25, PRO_SPREAD = 0.05, FORM = 0.025, PASS_ROOM = 280; // the slowest Pro car, as a share under the quickest; how far a car's pace drifts under its best; the most straight road (m) a pass is made to wait for // metres between the middles of two cars side by side; traffic is looked at every 25 steps (0.05 s)

// Quick Match draws drivers independently of their starting positions. At nine seats the
// split is 2 hard, 4 medium and 3 easy. Keep all three groups until only two seats remain.
export function matchDriver(rank, count) {
  const hard = count === 1 ? 0 : Math.max(1, Math.round(count * 2 / 9));
  const easy = count < 3 ? 0 : Math.round(count / 3);
  const tier = rank < hard ? 'hard' : rank >= count - easy ? 'easy' : 'medium';
  const skill = (tier === 'hard' ? 0.82 : tier === 'medium' ? 0.41 : 0) + Math.random() * 0.18;
  return { tier, skill, pace: 0.79 + skill * 0.195 };
}

// ids = one entry per rival (a team id, kept on the rival as .id); line = the racing line (raceline.js); xml = the car file, in tests
export async function makeRivals(T, runoff, line, ids, xml, load) { // load: another physics for the cars (the ?phys=libre trial)
  const L = T.len, lim = T.halfW - 1.15, n = ids.length, N = T.N;
  // How far ahead of each point of the lap the road stays straight enough to drive two abreast, in metres (0 in a corner).
  // A car only pulls out to pass where this covers the pass; in and into corners it follows.
  const room = new Float32Array(N); { let run = 0; for (let p = 2 * N; p >= 0; p--) { const i = p % N; run = line.kap[i] > 0.0045 ? 0 : Math.min(600, run + T.ds); room[i] = run; } }
  const list = await Promise.all(ids.map(async (id, k) => {
    const tc = load ? await load() : await loadTorcs(T, runoff, xml);
    // the quickest is a little under the pace Auto drive laps at, the slowest about a tenth slower
    return { id, tc, car: tc.car, inp: {}, pace: 0.985 - 0.095 * (n > 1 ? k / (n - 1) : 0), /* one opponent alone (a duel) is the quickest there is, and its pace does not drift */ off: 0, want: 0, cap: Infinity, crossings: 0, finish: 0, slot: 0, r: null };
  }));
  // each rival's pace and what it drives by, for the level in use: its place in the list sets its pace
  let pro = null;
  const dress = () => list.forEach((r, k) => { const share = n > 1 ? (r.rank === undefined ? k : r.rank) / (n - 1) : 0; r.pro = !!pro && !r.h; r.pace = r.h ? r.h.pace : r.pro ? 1 - PRO_SPREAD * share : 0.985 - 0.095 * share; r.tc.works(r.pro ? pro.help : null); }); // works: the help a circuit's Pro cars are given over the plain car (pro.js), and taken away again at any other level
  const pathOf = r => r.pro ? pro.line : line;
  // does the top level's plan have to slow within the next second and a half of road? (its corners: see think)
  const slows = (r, i, v) => { const k = r.pace * api.level, far = Math.max(40, v * 1.5); for (let q = 0; q * T.ds <= far; q += 4) if (pro.v[(i + q) % N] * k < v - 2) return true; return false; };
  let tick = 0;
  // The speed that keeps a sensible space behind a car: its own speed, a little more while the space is bigger than wanted
  // (so a whole grid pulls away together at the start) and less once it is smaller. Space wanted: 7.5 m plus 0.26 s of travel.
  const follow = (theirV, gap, v, close) => Math.max(3, theirV + (gap - (close === 2 ? 6.2 + 0.07 * v : close ? 6 + 0.16 * v : 7.5 + 0.26 * v)) * 1.1); // close (the top level, on a straight with 200 m of it left): it sits nearer, in the tow, ready to pass. close = 2 (the top level behind the player's car): right behind, a car's length and a half off at speed

  // put every rival on its grid slot. slots = the slot number of each rival, in the order of ids
  function grid(slots) {
    list.forEach((r, k) => { const g = gridSlot(T, slots[k]); r.slot = slots[k]; r.tc.place(g.s, g.d); r.off = r.want = r.car.d - pathOf(r).d[r.car.idx]; r.cap = Infinity; r.crossings = 0; r.finish = 0; r.r = null; r.h = null; r.form = 0; r.formTo = 0; r.formT = 0; });
    // Who is quick is drawn afresh for every race, so the quick cars are spread through the grid and have cars to get past
    // (with the quickest on pole and the slowest last, as it was, nobody ever caught anybody). api.order = 'grid' keeps the old way, for tests.
    const rank = list.map((_, k) => k); if (api.order !== 'grid') for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rank[i], rank[j]] = [rank[j], rank[i]]; }
    list.forEach((r, k) => {
      r.rank = rank[k];
      if (api.mixed) {
        // Keep the same drivers through warm-up, the grid and lights out.
        r.profile ??= matchDriver(r.rank, n);
        r.h = person(r.profile);
      } else if (api.human) r.h = person();
    });
    dress(); tick = 0; for (const r of list) r.farT = undefined;
  }
  // One driver's habits. sk = how good, 0..1. slip = how untidy (0.6 the tidiest, 1.6 the least).
  function person(profile) {
    const sk = profile?.skill ?? Math.random(), slip = 1.6 - sk;
    const react = profile ? 0.16 + 0.22 * (1 - sk) + Math.random() * 0.14
      : 0.17 + 0.3 * Math.random() + (Math.random() < 0.12 ? 0.45 : 0);
    return { pace: profile?.pace ?? 0.9 + 0.085 * sk, slip, react, form: 0, formTo: 0, formT: 0, wander: 0, wanderTo: 0, wanderT: 0, next: (25 + 50 * Math.random()) / slip, kind: '', left: 0 };
  }
  // called for each such driver every 0.05 s of the race
  function live(r, raceT) {
    const h = r.h, dt = THINK * 0.002, me = r.car, v = Math.max(me.vx, 0);
    if ((h.formT -= dt) <= 0) { h.formT = 6 + 10 * Math.random(); h.formTo = 0.008 * Math.random() - 0.028 * h.slip * Math.random(); } // a stretch driven a touch better or worse than the last
    h.form += clamp(h.formTo - h.form, -0.004, 0.004);
    if (h.left > 0) { if ((h.left -= dt) <= 0) { h.kind = ''; h.wanderT = 0; } }
    else if ((h.wanderT -= dt) <= 0) { h.wanderT = 2.5 + 4 * Math.random(); h.wanderTo = (Math.random() * 2 - 1) * 0.55 * h.slip; } // never quite on the ideal line
    h.wander += clamp(h.wanderTo - h.wander, -0.07, 0.07);
    if (h.left > 0 || raceT < 8 || (h.next -= dt) > 0) return;
    // a mistake is due. Braking too late only means something where the road ahead asks for braking: it waits for that.
    const braking = line.v[(me.idx + Math.round((15 + v * 1.1) / T.ds)) % N] < v * 0.82, k = Math.random();
    if (k < 0.45) { if (!braking) return; h.kind = 'late'; h.left = 0.8 + 0.5 * Math.random(); }
    else if (k < 0.72) { h.kind = 'lift'; h.left = 0.6 + 0.8 * Math.random(); }
    else { h.kind = 'wide'; h.left = 1.4 + Math.random(); h.wanderTo = (Math.random() < 0.5 ? -1 : 1) * (1.4 + Math.random()); }
    h.next = (32 + 55 * Math.random()) / h.slip;
  }

  // other = every car on the track that is not this rival: { s, d, vx }
  // player = the one among them that a person is driving: the top level races that car hard (below); among themselves the
  // AI cars keep the calmer manners, which keep a whole field on the road
  function think(r, others, player) {
    const me = r.car, v = Math.max(me.vx, 0), home = pathOf(r).d[me.idx]; let want = home; r.cap = Infinity; r.why = ''; r.slow = 0;
    const hard = o => r.pro && o === player;
    const hold = (speed, why) => { if (speed < r.cap) { r.cap = speed; r.why = why; } }; // why: which rule is holding the car back, for tools to read
    // The top level also reads where each car is heading across the road (from where it was a moment ago): a car ahead that is
    // moving over onto this one's line will be in its way, and is treated as if it already were. to(o) = where it will be in 0.6 s.
    const seen = r.pro && player ? r.seen || (r.seen = new WeakMap()) : null, where = new Map();
    if (seen) for (const o of [player]) { const last = seen.get(o); where.set(o, o.d + (last === undefined ? 0 : clamp((o.d - last) / (THINK * 0.002), -8, 8)) * 0.6); seen.set(o, o.d); }
    const to = o => seen && o === player ? where.get(o) : o.d, apart = (o, d) => Math.min(Math.abs(o.d - d), Math.abs(to(o) - d));
    let ahead = null, gap = 1e9;
    for (const o of others) {
      let g = (o.s - me.s) % L; if (g > L / 2) g -= L; else if (g < -L / 2) g += L;
      if (hard(o) && Math.abs(g) < 15) r.slow = 0.04; // with the player's car this near, it gives up less speed for being off its line (torcsCar.js)
      if (hard(o) && Math.abs(g) < 6.2 && Math.min(Math.abs(o.d - want), Math.abs(o.d - me.d)) < WIDE - 0.3) {
        // The player's car beside a top-level car. It has a claim to road only with its middle within 3.2 m of this car's
        // (its nose up to this car's cockpit): from further back it is left nothing, on a straight or in a corner, and this
        // car keeps its line. With a claim it is left one car's width at its own edge of the road and no more: this car
        // comes as near as beside it, and cannot be pushed further off its line than that lane takes. Only a car that is
        // further ahead than that, with this car's plan about to slow, is given way to.
        if (g < -3.2) continue;
        const lane = T.halfW - 3.7, near = 2.35;
        want = o.d < me.d ? Math.max(want, Math.min(o.d + near, Math.max(home, -lane))) : Math.min(want, Math.max(o.d - near, Math.min(home, lane)));
        if (g > 3.2 && slows(r, me.idx, v)) hold(Math.max(3, o.vx - 2), 'gives way');
      }
      else if (!hard(o) && Math.abs(g) < 6.2 && Math.abs(o.d - want) < WIDE - 0.3) {
        // Alongside: hold my side of it. With a corner coming (no room for two abreast within about a second and a half),
        // the one behind gives way, and the one that is a clear car's length ahead takes its line back: a pass made on the
        // straight is then kept through the corner.
        const corner = room[me.idx] < Math.max(60, v * 1.6);
        if (corner && g < -5.4) continue;
        want = clamp(o.d + (me.d >= o.d ? WIDE : -WIDE), -lim, lim); if (g > 0 && corner) hold(Math.max(3, o.vx - 2), 'gives way'); }
      else if (g > 0 && g < gap) { gap = g; ahead = o; }
    }
    let tow = null; // the car whose slipstream this one is sitting in, waiting to go round it
    if (ahead && gap < 7 + 0.4 * v && (apart(ahead, want) < WIDE - 0.4 || (hard(ahead) && apart(ahead, me.d) < WIDE - 0.4)) && v - ahead.vx > -1.5) { // the player's car counts as in the way where this car is now, too, not only where its line is going // (a car held behind another is doing that car's speed, so the top level's wish to pass does not fade)
      // The car ahead is where I want to be and I am not being left behind. If the road is straight for long enough to get
      // by: sit in its slipstream and close up, and go round it, on the nearer side that has room, only once it is near
      // (the faster the closing, the sooner). Pulling out at once, as it used to, threw the slipstream away and with equal
      // cars the pass never came. If the road is not straight for long enough, follow it.
      const closing = Math.max(1.5, v - ahead.vx), need = (gap + 12) / closing * v, straight = room[me.idx] > Math.min(need, PASS_ROOM) + 30;
      const left = Math.max(ahead.d, to(ahead)) + WIDE, right = Math.min(ahead.d, to(ahead)) - WIDE; let canL = straight && left <= lim, canR = straight && right >= -lim, quick = false;
      if (hard(ahead) && !canL && !canR) {
        // The top level does not wait for a long straight. If, over the stretch a pass takes, its own plan (a little under it,
        // for being off its line) is clearly quicker than the car ahead is going, it goes round wherever there is road beside it.
        const far = Math.min(260, 40 + gap * 4 + v * 1.2), k = r.pace * api.level * 0.93, closing = v - ahead.vx; let spare = 1e9;
        for (let q = 0; q * T.ds <= far; q += 6) spare = Math.min(spare, pro.v[(me.idx + q) % N] * k - ahead.vx);
        // With speed in hand it moves out early enough to be clear of the car by the time it reaches it; with none yet (both
        // flat out) it sits right behind, in the slipstream, until the tow gives it some.
        if (spare > 2.5) { quick = closing > 1.5 && gap < 10 + 1.3 * closing; canL = left <= lim; canR = right >= -lim; }
      }
      if (canL || canR) {
        // which side: the nearer one; with speed to spare in a bend, the side its own line is about to be on
        const aim = quick ? pathOf(r).d[(me.idx + 30) % N] : me.d;
        if (quick || gap < 6.5 + Math.max(0, v - ahead.vx) * 1.4) {
          let goL = canL && canR ? Math.abs(left - aim) <= Math.abs(right - aim) : canL;
          if (hard(ahead) && canL && canR) {
            // Round the player's car: on the side it is moving away from; if it is holding its place across the road, round the
            // outside of the bend that is coming, because a car turning in moves to the inside and would cut across this one.
            const drift = to(ahead) - ahead.d, bend = Math.atan2(Math.sin(T.th[(me.idx + 45) % N] - T.th[me.idx]), Math.cos(T.th[(me.idx + 45) % N] - T.th[me.idx]));
            if (Math.abs(drift) > 0.5) goL = drift < 0; else if (Math.abs(bend) > 0.06) goL = bend * LEFT < 0;
          }
          if (hard(ahead)) { if (r.side && tick < r.sideTill && (r.side > 0 ? canL : canR)) goL = r.side > 0; r.side = goL ? 1 : -1; r.sideTill = tick + 750; } // once it has picked a side to go round the player's car it keeps to it for a second and a half: a car that weaves does not make it dither
          want = goL ? left : right;
        } else if (straight) tow = ahead; else hold(follow(ahead.vx, gap, v, 2), 'closes up to pass');
      }
      else hold(follow(ahead.vx, gap, v, hard(ahead) ? 2 : r.pro && room[me.idx] > 200), 'follows');
    }
    // Whatever the plan, never run into the back of a car that is in front of where this one is right now. Behind the car it
    // is about to go round it may close up, but never faster than leaves time to move clear of it sideways (2.5 m/s).
    let block = null, bg = 1e9;
    for (const o of others) { let g = (o.s - me.s) % L; if (g > L / 2) g -= L; else if (g < -L / 2) g += L; if (g > 4.5 && g < bg && (Math.abs(o.d - me.d) < 2.15 || (g < 8 + 0.5 * v && apart(o, me.d) < 2.15))) { bg = g; block = o; } }
    if (block) { const round = block === tow || (block === ahead && want !== home); hold(round ? block.vx + Math.max(0, bg - 5.6) / Math.max(0.15, (2.15 - apart(block, me.d)) / 2.5) : follow(block.vx, bg, v, hard(block) ? 2 : r.pro && room[me.idx] > 200), round ? 'closing to go round' : 'behind a car in its way'); }
    r.want = want - home;
  }

  // Near and far (api.farMax, set by the game for the 2026 car; off in the tools): only the AI cars nearest a person get the
  // full physics, at most farMax of them and only within NEAR_IN m along the road (let go past NEAR_OUT); the rest drive the
  // simple model (libreCar.js). A person = this player's car, the other players' cars in a room (api.extra) and wherever
  // the camera is (api.eye, { x, z }: watching another car, the finish). A car changes over at most every 1.5 s, and only
  // one comes back to the physics in a tick (each costs a moment of settling).
  const NEAR_IN = 150, NEAR_OUT = 230, eyeAt = { s: 0, d: 0, idx: -1 };
  function sortNear(player) {
    const at = []; if (player) at.push(player.s); for (const x of api.extra) at.push(x.s);
    if (api.eye) { locate(T, api.eye.x, api.eye.z, eyeAt.idx, eyeAt); at.push(eyeAt.s); }
    for (const r of list) { let best = Infinity; for (const s of at) { let g = Math.abs(r.car.s - s) % L; if (g > L / 2) g = L - g; best = Math.min(best, g); } r.gapNear = best; }
    let back = false, q = 0;
    for (const r of [...list].sort((a, b) => a.gapNear - b.gapNear)) {
      const near = q++ < api.farMax && r.gapNear < (r.tc.isFar ? NEAR_IN : NEAR_OUT);
      if (near !== r.tc.isFar || tick - (r.farT || -1e9) < 750) continue;
      if (near) { if (back) continue; back = true; }
      r.tc.setFar(!near); r.farT = tick;
    }
  }

  // One physics step for every rival. player = the player's car state. hold = waiting on the grid. raceT = time since the lights went out.
  function step(player, hold, raceT) {
    const g = api.guest;
    if (api.farMax !== null && tick % THINK === 0 && list[0] && list[0].tc.setFar) sortNear(player);
    if (tick++ % THINK === 0 && !hold) {
      for (const r of list) {
        const others = list.filter(o => o !== r).map(o => o.car); if (player) others.push(player); for (const x of api.extra) others.push(x); think(r, others, player);
        if (!r.h && n > 1 && (r.formT -= THINK * 0.002) <= 0) { r.formT = 8 + 14 * Math.random(); r.formTo = -FORM * Math.random(); } // no driver is at his best all race: each one's pace drifts a little under its best, a stretch at a time, so cars catch and lose each other
        if (!r.h) r.form += clamp(r.formTo - r.form, -0.0004, 0.0004);
        if (r.h) { live(r, raceT); if (Math.abs(r.want) < 0.01) r.want = r.h.wander; if (r.h.kind === 'lift') r.cap = Math.min(r.cap, Math.max(8, r.car.vx * 0.9)); } // off the ideal line only when not going round another car
      }
      if (g) think(g, [...list.map(o => o.car), ...api.extra]);
    }
    if (g) { g.off += clamp(g.want - g.off, -0.005, 0.005); const home = line.d[g.car.idx], edge = room[g.car.idx] > 40 ? lim : Math.max(Math.abs(home), T.halfW - 1.9); g.off = clamp(g.off, -edge - home, edge - home); }
    for (const r of list) {
      r.off += clamp(r.want - r.off, -0.005, 0.005); // 2.5 m/s sideways at most
      // never aimed off the road; in a corner no further out than the racing line itself goes, which already uses the road it can
      const P = pathOf(r), home = P.d[r.car.idx], edge = Math.max(Math.abs(home), room[r.car.idx] > 40 ? lim : T.halfW - 1.9); r.off = clamp(r.off, -edge - home, edge - home); // its own path is always allowed, also where a searched lap's path is past the edge
      const h = r.h; // a person: slow to react at the lights, a pace that drifts, and a corner arrived at too fast now and then
      r.tc.step(r.tc.autoInput(r.pro ? pro.v : line.v, r.inp, r.pace * api.level * (h ? 1 + h.form + (h.kind === 'late' ? 0.11 : 0) : 1 + r.form), P, r), hold || (!!h && raceT < h.react));
      const c = r.car; if (c.prevS > L * 0.75 && c.s < L * 0.25 && c.vx > 0) { r.crossings++; r.lastCross = raceT; if (r.crossings === api.laps + 1 && !r.finish) r.finish = raceT; }
    }
  }
  // laps = the race's length; a rival's .finish is the time it completed it.
  // guest = { car, off: 0, want: 0, cap: Infinity } for one more car to be given the same manners in traffic (the player's
  // car while Auto drive is on): pass it to that car's autoInput as its lane.
  // extra = more cars on the track for the rivals to mind, each { s, d, vx } (the other players' cars in a multiplayer room)
  // level = how hard the rivals drive: 1 is their full pace, less is slower everywhere
  // human = drive like people (see the top of this file); set before grid()
  // setPro(plan) = drive as the top level: plan = { line, v } from pro.js, or null for the usual driving. At any moment, also mid-race.
  const api = { list, grid, step, farMax: null, eye: null, laps: 3, level: 1, guest: null, extra: [], human: false, mixed: false, order: '', setPro: plan => { pro = plan || null; dress(); }, get pro() { return pro; } };
  return api;
}

// How far round the race a car is, in metres: whole laps since it first crossed the line, plus where it is on this one.
export const raceDistance = (T, crossings, s) => crossings > 0 ? (crossings - 1) * T.len + s : s - T.len;
