// What stands beside the road, built by code for any circuit: advert walls and catch fences along the barriers,
// grandstands with a crowd on the start straight and at the corners, and trees behind them. Nothing here is solid:
// the car only ever meets the barrier (torcsGround.js). Everything keeps clear of every stretch of road, also the
// other stretches that pass close by (see free()).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pitAlong, pitSpot } from './track.js';
import { addBuildings } from './buildings.js';
import { realScene, standRects } from './realscene.js';
import { TREE_KINDS } from './treeKinds.js';
import { boardOrder, boardWords } from './sponsors.js';

const rnd = n => { const s = Math.sin(n * 91.345 + 7.13) * 43758.5453; return s - Math.floor(s); };
const BRANDS = boardOrder(); // the sponsors' boards in the order they stand along a wall (sponsors.js)
const PANEL = 12; // metres of wall for one advert

// one long picture of adverts, drawn sideways: across the picture is up the wall, down the picture is along the road
function adverts(canvasTex, flip) {
  return canvasTex(128, 512 * BRANDS.length, (x, w, h) => {
    const ph = h / BRANDS.length;
    BRANDS.forEach((s, k) => {
      x.fillStyle = s.bg; x.fillRect(0, k * ph, w, ph);
      x.save(); x.translate(w / 2, (k + 0.5) * ph); x.scale(-1, 1); x.rotate(flip ? Math.PI / 2 : -Math.PI / 2);
      boardWords(x, s, 0, 0, 74, ph * 0.9); x.restore();
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(0, k * ph, w, 3); // the join between two boards
    });
  });
}
const wire = canvasTex => canvasTex(64, 64, (x, w, h) => { x.clearRect(0, 0, w, h); x.strokeStyle = 'rgba(150,156,162,1)'; x.lineWidth = 5; for (let k = -1; k < 3; k++) { x.beginPath(); x.moveTo(k * 32, 0); x.lineTo(k * 32 + 64, 64); x.moveTo(k * 32 + 64, 0); x.lineTo(k * 32, 64); x.stroke(); } });
// a crowd: rows of seats, most of them taken, each person a head and a shirt
const crowd = canvasTex => canvasTex(1024, 256, (x, w, h) => {
  x.fillStyle = '#23262b'; x.fillRect(0, 0, w, h);
  const shirts = ['#d8232a', '#f2f2f0', '#1f4fbf', '#f6c21c', '#1c1c1f', '#e8731c', '#2f8f4e', '#c9ccd1', '#7a1f1f', '#3aa7d8'], skin = ['#e8c4a0', '#c99a72', '#8d5b3a', '#f1d3b8'];
  const rows = 14, cols = 96, cw = w / cols, rh = h / rows; let n = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (rnd(++n) < 0.2) continue;
    const px = (c + 0.5) * cw + (rnd(n + 0.3) - 0.5) * 2, py = (r + 0.62) * rh;
    x.fillStyle = shirts[Math.floor(rnd(n + 0.6) * shirts.length)]; x.fillRect(px - cw * 0.36, py - rh * 0.12, cw * 0.72, rh * 0.5);
    x.fillStyle = skin[Math.floor(rnd(n + 0.9) * skin.length)]; x.beginPath(); x.arc(px, py - rh * 0.3, cw * 0.22, 0, 7); x.fill();
  }
});
// The newer look's crowd: two rows of people seen from the front, each a pair of shoulders, a head and hair or a cap,
// on a clear background, to stand upright on each step of a grandstand. 46 seats across (23 m), 1.35 m high.
const PEOPLE_W = 23, PEOPLE_H = 1.35;
const people = canvasTex => canvasTex(2048, 256, (x, w, h) => {
  x.clearRect(0, 0, w, h);
  const shirts = ['#eeeeea', '#eeeeea', '#eeeeea', '#d9dbde', '#c9ccd1', '#1d2a4a', '#1d2a4a', '#17181c', '#17181c', '#c8202b', '#c8202b', '#c8202b', '#2a52b0', '#e8731c', '#e9bd27', '#2f7d4a', '#58a9d6', '#6e1d22', '#8a8f96'];
  const skins = ['#e2bd9b', '#d4a37c', '#b98157', '#8a5a3c', '#efd2b8', '#c99673'], hairs = ['#1c1714', '#2b2019', '#4a3524', '#8b6b43', '#c9c4bc', '#15161a'], caps = ['#c8202b', '#f1f1ee', '#17181c', '#1d2a4a', '#e8731c'];
  const cols = 46, cw = w / cols, RH = h / 2, sy = RH / PEOPLE_H, sx = cw / 0.5, pick = (a, r) => a[Math.floor(r * a.length)]; let n = 0;
  for (let row = 0; row < 2; row++) {
    const base = (row + 1) * RH;
    x.fillStyle = '#16181c'; x.fillRect(0, base - 0.3 * sy, w, 0.3 * sy);                       // legs and the shadow between rows
    for (let c = 0; c < cols; c++) {
      const r = k => rnd(++n * 1.37 + k), cx = (c + 0.5) * cw + (r(1) - 0.5) * 3, tall = r(2) < 0.05 ? 0.4 : 0, sh = base - (0.56 + tall + (r(3) - 0.5) * 0.06) * sy, hw = (0.2 + r(4) * 0.03) * sx;
      if (r(5) < 0.09) { x.fillStyle = '#27375a'; x.fillRect(cx - 0.2 * sx, base - 0.46 * sy, 0.4 * sx, 0.46 * sy); continue; } // an empty seat
      x.fillStyle = pick(shirts, r(6));
      x.beginPath(); x.moveTo(cx - hw, base); x.lineTo(cx - hw, sh + 7); x.quadraticCurveTo(cx - hw, sh, cx - hw * 0.55, sh); x.lineTo(cx + hw * 0.55, sh); x.quadraticCurveTo(cx + hw, sh, cx + hw, sh + 7); x.lineTo(cx + hw, base); x.closePath(); x.fill();
      const hy = sh - 0.13 * sy, rx = 0.1 * sx, ry = 0.115 * sy;
      x.fillStyle = pick(skins, r(7)); x.fillRect(cx - rx * 0.4, hy, rx * 0.8, 0.14 * sy); x.beginPath(); x.ellipse(cx, hy, rx, ry, 0, 0, 7); x.fill();
      x.fillStyle = r(8) < 0.38 ? pick(caps, r(9)) : pick(hairs, r(9)); x.beginPath(); x.ellipse(cx, hy - ry * 0.12, rx * 1.04, ry * 0.95, 0, Math.PI, 2 * Math.PI); x.fill();
    }
    // darker towards the seats, where the row in front shades them (only where something is drawn)
    x.globalCompositeOperation = 'source-atop'; const g = x.createLinearGradient(0, base - 0.75 * sy, 0, base); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.45)'); x.fillStyle = g; x.fillRect(0, base - RH, w, RH); x.globalCompositeOperation = 'source-over';
  }
});
// Four-cornered pieces gathered into one shape; each is given its corners in order round it and the way it faces
function quads() {
  const pos = [], nor = [], uv = [], col = [];
  return {
    add(c, n, uvs, color) {
      const [a, b, d] = c, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] > 0; // corners must run anticlockwise as seen from the side it faces
      for (const k of facing ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { pos.push(...c[k]); nor.push(...n); if (uvs) uv.push(...uvs[k]); if (color) col.push(...color); }
    },
    geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); if (uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); if (col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g; }
  };
}
// A grandstand of the newer look, in its own frame (x along the road, z away from it, the front edge at z = 0): real
// steps, a row of people standing up from each step with stairways between the blocks of seats, a banner along the
// front, and a roof on columns and beams.
function newStand(L, D, H, M, seed, out, open) {
  const ROWS = 16, tw = D / ROWS, rh = H / ROWS, y0 = 1.3, x0 = -L / 2 + 0.3, x1 = L / 2 - 0.3, steps = quads(), ppl = quads(), ban = quads();
  const nSec = Math.max(2, Math.round(L / 11.5)), AISLE = 1.3, LEAN = 0.5, ws = (x1 - x0 - (nSec - 1) * AISLE) / nSec;
  for (let r = 0; r < ROWS; r++) {
    const y = y0 + (r + 1) * rh, za = r * tw, zb = (r + 1) * tw;
    steps.add([[x0, y - rh, za], [x1, y - rh, za], [x1, y, za], [x0, y, za]], [0, 0, -1], null, [0.33, 0.34, 0.36]);   // riser
    steps.add([[x0, y, za], [x1, y, za], [x1, y, zb], [x0, y, zb]], [0, 1, 0], null, [0.15, 0.17, 0.22]);            // tread: the seats, dark between the people
    for (let q = 0; q < nSec; q++) {
      const a = x0 + q * (ws + AISLE), b = a + ws, u = rnd(seed + r * 7.3 + q * 3.1), v = rnd(seed + r * 2.9 + q) < 0.5 ? 0 : 0.5, zc = za + tw * 0.55;
      // each row leans back a little, so the crowd still shows as people when seen from above
      ppl.add([[a, y, zc - 0.12], [b, y, zc - 0.12], [b, y + PEOPLE_H * 0.9, zc + LEAN], [a, y + PEOPLE_H * 0.9, zc + LEAN]], [0, 0.6, -0.8], [[u, v], [u + ws / PEOPLE_W, v], [u + ws / PEOPLE_W, v + 0.5], [u, v + 0.5]]);
      if (q) steps.add([[a - AISLE, y + 0.012, za], [a, y + 0.012, za], [a, y + 0.012, zb], [a - AISLE, y + 0.012, zb]], [0, 1, 0], null, [0.6, 0.6, 0.58]); // the stairway between two blocks of seats
    }
  }
  ban.add([[x0, 0.22, -0.04], [x1, 0.22, -0.04], [x1, 1.2, -0.04], [x0, 1.2, -0.04]], [0, 0, -1], [[0, 0], [(x1 - x0) / 14, 0], [(x1 - x0) / 14, 1], [0, 1]]);
  out.steps.push(steps.geo().applyMatrix4(M)); if (!open) out.people.push(ppl.geo().applyMatrix4(M)); out.banners.push(ban.geo().applyMatrix4(M)); // open (traced) stands: empty seats, as the photo shows them
  // the roof: a slab that slopes down a little towards the track, a deep beam along its front edge, columns at the back and a beam from each out under the slab
  if (open) { out.dark.push(new THREE.BoxGeometry(L, 1.1, 0.12).translate(0, y0 + H + 1.1 + 0.55, D + 0.5).applyMatrix4(M)); return; } // open seating: no roof (real Roggia)
  const tilt = -0.09, ry = H + 5.4, rz = D * 0.56, rd = D * 1.0;
  out.roofs.push(new THREE.BoxGeometry(L + 2, 0.3, rd).rotateX(tilt).translate(0, ry, rz).applyMatrix4(M));
  out.dark.push(new THREE.BoxGeometry(L + 2.1, 0.75, 0.3).translate(0, ry - 0.2 + Math.sin(tilt) * rd / 2, rz - Math.cos(tilt) * rd / 2).applyMatrix4(M));
  const nCol = Math.max(3, Math.round(L / 9) + 1);
  for (let k = 0; k < nCol; k++) {
    const px = -L / 2 + 0.6 + k * (L - 1.2) / (nCol - 1);
    out.dark.push(new THREE.BoxGeometry(0.45, ry + 0.4 - y0, 0.45).translate(px, (ry + 0.4 + y0) / 2, D + 0.3).applyMatrix4(M)); // from the ground behind the seats up to the roof
    out.dark.push(new THREE.BoxGeometry(0.28, 0.55, rd * 0.94).rotateX(tilt).translate(px, ry - 0.42, rz).applyMatrix4(M));
  }
  out.dark.push(new THREE.BoxGeometry(L, 1.1, 0.12).translate(0, y0 + H + 1.1 + 0.55, D + 0.5).applyMatrix4(M)); // a low wall behind the top row
}
// Trees are photographs of real scanned trees (tools/trees), two views of each a quarter turn apart, stood up as two
// crossed cards. One sheet holds them all, so every tree in the world shares one material.
const SHEET = 4; // pictures across and down the sheet
let treeTex = null, shadeTex = null;
// how tall each kind stands in the game (metres, least and most) and how often it is picked; in the order of TREE_KINDS
const STAND = { fir_sapling_medium: [9, 14, 0.12], island_tree_01: [8, 13, 0.22], island_tree_02: [6, 9, 0.1], island_tree_03: [3.5, 5.5, 0.07], jacaranda_tree: [12, 19, 0.24], searsia_lucida: [2, 3.4, 0.07], tree_small_02: [7.5, 11.5, 0.18] };

