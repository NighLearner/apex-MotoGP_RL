// What really stands round a circuit, from the map (OpenStreetMap, ODbL), where the circuit file carries it (def.scene,
// written by tools/circuits/build.py): buildings and grandstands at their real place, size and height, the ground of
// fields, lawns, car parks and sports pitches, the roads and the other race roads round it (the old banked oval at Monza),
// and the woods, as the points where trees stand. Everything keeps clear of the road, its run-off and its barriers
// (open(x, z, gap) from trackside.js); whatever the map puts there is left out.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { tintGrass } from './grasstint.js';
import { facadeMaps, BAY, FLOOR } from './facades.js';
import { device } from './stats.js';

const rnd = n => { const s = Math.sin(n * 91.345 + 7.13) * 43758.5453; return s - Math.floor(s); };
// how high a building stands when the map does not say (metres), and its wall and roof colours
const KIND = {
  grandstand: [11, '#a7a9a6', '#d9dcde'], stadium: [11, '#a7a9a6', '#d9dcde'], roof: [6, '#8f9396', '#c9cdd0'],
  house: [7, '#e3d2b0', '#a65b3d'], detached: [7, '#e3d2b0', '#a65b3d'], villa: [8, '#e8dcc1', '#a65b3d'], farm: [7, '#d8c49e', '#9d5a3c'],
  residential: [13, '#ddcbb0', '#9a5b40'], apartments: [16, '#d7c7ad', '#8e5a43'], terrace: [10, '#dccab0', '#9a5b40'],
  industrial: [9, '#b9bcbd', '#8b9095'], commercial: [9, '#c9c6bf', '#8b9095'], service: [4, '#c9c3b6', '#7d8186'],
  garage: [3, '#cfc8ba', '#7d8186'], shed: [3, '#b7a98f', '#6e655a'], school: [11, '#d9c7a5', '#9a5b40'],
  hospital: [18, '#dfdcd3', '#9a9ea2'], chapel: [9, '#e6dcc8', '#a65b3d'], tower: [24, '#c8c4bb', '#8b9095'],
  yes: [6, '#d3c7b2', '#8f6a55'],
};
const GREEN = new Set(['grass', 'meadow', 'orchard', 'scrub', 'heath', 'grassland', 'garden']), WOOD = 0.55; /* kinds of land that are grass to the eye; a wood's floor against lit grass */
const GROUND = { grass: '#5f7f3a', meadow: '#7a8444', farmland: '#93874f', orchard: '#5d7338', residential: '#76785c', industrial: '#7d7c74',
  commercial: '#807d75', retail: '#807d75', railway: '#6d665b', cemetery: '#5e7240', pitch: '#4f8a3a', park: '#5b7d38', golf_course: '#5a8a3c',
  sports_centre: '#6d7f52', parking: '#3a3b3d', paved: '#8a8984', scrub: '#4e6332', heath: '#6f7340', grassland: '#6c8440', garden: '#5f7f3a' };
const ROAD = { raceway: '#9c9b95', secondary: '#38393b', tertiary: '#3b3c3e', residential: '#424345', unclassified: '#424345', living_street: '#45464a', service: '#4a4b4d', track: '#8c7f68',
  pedestrian: '#8d8a83', cycleway: '#6a5f55', footway: '#a49a86', path: '#a49a86', bridleway: '#9a8a70' };

// a flat shape of the given outline, lying on the ground (each corner at the ground's height there, `lift` above it)
function lying(poly, groundAt, lift) {
  const sh = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, groundAt(p.getX(i), p.getZ(i)) + lift);
  return g;
}
const tinted = (g, hex) => { const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
const plain = g => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; };

