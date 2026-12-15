// The game's track, answered in the form the ported TORCS physics asks for it (see src/torcs/index.js).
// Axes: TORCS X = game z, TORCS Y = game x, TORCS Z = game y. TORCS yaw is the same angle as the game's heading.
import { locate, fitRunoff, kerbAt, kerbWidth } from './track.js';
import { TR_STR, TR_LFT, TR_RGT, TR_LPOS_MAIN, TR_LPOS_TRACK, TR_SIDE_LFT, TR_SIDE_RGT } from './torcs/interfaces.js';

// Surface values of TORCS's e-track-3, as its track module loads them (tools/torcs-ref/js/surfaces-dump.mjs prints them).
// Grass and gravel as LibreCorsa has them (github.com/librecorsa/librecorsa, src/lib/sim/track-surfaces.ts): grip as a share of
// the road's (grass 0.6, gravel 0.45; our road's grip is 1.1), and a ploughing drag per newton of load (grass 0.04, gravel
// 0.5) that slows a car that is not braking; how that drag builds with speed is in torcs/wheel.js (plough). The rolling
// resistance is the road's, so the drag is not counted twice. Forgiving (the Grass and gravel assist) has the same grip and drag now (Gourav, 12 Dec:
// the car sped across forgiving grass); it only keeps a smoother surface.
const LC = { grass: [0.6, 0.04], gravel: [0.45, 0.5] };
const surf = (kFriction, kRollRes, kRoughness, kRoughWaveLen, kPlough = 0) => ({ kFriction, kRollRes, kRoughness, kRoughWaveLen, kPlough, kDammage: 10, kRebound: 0.5 });
const ROAD = surf(1.1, 0.02, 0.00025, Math.PI), KERB = surf(1.0, 0.02, 0.01, 2 * Math.PI), GRASS = surf(1.1 * LC.grass[0], 0.02, 0.005, 4 * Math.PI, LC.grass[1]), GRASS_EASY = surf(1.1 * LC.grass[0], 0.02, 0.002, 4 * Math.PI, LC.grass[1]), BARRIER = surf(0.0, 0.001, 0.015, Math.PI / 2);
// For the newer look's run-off (track.js planSides). A paved run-off grips as the road does. Gravel is TORCS's own 'gravel'
// (data/tracks/surfaces.xml: friction 0.6, rolling resistance 0.15, roughness 0.03 at a 0.1 m wavelength), loaded the way
// its track module loads a surface: half the roughness, and 2 pi over the wavelength.
const PAVED = surf(1.1, 0.02, 0.00025, Math.PI), GRAVEL = surf(1.1 * LC.gravel[0], 0.02, 0.015, 2 * Math.PI / 0.1, LC.gravel[1]), GRAVEL_EASY = surf(1.1 * LC.gravel[0], 0.02, 0.004, 2 * Math.PI / 0.1, LC.gravel[1]);
export const KERB_W = 1.3, KERB_H = 0.05; // e-track-3's kerbs are 5 cm high; 1.3 m is the width of the kerbs drawn in world.js
const FAR = 1e4;