// Where an advert wall stands in place of the plain steel barrier: in stretches of 96 m (one run of the advert picture),
// all along the start straight and on six stretches in ten elsewhere. s = 1 for the left side, -1 for the right.
export function advertStretches(T, { run, hasWall }) {
  const N = T.N, startN = Math.round(300 / T.ds), block = PANEL * BRANDS.length;
  const pit = (s, j) => T.pit && s === T.pit.side && pitAlong(T, j) >= 0; // the pit wall carries adverts along all its length
  return (s, j) => hasWall(s, j) && run(s, j) >= 1.2 && !(T.wallL && (s > 0 ? T.wallL : T.wallR)[j]) && (j < startN || j > N - startN || pit(s, j) || rnd(Math.floor(j * T.ds / block) * 2.3 + s) < 0.6);
}

// opts: run(s, j) = metres from the road's edge to the barrier on side s (1 left, -1 right) at
// lap sample j; hasWall(s, j); strip and canvasTex from world.js; groundAt(x, z) = the height of the open ground
export function dressTrack(scene, T, { run, hasWall, strip, canvasTex, groundAt }) {
  const N = T.N, HW = T.hw, W = Math.max(...HW), at = (j, d) => [T.x[j] + T.nx[j] * d, T.z[j] + T.nz[j] * d], lap = (a, b) => { const d = Math.abs(a - b); return Math.min(d, N - d); };

  // Is the point (x, z) clear of every stretch of road, barrier and run-off? Around its own stretch (lap samples within
  // `own` of j) only the far side of its own barrier is asked for; everywhere else, the far side of either barrier.
  const CELL = 30, cells = new Map(), key = (cx, cz) => cx * 100003 + cz;
  for (let i = 0; i < N; i++) { const k = key(Math.floor(T.x[i] / CELL), Math.floor(T.z[i] / CELL)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
  const far = Math.ceil((W + 50) / CELL);
  const PS = {}, inPit = (x, z, gap) => { const p = pitSpot(T, x, z, PS); return !!p && p.out < gap; }; // on the pit lane's ground, or within `gap` of it
  function free(x, z, j, s, own, gap) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = -far; a <= far; a++) for (let b = -far; b <= far; b++) {
      const list = cells.get(key(cx + a, cz + b)); if (!list) continue;
      for (const i of list) {
        const dx = x - T.x[i], dz = z - T.z[i], mine = lap(i, j) <= own, need = HW[i] + (mine ? run(s, i) : (dx * T.nx[i] + dz * T.nz[i] > 0 ? T.runL[i] : T.runR[i])) + gap; // the run-off on the side the point is on
        if (dx * dx + dz * dz < need * need) return false;
      }
    }
    return true;
  }

  // adverts along the foot of the barrier and a catch fence above them, wherever the barrier stands off the road
  const wallOn = (s, j) => hasWall(s, j) && run(s, j) >= 1.2, block = PANEL * BRANDS.length, advertOn = advertStretches(T, { run, hasWall });
  // (with the way these strips are wound, the side towards the road is the back face)
  const FACE = THREE.BackSide, plain = new THREE.MeshStandardMaterial({ color: 0x8f9499, roughness: 0.9, side: THREE.FrontSide });
  for (const s of [1, -1]) {
    const d = (j, more = 0) => s * (HW[j] + run(s, j) + 0.34 + more);
    const art = adverts(canvasTex, s < 0), board = new THREE.MeshStandardMaterial({ map: art, emissive: 0xffffff, emissiveMap: art, emissiveIntensity: 0.22, roughness: 0.6, side: FACE }); // a little of its own light, so a wall in shade can still be read
    // on the barrier's own line (the steel is not drawn along these stretches: world.js), with a flat top a foot deep
    // (the top is narrow enough that the picture wraps onto it as plain board colour, with none of the lettering)
    let prof = [{ d: j => d(j, -0.38), h: 0.0 }, { d: j => d(j, -0.38), h: 1.15 }, { d: j => d(j, -0.2), h: 1.15 }]; if (s < 0) prof.reverse();
    // the lettering is on the road's side only; from behind (across a hairpin, say) a wall is plain grey
    for (const m of strip(scene, T, prof, { on: j => advertOn(s, j), uTile: 1.15, vTile: block }, board, { receiveShadow: true, name: 'adverts' })) { const back = new THREE.Mesh(m.geometry, plain); back.name = 'adverts'; scene.add(back); }
    const mesh = new THREE.MeshStandardMaterial({ map: wire(canvasTex), color: T.scene ? 0x3a3e44 : 0xd6dade, roughness: T.scene ? 0.8 : 0.5, metalness: T.scene ? 0.3 : 0.6, transparent: true, opacity: T.scene ? 0.6 : 1, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }); // fainter on real circuits (a full-strength mesh shimmers at a distance); one pass: three.js draws a see-through two-sided material twice otherwise, marking it changed each time (its shader settings worked out again, every frame)
    prof = [{ d: j => d(j, 0.02), h: 1.17 }, { d: j => d(j, 0.02), h: 3.5 }, { d: j => d(j, -0.55), h: 4.25 }]; if (s < 0) prof.reverse();
    strip(scene, T, prof, { on: j => wallOn(s, j), uTile: 0.3, vTile: 0.3 }, mesh, { name: 'fence', renderOrder: 2 });
  }
  { // fence posts every 4 m, leaning in over the road at the top like the fence
    const step = Math.max(1, Math.round(4 / T.ds)), geo = mergeGeometries([new THREE.BoxGeometry(0.09, 3.5, 0.09).translate(0, 1.75, 0), new THREE.BoxGeometry(0.09, 0.95, 0.09).rotateZ(0.63).translate(-0.29, 3.86, 0)]);
    const posts = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x9ea4a9, metalness: 0.9, roughness: 0.5 }), Math.ceil(N / step) * 2), M = new THREE.Matrix4(); let q = 0;
    for (let j = 0; j < N; j += step) for (const s of [1, -1]) {
      if (!wallOn(s, j)) continue; const [x, z] = at(j, s * (HW[j] + run(s, j) + 0.4));
      M.makeRotationY(T.th[j] + (s > 0 ? 0 : Math.PI)); M.setPosition(x, T.y[j], z); posts.setMatrixAt(q++, M);
    }
    posts.count = q; posts.name = 'fence-posts'; scene.add(posts);
  }

  // grandstands: along the start straight on both sides, and here and there round the lap where there is room
  const stands = [], body = [], seats = [], roofs = [], LOOK = !!(T.side && T.side.full), fresh = { steps: [], people: [], banners: [], roofs, dark: [] }; // T.side: the newer look is asked for (track.js planSides)
  {
    const E = new THREE.Euler(), M = new THREE.Matrix4(), startN = Math.round(260 / T.ds), gapN = Math.round(52 / T.ds);
    // one stand: L long, D deep, the top row H up, in the frame M (x along its front, z away from the road, front edge at z = 0)
    const build = (M, L, D, H, seed, open) => {
      const side = new THREE.Shape(); side.moveTo(0, -8); side.lineTo(0, 1.3); side.lineTo(D, H + 1.3); side.lineTo(D + 0.6, H + 1.3); side.lineTo(D + 0.6, -8); side.closePath();
      // the shape is drawn in (z, y) and pushed out along x; turned so its length runs along the road
      body.push(new THREE.ExtrudeGeometry(side, { depth: L, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(L / 2, 0, 0).applyMatrix4(M));
      if (LOOK) { newStand(L, D, H, M, seed, fresh, open); return; }
      const rake = Math.atan2(H, D), len = Math.hypot(H, D), face = new THREE.PlaneGeometry(L - 0.6, len - 0.5, 1, 1), uv = face.attributes.uv;
      for (let v = 0; v < uv.count; v++) uv.setX(v, uv.getX(v) * L / 46); // the same size of person on every stand
      if (!open) seats.push(face.rotateX(-(Math.PI / 2 - rake)).rotateY(Math.PI).translate(0, 1.3 + H / 2 + 0.05, D / 2).applyMatrix4(M));
      if (!open) roofs.push(new THREE.BoxGeometry(L + 1.5, 0.25, D * 0.8).rotateX(-0.09).translate(0, H + 5.2, D * 0.62).applyMatrix4(M));
      for (const px of [-L / 2 + 1, 0, L / 2 - 1]) body.push(new THREE.BoxGeometry(0.3, 4.6, 0.3).translate(px, H + 3.2, D + 0.3).applyMatrix4(M));
    };
    for (let j = T.scene ? N : 0; j < N; j += gapN) for (const s of [1, -1]) { // made-up stands only where the real ones are not known
      const onStart = j < startN || j > N - startN, L = onStart ? 46 : 34 + Math.floor(rnd(j + s) * 3) * 6, D = 13, H = 8.2;
      if (!wallOn(s, j) || (!onStart && rnd(j * 3.1 + s) > 0.3) || Math.abs(T.k[j]) > 0.012) continue;
      const d0 = HW[j] + run(s, j) + 3.2, ok = [[-L / 2, 0], [L / 2, 0], [-L / 2, D], [L / 2, D], [0, D / 2], [-L / 2, D / 2], [L / 2, D / 2]].every(([a, b]) => {
        const c = Math.cos(T.th[j]), sn = Math.sin(T.th[j]), [x, z] = at(j, s * (d0 + b)); return !inPit(x + a * sn, z + a * c, 4) && free(x + a * sn, z + a * c, j, s, Math.round((L / 2 + 30) / T.ds), 2.5); });
      if (!ok) continue;
      // local frame: x along the road, z away from it, the front edge at z = 0
      const [x, z] = at(j, s * d0); M.makeRotationFromEuler(E.set(0, T.th[j] + (s > 0 ? Math.PI / 2 : -Math.PI / 2), 0)).setPosition(x, T.y[j], z);
      build(M, L, D, H, j * 0.37 + s);
      stands.push({ x: x + T.nx[j] * s * D / 2, z: z + T.nz[j] * s * D / 2, r: L / 2 + 5, j, s, L });
    }
    // the real grandstands (realscene.js): each one built as a stand inside its own outline, its front towards the road
    if (T.scene) for (const r of standRects(T, T.scene)) {
      const y = groundAt(r.fx, r.fz); if (!(y > -1e8)) continue;
      if ((T.sides?.hideStands || []).some(([x, z, R]) => (r.cx - x) ** 2 + (r.cz - z) ** 2 < R * R)) continue; // the map has a stand the traced photo does not show
      M.makeRotationFromEuler(E.set(0, r.a, 0)).setPosition(r.fx, y + 0.2, r.fz);
      build(M, r.L, r.D, r.H, r.fx * 0.013 + r.fz * 0.007, (T.sides?.openStands || []).some(([x, z, R]) => (r.cx - x) ** 2 + (r.cz - z) ** 2 < R * R)); // stands a traced photo shows without a roof
      stands.push({ x: r.cx, z: r.cz, r: Math.hypot(r.L, r.D) / 2 + 3, L: r.L });
    }
    const add = (list, mat, cast) => { if (!list.length) return; const m = new THREE.Mesh(mergeGeometries(list.map(g => g.index ? g.toNonIndexed() : g)), mat); m.castShadow = cast; m.receiveShadow = true; m.name = 'stand'; scene.add(m); };
    add(body, new THREE.MeshStandardMaterial({ color: LOOK ? 0x565b62 : 0x6f747a, roughness: 0.9 }), true);
    if (LOOK) {
      add(fresh.steps, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), true);
      add(fresh.people, new THREE.MeshStandardMaterial({ map: people(canvasTex), alphaTest: 0.4, roughness: 1, side: THREE.DoubleSide }), false);
      add(fresh.dark, new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.7, metalness: 0.3 }), true);
      add(fresh.banners, new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide, map: canvasTex(1024, 72, (x, w, h) => { x.fillStyle = '#141a2e'; x.fillRect(0, 0, w, h); x.fillStyle = '#c8202b'; x.fillRect(0, h - 9, w, 9); x.fillStyle = '#f4f3ef'; x.font = 'italic 800 44px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('BROWSER GP', w / 4, h / 2 - 3); x.fillText((T.name || 'GRAND PRIX').toUpperCase(), 3 * w / 4, h / 2 - 3, w / 2 - 40); }) }), false);
    }
    add(seats, new THREE.MeshStandardMaterial({ map: crowd(canvasTex), roughness: 0.95 }), false);
    add(roofs, new THREE.MeshStandardMaterial({ color: T.scene ? 0x93a4b2 : 0xe9ecef, roughness: T.scene ? 0.45 : 0.7 }), true); // real circuits: grey-blue clear roof sheets (Monza)
  }

  // bridges, screens, marshal posts and the buildings further back (buildings.js); the trees keep off them too
  for (const b of addBuildings(scene, T, { run, hasWall, canvasTex, groundAt, free, inPit, stands })) stands.push(b);
  // the real buildings, grandstands, ground, roads and woods round the circuit, where the map gives them
  const real = T.scene ? realScene(scene, T, T.scene, { open: (x, z, gap) => !inPit(x, z, gap) && free(x, z, 0, 1, -1, gap), groundAt }) : null;
  if (real) for (const t of real.taken) stands.push(t);

  // trees behind the barriers, in clumps, kept clear of every road, stand and building; one mesh for each 400 m or so of lap
  {
    if (!treeTex) { treeTex = new THREE.TextureLoader().load('/assets/trees.webp'); treeTex.colorSpace = THREE.SRGBColorSpace; treeTex.anisotropy = 4; treeTex.userData.shared = true; }
    if (!shadeTex) { shadeTex = canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2); g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(0.6, 'rgba(0,0,0,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.clearRect(0, 0, w, w); x.fillStyle = g; x.fillRect(0, 0, w, w); }); shadeTex.userData.shared = true; }
    const mat = new THREE.MeshStandardMaterial({ map: treeTex, vertexColors: true, alphaTest: 0.42, roughness: 1 }); // one-sided: each card is drawn twice, once facing each way, so both faces are lit alike
    const shade = new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const pick = seed => { let r = rnd(seed) * TREE_KINDS.reduce((a, k) => a + STAND[k.name][2], 0); for (let k = 0; k < TREE_KINDS.length; k++) if ((r -= STAND[TREE_KINDS[k].name][2]) < 0) return k; return 0; };
    const want = 3000, tries = want * 1.7 / N, CH = Math.max(40, Math.round(400 / T.ds)), groups = new Map();
    // one tree of kind `kind` at x, z, `tall` metres high, in the mesh of group g
    const plant = (x, z, seed, kind, sc, wide, g) => {
      const K = TREE_KINDS[kind];
        const y = groundAt(x, z) - 0.02 * K.h * sc - 0.15; if (!(y > -1e8)) return;
        if (!groups.has(g)) groups.set(g, { pos: [], uv: [], col: [], nor: [], idx: [], spos: [], suv: [], sidx: [] });
        // (the pictures are of trees in even white light, and the game's sun is three times as strong: hence the dark tint)
        const L = groups.get(g), turn = rnd(seed + 0.4) * 6.283, tint = 0.46 + rnd(seed + 0.9) * 0.2, cr = tint * (0.9 + rnd(seed + 0.1) * 0.14), cb = tint * (0.78 + rnd(seed + 0.6) * 0.14), hw = K.w * wide / 2, hh = K.h * sc;
        // two cards through the trunk, a quarter turn apart, each with its own view of the tree; lit as if facing the
        // sky, so a tree is the same brightness from every side, and coloured a little differently from its neighbours
        for (let v = 0; v < 2; v++) {
          const a = turn + v * Math.PI / 2, cx = Math.cos(a) * hw, cz = Math.sin(a) * hw, tile = kind * 2 + v, u0 = (tile % SHEET) / SHEET, v0 = 1 - (Math.floor(tile / SHEET) + 1) / SHEET, b = L.pos.length / 3;
          L.pos.push(x - cx, y, z - cz, x + cx, y, z + cz, x + cx, y + hh, z + cz, x - cx, y + hh, z - cz);
          L.uv.push(u0, v0, u0 + 1 / SHEET, v0, u0 + 1 / SHEET, v0 + 1 / SHEET, u0, v0 + 1 / SHEET);
          for (let q = 0; q < 4; q++) { L.col.push(cr, tint, cb); L.nor.push(0, 1, 0); }
          L.idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2);
        }
        // traced circuits: a third card lying flat in the crown (the crown half of the picture), so from above a tree is a crown, not two thin lines
        if (T.sides) { const tile = kind * 2, u0 = (tile % SHEET) / SHEET, v0 = 1 - (Math.floor(tile / SHEET) + 1) / SHEET, vm = v0 + 0.45 / SHEET, r = hw * 0.6, cy = y + hh * 0.66, c = Math.cos(turn + 0.8) * r, s2 = Math.sin(turn + 0.8) * r, b = L.pos.length / 3;
          L.pos.push(x - c + s2, cy, z - s2 - c, x + c + s2, cy, z + s2 - c, x + c - s2, cy, z + s2 + c, x - c - s2, cy, z - s2 + c);
          L.uv.push(u0, vm, u0 + 1 / SHEET, vm, u0 + 1 / SHEET, v0 + 1 / SHEET, u0, v0 + 1 / SHEET);
          for (let q = 0; q < 4; q++) { L.col.push(cr * 0.9, tint * 0.9, cb * 0.9); L.nor.push(0, 1, 0); }
          L.idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2); }
        // the dark patch of ground under its crown
        { const r = hw * 0.95, b = L.spos.length / 3, gy = y + 0.02 * K.h * sc + 0.22; L.spos.push(x - r, gy, z - r, x + r, gy, z - r, x + r, gy, z + r, x - r, gy, z + r); L.suv.push(0, 0, 1, 0, 1, 1, 0, 1); L.sidx.push(b, b + 2, b + 1, b, b + 3, b + 2); }
    };
    const size = seed => { const kind = pick(seed + 0.33), K = TREE_KINDS[kind], [lo, hi] = STAND[K.name], tall = lo + (hi - lo) * rnd(seed + 0.7), sc = tall / (K.h * 0.95); return [kind, sc, sc * (0.9 + rnd(seed + 0.2) * 0.25)]; };
    if (real) {
      // the woods the map gives, one tree at each point realscene.js found inside them; grouped by 200 m squares
      for (const t of real.trees) {
        const [kind, sc, wide] = size(t.seed), reach = TREE_KINDS[kind].w * wide / 2 + 0.6;
        if (stands.some(b => (t.x - b.x) ** 2 + (t.z - b.z) ** 2 < (b.r + reach) ** 2)) continue;
        plant(t.x, t.z, t.seed, kind, sc, wide, Math.floor(t.x / 200) * 1000 + Math.floor(t.z / 200));
      }
    } else for (let j = 0; j < N; j += 2) for (const s of [1, -1]) {
      const n = Math.floor(tries * (0.4 + 1.2 * rnd(Math.floor(j / 40) * 1.7 + s * 0.3)) + rnd(j * 0.77 + s)); // clumps: some 80 m stretches are thick, some thin
      for (let k = 0; k < n; k++) {
        const seed = j * 13.7 + s * 3.3 + k * 101.9, [kind, sc, wide] = size(seed), K = TREE_KINDS[kind];
        const reach = K.w * wide / 2 + 0.6; // half the crown's width, and a little: no bough hangs over a barrier
        const d = HW[j] + run(s, j) + reach + 1 + rnd(seed) * rnd(seed + 0.5) * 70, [x, z] = at(j, s * d);
        if (inPit(x, z, reach) || !free(x, z, j, s, 12, reach) || stands.some(t => (x - t.x) ** 2 + (z - t.z) ** 2 < t.r * t.r)) continue;
        plant(x, z, seed, kind, sc, wide, Math.floor(j / CH));
      }
    }
    for (const L of groups.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(L.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(L.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(L.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(L.col, 3)); g.setIndex(L.idx);
      const m = new THREE.Mesh(g, mat); m.castShadow = true; m.name = 'trees'; m.userData.trees = L.pos.length / 24; scene.add(m);
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(L.spos, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(L.suv, 2)); sg.setIndex(L.sidx);
      const sm = new THREE.Mesh(sg, shade); sm.name = 'tree-shade'; sm.renderOrder = 1; scene.add(sm);
    }
  }
}