const STAND_KIND = new Set(['grandstand', 'stadium']);
// which kinds of building get which wall (the rest: plaster with shuttered windows) and which a pitched roof
const IND = new Set(['industrial', 'service', 'garage', 'shed', 'roof']), MODERN = new Set(['commercial', 'tower', 'hospital', 'school']);
const PITCHED = new Set(['house', 'detached', 'villa', 'farm', 'residential', 'apartments', 'terrace', 'chapel', 'yes']);
// The real grandstands as rectangles a stand can be built in: the smallest rectangle round each outline, its front the long
// side towards the road. fx, fz = the middle of the front edge, a = the turn that points the stand's depth away from the
// road, L long, D deep, H = height of the top row of seats.
export function standRects(T, S) {
  const out = [];
  for (const b of S.buildings || []) {
    if (!STAND_KIND.has(b.k)) continue;
    const p = b.p; let best = null;
    for (let i = 0; i < p.length; i++) {
      const q = p[(i + 1) % p.length], ex = q[0] - p[i][0], ez = q[1] - p[i][1], l = Math.hypot(ex, ez); if (l < 0.5) continue;
      const ux = ex / l, uz = ez / l; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (const [x, z] of p) { const a = x * ux + z * uz, c = -x * uz + z * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, c); b1 = Math.max(b1, c); }
      if (!best || (a1 - a0) * (b1 - b0) < best.area) best = { area: (a1 - a0) * (b1 - b0), ux, uz, a0, a1, b0, b1 };
    }
    if (!best) continue;
    let { ux, uz, a0, a1, b0, b1 } = best;
    if (a1 - a0 < b1 - b0) { [ux, uz] = [-uz, ux]; [a0, a1, b0, b1] = [b0, b1, -a1, -a0]; } // u along the long side
    const am = (a0 + a1) / 2, bm = (b0 + b1) / 2, cx = am * ux - bm * uz, cz = am * uz + bm * ux, L = a1 - a0, D = b1 - b0;
    let vx = -uz, vz = ux, near = 0, nd = 1e18; for (let i = 0; i < T.N; i += 2) { const d = (T.x[i] - cx) ** 2 + (T.z[i] - cz) ** 2; if (d < nd) { nd = d; near = i; } }
    if (vx * (cx - T.x[near]) + vz * (cz - T.z[near]) < 0) { vx = -vx; vz = -vz; }
    if (L < 4 || D < 2) continue;
    const H = b.h ? Math.max(3, b.h - 5) : Math.min(14, Math.max(3, D * 0.6));
    out.push({ fx: cx - vx * D / 2, fz: cz - vz * D / 2, cx, cz, a: Math.atan2(vx, vz), L, D, H });
  }
  return out;
}