export function makeGround(T, runoff) {
  if (!T.runL) fitRunoff(T, runoff);
  const H = T.hw, N = T.N, NOWALL = 1e4; // H[i]: half the road's width at sample i
  // the barrier's face on each side at a sample, metres from the middle of the road (very far where there is no barrier)
  const wallL = i => T.runL[i] > 0.3 ? H[i] + T.runL[i] - 0.15 : NOWALL, wallR = i => T.runR[i] > 0.3 ? H[i] + T.runR[i] - 0.15 : NOWALL;
  const corner = new Uint8Array(N); // same rule as the kerbs drawn in world.js: through corners, where there is room for one
  for (let i = 0; i < N; i++) corner[i] = Math.abs(T.k[i]) > 0.0035 || Math.abs(T.k[(i + 12) % N]) > 0.0035 || Math.abs(T.k[(i + N - 12) % N]) > 0.0035 ? 1 : 0;
  const kerbL = i => kerbAt(T, 1, i, corner[i], T.runL[i] > KERB_W + 0.3), kerbR = i => kerbAt(T, -1, i, corner[i], T.runR[i] > KERB_W + 0.3);

  const band = (name, surface) => ({ name, type: TR_STR, surface, width: 0, side: [null, null] });
  const road = band('road', ROAD), segKerbL = band('kerb', KERB), segKerbR = band('kerb', KERB), grassL = band('grass', GRASS), grassR = band('grass', GRASS);
  road.width = 2 * T.halfW; segKerbL.width = segKerbR.width = KERB_W; grassL.width = grassR.width = FAR;
  // beyond the grass strip on each side, where the plan of the newer look puts a paved run-off or gravel (and its grip is asked for)
  const SD = T.side && T.side.grip ? T.side : null, outL = [null, band('runoff', PAVED), band('gravel', GRAVEL)], outR = [null, band('runoff', PAVED), band('gravel', GRAVEL)];
  for (const b of [outL[1], outL[2], outR[1], outR[2]]) b.width = FAR;
  const outer = (side, kind) => side[kind];
  const barL = { normal: { x: 0, y: 0 }, surface: BARRIER }, barR = { normal: { x: 0, y: 0 }, surface: BARRIER };
  const main = { name: 'main', type: TR_STR, surface: ROAD, width: 2 * T.halfW, radius: 0, angle: [0, 0, 0, 0, 0, 0, 0], side: [null, null], barrier: [null, null] };
  main.barrier[TR_SIDE_LFT] = barL; main.barrier[TR_SIDE_RGT] = barR;

  const L = {}, L2 = {}, SHARED = !!T.openL; let hint = -1, homeA = -1, homeB = -1, lastKL = 0, lastKR = 0, lastI = 0;
  function find(X, Y) {
    locate(T, Y, X, hint, L);
    // Open ground shared by two parts of the lap (track.js, T.openL): the nearest point of the lap may belong to the other
    // part, whose own barrier is nearer than this spot. The car is not past a barrier it never met: it is still inside
    // the barrier of the part it came from, and stays with that part until it leaves that part's barrier too. The car's
    // wheels and corners are looked up one after another and may lie on different parts, so the last two parts any of
    // them was found inside are remembered (homeA, homeB).
    if (SHARED && hint >= 0) {
      const inside = l => Math.abs(l.d) <= H[l.idx] + (l.d > 0 ? T.runL : T.runR)[l.idx] + 0.6;
      if (!inside(L)) for (const h of [homeA, homeB]) {
        if (h < 0) continue;
        locate(T, Y, X, h, L2, 6);
        if (inside(L2)) { L.idx = L2.idx; L.s = L2.s; L.d = L2.d; L.y = L2.y; break; }
      }
      if (inside(L)) { const gap = Math.abs(L.idx - homeA), far = homeA < 0 || Math.min(gap, N - gap) > 12; if (far) homeB = homeA; homeA = L.idx; }
    }
    hint = L.idx;
    let along = L.s - L.idx * T.ds; if (along > T.len / 2) along -= T.len; else if (along < -T.len / 2) along += T.len;
    L.along = along; return L;
  }
  // which strip a sideways position is on, and that strip's right and left edges
  function strip(d, i, out) {
    const W = H[i]; road.width = 2 * W;
    const kl = kerbL(i) ? kerbWidth(T, 1, i) : 0, kr = kerbR(i) ? kerbWidth(T, -1, i) : 0;
    if (SD) {
      const eL = SD.kindL[i] ? W + Math.max(kl, SD.gL[i]) : FAR, eR = SD.kindR[i] ? W + Math.max(kr, SD.gR[i]) : FAR; // where each side's run-off begins
      if (d > eL) { out.seg = outer(outL, SD.kindL[i]); out.lo = eL; out.hi = FAR; return out; }
      if (d < -eR) { out.seg = outer(outR, SD.kindR[i]); out.lo = -FAR; out.hi = -eR; return out; }
      const pL = SD.pvL ? W + Math.max(kl, SD.pvL[i]) : 0, pR = SD.pvR ? W + Math.max(kr, SD.pvR[i]) : 0; // a paved band along the edge (real circuits)
      if (d > W + kl && d < pL) { out.seg = outL[1]; out.lo = W + kl; out.hi = Math.min(pL, eL); return out; }
      if (d < -W - kr && d > -pR) { out.seg = outR[1]; out.lo = -Math.min(pR, eR); out.hi = -W - kr; return out; }
      if (d > W + kl) { out.seg = grassL; out.lo = Math.max(W + kl, pL); out.hi = eL; return out; }
      if (d < -W - kr) { out.seg = grassR; out.lo = -eR; out.hi = Math.min(-W - kr, -pR); return out; }
    }
    if (d > W + kl) { out.seg = grassL; out.lo = W + kl; out.hi = FAR; }
    else if (d > W) { out.seg = segKerbL; out.lo = W; out.hi = W + kl; }
    else if (d >= -W) { out.seg = road; out.lo = -W; out.hi = W; }
    else if (d >= -W - kr) { out.seg = segKerbR; out.lo = -W - kr; out.hi = -W; }
    else { out.seg = grassR; out.lo = -FAR; out.hi = -W - kr; }
    return out;
  }
  const B = {};
  function global2Local(seg, X, Y, p, type) {
    const l = find(X, Y), i = l.idx, d = l.d;
    p._i = i; p._d = d; p._s = l.s; p._y = l.y;
    p.type = type; p.toMiddle = d;
    if (type === TR_LPOS_MAIN) {
      const k = T.k[i];
      main.type = k > 0.002 ? TR_LFT : k < -0.002 ? TR_RGT : TR_STR; main.radius = main.type === TR_STR ? 0 : 1 / Math.abs(k);
      main.angle[0] = T.th[i]; // heading where this short piece of track starts; curves add toStart (an arc angle) to it
      p.seg = main; p.toStart = main.type === TR_STR ? l.along : l.along * Math.abs(k); p.toRight = d + H[i]; p.toLeft = H[i] - d; main.width = 2 * H[i];
    } else if (type === TR_LPOS_TRACK) {
      barR.normal.x = T.nz[i]; barR.normal.y = T.nx[i]; barL.normal.x = -T.nz[i]; barL.normal.y = -T.nx[i]; // each points back towards the track
      p.seg = main; p.toStart = l.along; p.toRight = d + wallR(i); p.toLeft = wallL(i) - d; main.width = 2 * H[i];
    } else {
      strip(d, i, B); lastKL = kerbL(i); lastKR = kerbR(i); lastI = i;
      p.seg = B.seg; p.toStart = l.s; p.toRight = d - B.lo; p.toLeft = B.hi - d;
    }
  }
  // height rule of TORCS's RtTrackHeightL: a kerb ramps up to its height across its width, other surfaces ripple
  function heightAt(d, i, s, y) {
    strip(d, i, B); const sf = B.seg.surface;
    if (B.seg === segKerbL || B.seg === segKerbR) { const alpha = B.seg === segKerbL ? d - B.lo : B.hi - d; return y + alpha * (KERB_H + sf.kRoughness * Math.sin(sf.kRoughWaveLen * s)) / kerbWidth(T, B.seg === segKerbL ? 1 : -1, i); }
    return y + sf.kRoughness * Math.sin(sf.kRoughWaveLen * d) * Math.sin(sf.kRoughWaveLen * s);
  }
  return {
    reset() { hint = -1; homeA = -1; homeB = -1; },
    // The official game's "Surface Type: Simplified": grass that is easy to drive over. It grips nearly as the road does
    // and drags more, so a car that runs wide is slowed and can be steered back, where real grass (a third of the road's
    // grip) sends it on. For this car only; the road itself is never changed.
    easyGrass(on) { grassL.surface = grassR.surface = on ? GRASS_EASY : GRASS; outL[2].surface = outR[2].surface = on ? GRAVEL_EASY : GRAVEL; },
    wallL, wallR,
    RtTrackGlobal2Local: global2Local,
    RtTrackGlobal2LocalD: global2Local,
    RtTrackHeightL: p => heightAt(p._d, p._i, p._s, p._y),
    RtTrackHeightG(seg, X, Y) { const l = find(X, Y); return heightAt(l.d, l.idx, l.s, l.y); },
    RtTrackSurfaceNormalL(p, n) { const i = p._i, sl = T.slope[i], inv = 1 / Math.hypot(sl, 1); n.x = -sl * T.tz[i] * inv; n.y = -sl * T.tx[i] * inv; n.z = inv; },
    RtTrackSideTgAngleL: p => T.th[p._i],
    RtTrackGetSideNeighbourSeg(mainSeg, cur, side) {
      const left = side === TR_SIDE_LFT;
      const pvl = SD && SD.pvL ? SD.pvL[lastI] : 0, pvr = SD && SD.pvR ? SD.pvR[lastI] : 0;
      if (SD && (SD.kindL[lastI] || SD.kindR[lastI] || pvl || pvr)) { // the strips in order from the right-hand barrier to the left-hand one, as they lie at the last place asked about
        const i = lastI, kl = lastKL ? kerbWidth(T, 1, i) : 0, kr = lastKR ? kerbWidth(T, -1, i) : 0, row = [];
        if (SD.kindR[i]) row.push(outer(outR, SD.kindR[i])); if (!SD.kindR[i] || SD.gR[i] > Math.max(kr, pvr) + 1e-3) row.push(grassR); if (pvr && row[row.length - 1] !== outR[1]) row.push(outR[1]); if (kr) row.push(segKerbR);
        row.push(road);
        if (kl) row.push(segKerbL); if (pvl) row.push(outL[1]); if (!SD.kindL[i] || SD.gL[i] > Math.max(kl, pvl) + 1e-3) row.push(grassL); if (SD.kindL[i] && row[row.length - 1] !== outer(outL, SD.kindL[i])) row.push(outer(outL, SD.kindL[i]));
        const at = row.indexOf(cur); return at < 0 ? null : row[at + (left ? 1 : -1)] || null;
      }
      if (cur === road) return left ? (lastKL ? segKerbL : grassL) : (lastKR ? segKerbR : grassR);
      if (cur === segKerbL) return left ? grassL : road;
      if (cur === segKerbR) return left ? road : grassR;
      if (cur === grassL) return left ? null : (lastKL ? segKerbL : road);
      if (cur === grassR) return left ? (lastKR ? segKerbR : road) : null;
      return null;
    }
  };
}