// Returns { taken: circles [{ x, z, r }] the trees keep off, trees: points [{ x, z, seed }] where trees stand in the woods }
export function realScene(scene, T, S, { open, groundAt }) {
  const taken = [], walls = [], roofs = [], stands = [], ground = [], lawns = [], floor = [], roads = [];
  const centre = p => { let x = 0, z = 0; for (const q of p) { x += q[0]; z += q[1]; } return [x / p.length, z / p.length]; };
  let dropped = 0;
  if (T.sea) T.sea.build(scene, { open, groundAt });

  // buildings: a wall with floors and windows round the outline (one picture tile per bay and floor: facades.js), and a roof:
  // a pitched one on houses and small blocks, a flat one on the rest
  const bands = { med: [], modern: [], ind: [] };
  for (const b of S.buildings || []) {
    if (STAND_KIND.has(b.k)) continue; // grandstands are built as stands (standRects, trackside.js)
    const [k, wallC, roofC] = [b.k, ...(KIND[b.k] || KIND.yes).slice(1)], h = b.h || (KIND[b.k] || KIND.yes)[0] * (0.85 + rnd(b.p[0][0] + b.p[0][1]) * 0.3);
    if (!b.p.every(([x, z]) => open(x, z, 1)) || !open(...centre(b.p), 1)) { dropped++; continue; }
    let y = 1e9; for (const [x, z] of b.p) y = Math.min(y, groundAt(x, z)); if (!(y > -1e8)) continue;
    if (T.sea) y = Math.max(y, T.sea.level + 1); // beside the sea the ground is carved steeply: a building stands at the quay's height at least
    const P = b.p.slice(); if (P.length > 2 && P[0][0] === P[P.length - 1][0] && P[0][1] === P[P.length - 1][1]) P.pop(); if (P.length < 3) continue;
    let area = 0; for (let i = 0; i < P.length; i++) { const q = P[(i + 1) % P.length]; area += P[i][0] * q[1] - q[0] * P[i][1]; } if (area < 0) P.reverse(); area = Math.abs(area) / 2; // anticlockwise seen from above (x right, z towards you)
    const style = IND.has(k) ? 'ind' : (h > 30 || MODERN.has(k)) ? 'modern' : 'med', floor = style === 'ind' ? 4 : FLOOR, floors = Math.max(1, Math.round(h / floor));
    const shade = 0.9 + rnd(b.p[0][0] * 1.3) * 0.2, wc = new THREE.Color(style === 'modern' ? '#d4d8db' : wallC).multiplyScalar(shade);
    const pos = [], nor = [], uv = [], col = [];
    const y0 = y - 0.6, y1 = y + h; let run = 0;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], c = P[(i + 1) % P.length], dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.05) continue;
      const bays = Math.max(1, Math.round(L / BAY)), nx = dz / L, nz = -dx / L, v0 = (y0 - y) / h * floors, v1 = floors; // the outward side of an anticlockwise outline, seen from above
      const ya = groundAt(a[0], a[1]), yc = groundAt(c[0], c[1]); // the foot of the wall follows the ground, so it never floats on a slope
      const ba = Math.min(y0, ya - 0.3), bc = Math.min(y0, yc - 0.3);
      const A = [a[0], ba, a[1]], B = [c[0], bc, c[1]], C = [c[0], y1, c[1]], D = [a[0], y1, a[1]];
      const vA = (ba - y) / h * floors, vB = (bc - y) / h * floors;
      for (const [P3, u, v] of [[A, run, vA], [C, run + bays, v1], [B, run + bays, vB], [A, run, vA], [D, run, v1], [C, run + bays, v1]]) { pos.push(...P3); nor.push(nx, 0, nz); uv.push(u, v); col.push(wc.r, wc.g, wc.b); }
      run += bays;
    }
    if (!pos.length) continue;
    const wall = new THREE.BufferGeometry(); wall.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); wall.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); wall.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); wall.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    bands[style].push(wall);
    const tone = 0.88 + rnd(b.p[0][0] * 2.7 + b.p[0][1]) * 0.24, rc = new THREE.Color(roofC).multiplyScalar(tone);
    const [cx, cz] = centre(P); let starry = true; // a pitched roof is a fan from the middle: only right if the whole outline can be seen from there
    for (let i = 0; i < P.length && starry; i++) { const q = P[(i + 1) % P.length]; if ((P[i][0] - cx) * (q[1] - cz) - (q[0] - cx) * (P[i][1] - cz) <= 0) starry = false; }
    if (PITCHED.has(k) && area < 700 && starry && h < 22) {
      const rise = Math.min(3.4, 0.3 * Math.sqrt(area)), rp = [], rn = [], rcol = [];
      for (let i = 0; i < P.length; i++) {
        const a = P[i], c = P[(i + 1) % P.length], A = [a[0], y1, a[1]], B = [c[0], y1, c[1]], T3 = [cx, y1 + rise, cz];
        const e1 = [B[0] - A[0], 0, B[2] - A[2]], e2 = [T3[0] - A[0], rise, T3[2] - A[2]], n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], nl = Math.hypot(...n) || 1;
        const sg = n[1] >= 0 ? 1 : -1, order = sg > 0 ? [A, B, T3] : [A, T3, B], lit = 0.82 + 0.18 * (n[2] * sg / nl); // the slope facing the sun side is a little lighter
        for (const q of order) { rp.push(...q); rn.push(n[0] * sg / nl, n[1] * sg / nl, n[2] * sg / nl); rcol.push(rc.r * lit, rc.g * lit, rc.b * lit); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(rcol, 3)); roofs.push(g);
    } else {
      const sh = new THREE.Shape(P.map(([x, z]) => new THREE.Vector2(x, -z))), g = new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2).translate(0, y1, 0);
      roofs.push(tinted(plain(g), '#' + rc.getHexString()));
    }
    let r = 0; for (const [x, z] of b.p) r = Math.max(r, Math.hypot(x - cx, z - cz)); taken.push({ x: cx, z: cz, r: r + 1.5 });
  }

  // the ground: fields, lawns, car parks; under the woods the dark floor of a wood, so the gaps between trees read as wood
  // (cut back where they reach the circuit's own ground, which they would cover: the run-off, gravel and kerbs are lower)
  const keep = g => clear(g, open);
  for (const a of S.land || []) { const g = keep(tinted(plain(lying(a.p, groundAt, 0.05)), GROUND[a.k] || GROUND.grass)); if (g) (GREEN.has(a.k) || !GROUND[a.k] ? lawns : ground).push(g); }
  const cover = S.trees ? treeCover(S.trees) : null;
  if (cover) floor.push(canopy(cover, groundAt, open));
  else for (const w of S.woods || []) { const g = keep(tinted(plain(lying(w, groundAt, 0.07)), '#34482a')); if (g) floor.push(g); }

  // roads and the other race roads: ribbons along their points
  // a corner traced from its photo brings its own roads; the map's roads inside that square are left out (the map has them metres off)
  const RB = T.sides && T.sides.roads && T.sides.treeBox, inRB = (x, z) => RB && x > RB[0] && x < RB[0] + RB[2] && z > RB[1] && z < RB[1] + RB[2];
  for (const l of [...(S.lines || []), ...(RB ? T.sides.roads.map(r => ({ ...r, traced: true })) : [])]) {
    const P = l.p, hw = l.w / 2, pos = [], idx = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * hw, nz = dx / L * hw;
      for (const s of [1, -1]) { const x = P[i][0] + nx * s, z = P[i][1] + nz * s; pos.push(x, groundAt(x, z) + 0.1, z); }
      if (i) { const q = (i - 1) * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
    }
    // a stretch that would run on the circuit's own ground (inside its run-off) is left out
    const keep = []; for (let q = 0; q < idx.length; q += 3) { const v = idx.slice(q, q + 3); if ((l.traced || v.every(n => open(pos[n * 3], pos[n * 3 + 2], 0.5))) && (l.traced || !v.some(n => inRB(pos[n * 3], pos[n * 3 + 2])))) keep.push(...v); }
    if (!keep.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(keep); g.computeVertexNormals();
    roads.push(tinted(plain(g), l.c || ROAD[l.k] || ROAD.residential));
  }

  const add = (list, name, opts, shadow) => { if (!list.length) return new THREE.MeshStandardMaterial(); const m = new THREE.Mesh(mergeGeometries(list), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...opts })); m.name = name; m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m.material; };
  const maps = facadeMaps(); for (const k of Object.keys(bands)) if (bands[k].length) add(bands[k], 'building', { map: maps[k], roughness: 0.85 }, true);
  add(stands, 'stand', {}, true); add(roofs, 'building', { roughness: 0.8 }, true);
  const flat = { roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 };
  add(ground, 'real-ground', flat, false);
  // where the circuit has its grass's colour from the photo (grasstint.js): a lawn or a meadow is left to the land under
  // it, which now has the right colour and the grass's texture; the floor of a wood is that colour, darker
  tintGrass(T, add(lawns, 'real-ground', flat, false), { hide: true }); tintGrass(T, add(floor, 'real-ground', flat, false), { mul: WOOD });
  add(roads, 'real-roads', { roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, false);

  // trees: a jittered grid over every wood, closer near the circuit and wider apart further out
  const trees = [], inside = (p, x, z) => { let c = false; for (let a = 0, q = p.length - 1; a < p.length; q = a++) { const [xa, za] = p[a], [xq, zq] = p[q]; if ((za > z) !== (zq > z) && x < (xq - xa) * (z - za) / (zq - za) + xa) c = !c; } return c; };
  // phones and tablets keep the 2,500 trees nearest the circuit: Monza's 15,000 took an iPhone tab past its memory limit
  const QR = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  const MAX = !QR.has('nophone') && (QR.has('phone') || device !== 'desktop') ? 2500 : 15000, REACH = 450;
  // with the tree cover map: one tree on every tree-covered square within REACH of the circuit
  if (cover) {
    const { x0, z0, dx, dz, cols, rows, on } = cover;
    let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9; for (let i = 0; i < T.N; i++) { bx0 = Math.min(bx0, T.x[i]); bx1 = Math.max(bx1, T.x[i]); bz0 = Math.min(bz0, T.z[i]); bz1 = Math.max(bz1, T.z[i]); }
    const c0 = Math.max(0, Math.floor((bx0 - REACH - x0) / dx)), c1 = Math.min(cols - 1, Math.ceil((bx1 + REACH - x0) / dx)), r0 = Math.max(0, Math.floor((bz0 - REACH - z0) / dz)), r1 = Math.min(rows - 1, Math.ceil((bz1 + REACH - z0) / dz));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (!on(r, c)) continue;
      const seed = r * 7919 + c * 1.31, x = x0 + (c + 0.2 + 0.6 * rnd(seed)) * dx, z = z0 + (r + 0.2 + 0.6 * rnd(seed + 0.5)) * dz;
      if (open(x, z, 3)) trees.push({ x, z, seed, far: 0 });
      // near the circuit a wood is seen up close: a second tree in the square, so the canopy closes (real woods are denser than one crown per 10 m)
      let near = 1e18; for (let i = 0; i < T.N; i += 10) near = Math.min(near, (x - T.x[i]) ** 2 + (z - T.z[i]) ** 2);
      if (near < 150 * 150) { const x2 = x0 + (c + 0.2 + 0.6 * rnd(seed + 0.9)) * dx, z2 = z0 + (r + 0.2 + 0.6 * rnd(seed + 1.3)) * dz; if (Math.hypot(x2 - x, z2 - z) > 3.5 && open(x2, z2, 3)) trees.push({ x: x2, z: z2, seed: seed + 0.37, far: 0 }); }
    }
  }
  for (const [wi, w] of (cover ? [] : S.woods || []).entries()) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of w) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let x = x0; x < x1; x += 7) for (let z = z0; z < z1; z += 7) {
      const seed = wi * 7919 + x * 1.31 + z * 0.77, px = x + (rnd(seed) - 0.5) * 6, pz = z + (rnd(seed + 0.5) - 0.5) * 6;
      if (!inside(w, px, pz) || !open(px, pz, 3)) continue;
      trees.push({ x: px, z: pz, seed, far: 0 });
    }
  }
  // where a corner was traced from its aerial photo, its trees stand where the photo shows crowns, in place of the cover map's
  const TB = T.sides && T.sides.treeBox;
  if (TB) {
    const inBox = t => t.x > TB[0] && t.x < TB[0] + TB[2] && t.z > TB[1] && t.z < TB[1] + TB[2];
    for (let k = trees.length - 1; k >= 0; k--) if (inBox(trees[k])) trees.splice(k, 1);
    const offRoad = (x, z) => (T.sides.roads || []).every(r => r.p.every((q, i) => { if (!i) return true; const a = r.p[i - 1], dx = q[0] - a[0], dz = q[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) > r.w / 2 + 2.5; }));
    const inPoly = (P, x, z) => { let c = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > z) !== (P[b][1] > z) && x < (P[b][0] - P[a][0]) * (z - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) c = !c; return c; };
    const clear = (x, z) => { let b = 1e18, i = 0; for (let j = 0; j < T.N; j++) { const d = (x - T.x[j]) ** 2 + (z - T.z[j]) ** 2; if (d < b) { b = d; i = j; } } // the photo already says where trees are: only keep them off the road, its kerbs and the traced surfaces
      return Math.sqrt(b) > T.hw[i] + 6 && !(T.sides.areas || []).some(a => a.p && a.k !== 'dirt' && inPoly(a.p, x, z)); };
    for (const [x, z] of T.sides.trees || []) if (clear(x, z) && offRoad(x, z)) trees.push({ x, z, seed: x * 1.31 + z * 0.77, far: 0 });
  }
  // more than the budget: keep the ones nearest the circuit first (the far ones are seen from far, where the wood's floor reads as wood anyway)
  if (trees.length > MAX) {
    for (const t of trees) { let d = 1e9; for (let i = 0; i < T.N; i += 8) d = Math.min(d, (t.x - T.x[i]) ** 2 + (t.z - T.z[i]) ** 2); t.far = d; }
    trees.sort((a, b) => a.far - b.far); trees.length = MAX;
  }
  { for (const t of trees) { if (!t.far) { let d = 1e9; for (let i = 0; i < T.N; i += 8) d = Math.min(d, (t.x - T.x[i]) ** 2 + (t.z - T.z[i]) ** 2); t.far = d; } } }
  for (let k = trees.length - 1; k >= 0; k--) if (trees[k].far > REACH * REACH) trees.splice(k, 1);
  console.info('real scene:', (S.buildings || []).length - dropped, 'buildings,', dropped, 'left out (on the circuit\'s ground),', trees.length, 'trees');
  return { taken, trees };
}

// The tree cover grid (scene.trees: one bit per square of about 9 x 6.5 m, ESA WorldCover) unpacked
function treeCover(g) {
  const raw = atob(g.bits), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return { ...g, on: (r, c) => { const n = r * g.cols + c; return (bytes[n >> 3] >> (7 - (n & 7))) & 1; } };
}
// The floor of the woods: every run of tree-covered squares along a row as one dark green strip on the ground, so that
// from further off, where the trees stand apart, the wood still reads as wood
// Triangles of a flat fill that lie on the circuit's own ground are left out; big ones are split first so the cut follows it
const splitter = new TessellateModifier(12, 8);
function clear(g, open) {
  g = splitter.modify(g); if (g.index) g = g.toNonIndexed();
  const p = g.attributes.position.array, keep = [];
  for (let t = 0; t < p.length; t += 9) {
    const cx = (p[t] + p[t + 3] + p[t + 6]) / 3, cz = (p[t + 2] + p[t + 5] + p[t + 8]) / 3;
    if (open(cx, cz, 1) && open(p[t], p[t + 2], 0) && open(p[t + 3], p[t + 5], 0) && open(p[t + 6], p[t + 8], 0)) keep.push(t / 3);
  }
  if (!keep.length) return null;
  const out = new THREE.BufferGeometry();
  for (const k of Object.keys(g.attributes)) { const a = g.attributes[k], n = a.itemSize, d = new Float32Array(keep.length * 3 * n);
    keep.forEach((tri, q) => { for (let v = 0; v < 3; v++) for (let c = 0; c < n; c++) d[(q * 3 + v) * n + c] = a.array[(tri + v) * n + c]; });
    out.setAttribute(k, new THREE.BufferAttribute(d, n)); }
  return out;
}
function canopy(cv, groundAt, open) {
  const { x0, z0, dx, dz, cols, rows, on } = cv, pos = [], col = [], idx = [], base = new THREE.Color('#2e3d24'); // colours here are linear: taken from an sRGB hex
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const here = (r, c) => on(r, c) && open(x0 + (c + 0.5) * dx, z0 + (r + 0.5) * dz, Math.abs(dx) * 0.75); // not over the circuit's own ground
    if (!here(r, c)) continue; let e = c; while (e + 1 < cols && here(r, e + 1)) e++;
    const xa = x0 + c * dx, xb = x0 + (e + 1) * dx, za = z0 + r * dz, zb = z0 + (r + 1) * dz, b = pos.length / 3;
    for (const [x, z] of [[xa, za], [xb, za], [xb, zb], [xa, zb]]) { const k = 0.85 + 0.3 * rnd(Math.round(x / 23) * 3.1 + Math.round(z / 19) * 7.7); pos.push(x, groundAt(x, z) + 0.07, z); col.push(base.r * k, base.g * k, base.b * k); }
    // wound so the face looks up whichever way dz points
    if (dz > 0) idx.push(b, b + 2, b + 1, b, b + 3, b + 2); else idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    c = e;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return plain(g);
}
