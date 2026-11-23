// What stands beside the road, built by code for any circuit: advert walls and catch fences along the barriers,
// grandstands with a crowd on the start straight and at the corners, and trees behind them. Nothing here is solid:
// the car only ever meets the barrier (torcsGround.js). Everything keeps clear of every stretch of road, also the
// other stretches that pass close by (see free()).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pitAlong, pitSpot } from './track.js';
import { addBuildings } from './buildings.js';

const rnd = n => { const s = Math.sin(n * 91.345 + 7.13) * 43758.5453; return s - Math.floor(s); };
const BRANDS = [['VORTEX OIL', '#0b3d91', '#ffd21a'], ['APEX GP', '#c1121f', '#ffffff'], ['NOVA TYRES', '#15171a', '#f4f1ec'], ['SOLAR', '#ff8a1e', '#15171a'], ['POLAR AIR', '#e9eef2', '#0d2a66'], ['HONKPOP', '#0f8a4b', '#ffffff'], ['KESTREL', '#5b2a86', '#ffffff'], ['APEX GP', '#f4f1ec', '#c1121f']];
const PANEL = 12; // metres of wall for one advert

// one long picture of adverts, drawn sideways: across the picture is up the wall, down the picture is along the road
function adverts(canvasTex, flip) {
  return canvasTex(128, 4096, (x, w, h) => {
    const ph = h / BRANDS.length;
    BRANDS.forEach(([txt, bg, fg], k) => {
      x.fillStyle = bg; x.fillRect(0, k * ph, w, ph);
      x.save(); x.translate(w / 2, (k + 0.5) * ph); x.scale(-1, 1); x.rotate(flip ? Math.PI / 2 : -Math.PI / 2); x.fillStyle = fg; x.font = 'italic 800 74px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(txt, 0, 4, ph * 0.9); x.restore();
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
// A tree painted as a picture: a trunk with boughs, and a few thousand leaf dabs laid dark first and light last, lit
// from the upper left. Each tree in the world is three of these pictures crossed, which reads as a full tree from a
// moving car and costs twelve triangles.
function paintTree(x, seed) {
  {
    const R = n => rnd(seed * 57.3 + n), lean = (R(1) - 0.5) * 30;
    x.strokeStyle = '#3b2c20'; x.lineCap = 'round';
    x.lineWidth = 20; x.beginPath(); x.moveTo(256, 512); x.quadraticCurveTo(256 + lean * 0.3, 400, 256 + lean, 250); x.stroke();
    for (let k = 0; k < 5; k++) { x.lineWidth = 8 - k; x.beginPath(); x.moveTo(256 + lean * 0.6, 360 - k * 22); x.lineTo(256 + lean + (R(k + 2) - 0.5) * 300, 250 - R(k + 9) * 110); x.stroke(); }
    // the crown: several overlapping clumps
    const clumps = [[256 + lean, 190, 150, 120]]; for (let k = 0; k < 7; k++) clumps.push([256 + lean + (R(k + 20) - 0.5) * 290, 130 + R(k + 30) * 190, 70 + R(k + 40) * 60, 55 + R(k + 50) * 50]);
    const dabs = [];
    for (let n = 0; n < 3400; n++) {
      const c = clumps[Math.floor(R(n * 3 + 100) * clumps.length)], a = R(n * 3 + 101) * 6.283, r = Math.sqrt(R(n * 3 + 102)), px = c[0] + Math.cos(a) * r * c[2], py = c[1] + Math.sin(a) * r * c[3];
      // light from the upper left; the underside of each clump and of the whole crown is darker
      const lit = 0.5 - 0.5 * (Math.sin(a) * r) * 0.9 - (px - 256) / 520 - (py - 200) / 420 + (R(n + 7000) - 0.5) * 0.5;
      dabs.push([px, py, lit, a]);
    }
    dabs.sort((p, q) => p[2] - q[2]);
    for (const [px, py, lit, a] of dabs) {
      const k = THREE.MathUtils.clamp(lit, 0, 1), hue = 92 + R(px + py) * 26 - k * 14;
      x.fillStyle = `hsl(${hue}, ${30 + k * 16}%, ${7 + k * 23}%)`; x.beginPath(); x.ellipse(px, py, 7 + R(px) * 8, 4 + R(py) * 4, a, 0, 7); x.fill();
    }
  }
}
// four different trees on one sheet, so every tree in the world shares one material
function treeSheet(canvasTex) {
  const t = canvasTex(1024, 1024, x => { x.clearRect(0, 0, 1024, 1024); for (let k = 0; k < 4; k++) { x.save(); x.translate((k % 2) * 512, Math.floor(k / 2) * 512); x.beginPath(); x.rect(0, 0, 512, 512); x.clip(); paintTree(x, k + 1); x.restore(); } });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
// three upright cards crossed through the trunk, 10 m tall, standing on y = 0
const CARDS = mergeGeometries([0, 1, 2].map(k => new THREE.PlaneGeometry(10, 10).translate(0, 5, 0).rotateY(k * Math.PI / 3 + 0.2).toNonIndexed()));

// Where an advert wall stands in place of the plain steel barrier: in stretches of 96 m (one run of the advert picture),
// all along the start straight and on six stretches in ten elsewhere. s = 1 for the left side, -1 for the right.
export function advertStretches(T, { run, hasWall }) {
  const N = T.N, startN = Math.round(300 / T.ds), block = PANEL * BRANDS.length;
  const pit = (s, j) => T.pit && s === T.pit.side && pitAlong(T, j) >= 0; // the pit wall carries adverts along all its length
  return (s, j) => hasWall(s, j) && run(s, j) >= 1.2 && (j < startN || j > N - startN || pit(s, j) || rnd(Math.floor(j * T.ds / block) * 2.3 + s) < 0.6);
}

// opts: W = half the road's width; run(s, j) = metres from the road's edge to the barrier on side s (1 left, -1 right) at
// lap sample j; hasWall(s, j); strip and canvasTex from world.js; groundAt(x, z) = the height of the open ground
export function dressTrack(scene, T, { W, run, hasWall, strip, canvasTex, groundAt }) {
  const N = T.N, at = (j, d) => [T.x[j] + T.nx[j] * d, T.z[j] + T.nz[j] * d], lap = (a, b) => { const d = Math.abs(a - b); return Math.min(d, N - d); };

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
        const dx = x - T.x[i], dz = z - T.z[i], mine = lap(i, j) <= own, need = W + (mine ? run(s, i) : Math.max(T.runL[i], T.runR[i])) + gap;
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
    const d = (j, more = 0) => s * (W + run(s, j) + 0.34 + more);
    const art = adverts(canvasTex, s < 0), board = new THREE.MeshStandardMaterial({ map: art, emissive: 0xffffff, emissiveMap: art, emissiveIntensity: 0.22, roughness: 0.6, side: FACE }); // a little of its own light, so a wall in shade can still be read
    // on the barrier's own line (the steel is not drawn along these stretches: world.js), with a flat top a foot deep
    // (the top is narrow enough that the picture wraps onto it as plain board colour, with none of the lettering)
    let prof = [{ d: j => d(j, -0.38), h: 0.0 }, { d: j => d(j, -0.38), h: 1.15 }, { d: j => d(j, -0.2), h: 1.15 }]; if (s < 0) prof.reverse();
    // the lettering is on the road's side only; from behind (across a hairpin, say) a wall is plain grey
    for (const m of strip(scene, T, prof, { on: j => advertOn(s, j), uTile: 1.15, vTile: block }, board, { receiveShadow: true, name: 'adverts' })) { const back = new THREE.Mesh(m.geometry, plain); back.name = 'adverts'; scene.add(back); }
    const mesh = new THREE.MeshStandardMaterial({ map: wire(canvasTex), color: 0xd6dade, roughness: 0.5, metalness: 0.6, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    prof = [{ d: j => d(j, 0.02), h: 1.17 }, { d: j => d(j, 0.02), h: 3.5 }, { d: j => d(j, -0.55), h: 4.25 }]; if (s < 0) prof.reverse();
    strip(scene, T, prof, { on: j => wallOn(s, j), uTile: 0.3, vTile: 0.3 }, mesh, { name: 'fence', renderOrder: 2 });
  }
  { // fence posts every 4 m, leaning in over the road at the top like the fence
    const step = Math.max(1, Math.round(4 / T.ds)), geo = mergeGeometries([new THREE.BoxGeometry(0.09, 3.5, 0.09).translate(0, 1.75, 0), new THREE.BoxGeometry(0.09, 0.95, 0.09).rotateZ(0.63).translate(-0.29, 3.86, 0)]);
    const posts = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x9ea4a9, metalness: 0.9, roughness: 0.5 }), Math.ceil(N / step) * 2), M = new THREE.Matrix4(); let q = 0;
    for (let j = 0; j < N; j += step) for (const s of [1, -1]) {
      if (!wallOn(s, j)) continue; const [x, z] = at(j, s * (W + run(s, j) + 0.4));
      M.makeRotationY(T.th[j] + (s > 0 ? 0 : Math.PI)); M.setPosition(x, T.y[j], z); posts.setMatrixAt(q++, M);
    }
    posts.count = q; posts.name = 'fence-posts'; scene.add(posts);
  }

  // grandstands: along the start straight on both sides, and here and there round the lap where there is room
  const stands = [], body = [], seats = [], roofs = [];
  {
    const E = new THREE.Euler(), M = new THREE.Matrix4(), startN = Math.round(260 / T.ds), gapN = Math.round(52 / T.ds);
    for (let j = 0; j < N; j += gapN) for (const s of [1, -1]) {
      const onStart = j < startN || j > N - startN, L = onStart ? 46 : 34 + Math.floor(rnd(j + s) * 3) * 6, D = 13, H = 8.2;
      if (!wallOn(s, j) || (!onStart && rnd(j * 3.1 + s) > 0.3) || Math.abs(T.k[j]) > 0.012) continue;
      const d0 = W + run(s, j) + 3.2, ok = [[-L / 2, 0], [L / 2, 0], [-L / 2, D], [L / 2, D], [0, D / 2], [-L / 2, D / 2], [L / 2, D / 2]].every(([a, b]) => {
        const c = Math.cos(T.th[j]), sn = Math.sin(T.th[j]), [x, z] = at(j, s * (d0 + b)); return !inPit(x + a * sn, z + a * c, 4) && free(x + a * sn, z + a * c, j, s, Math.round((L / 2 + 30) / T.ds), 2.5); });
      if (!ok) continue;
      // local frame: x along the road, z away from it, the front edge at z = 0
      const [x, z] = at(j, s * d0); M.makeRotationFromEuler(E.set(0, T.th[j] + (s > 0 ? Math.PI / 2 : -Math.PI / 2), 0)).setPosition(x, T.y[j], z);
      const side = new THREE.Shape(); side.moveTo(0, -8); side.lineTo(0, 1.3); side.lineTo(D, H + 1.3); side.lineTo(D + 0.6, H + 1.3); side.lineTo(D + 0.6, -8); side.closePath();
      // the shape is drawn in (z, y) and pushed out along x; turned so its length runs along the road
      body.push(new THREE.ExtrudeGeometry(side, { depth: L, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(L / 2, 0, 0).applyMatrix4(M));
      const rake = Math.atan2(H, D), len = Math.hypot(H, D), face = new THREE.PlaneGeometry(L - 0.6, len - 0.5, 1, 1), uv = face.attributes.uv;
      for (let v = 0; v < uv.count; v++) uv.setX(v, uv.getX(v) * L / 46); // the same size of person on every stand
      seats.push(face.rotateX(-(Math.PI / 2 - rake)).rotateY(Math.PI).translate(0, 1.3 + H / 2 + 0.05, D / 2).applyMatrix4(M));
      roofs.push(new THREE.BoxGeometry(L + 1.5, 0.25, D * 0.8).rotateX(-0.09).translate(0, H + 5.2, D * 0.62).applyMatrix4(M));
      for (const px of [-L / 2 + 1, 0, L / 2 - 1]) body.push(new THREE.BoxGeometry(0.3, 4.6, 0.3).translate(px, H + 3.2, D + 0.3).applyMatrix4(M));
      stands.push({ x: x + T.nx[j] * s * D / 2, z: z + T.nz[j] * s * D / 2, r: L / 2 + 5, j, s, L });
    }
    const add = (list, mat, cast) => { if (!list.length) return; const m = new THREE.Mesh(mergeGeometries(list.map(g => g.index ? g.toNonIndexed() : g)), mat); m.castShadow = cast; m.receiveShadow = true; m.name = 'stand'; scene.add(m); };
    add(body, new THREE.MeshStandardMaterial({ color: 0x6f747a, roughness: 0.9 }), true);
    add(seats, new THREE.MeshStandardMaterial({ map: crowd(canvasTex), roughness: 0.95 }), false);
    add(roofs, new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.7 }), true);
  }

  // bridges, screens, marshal posts and the buildings further back (buildings.js); the trees keep off them too
  for (const b of addBuildings(scene, T, { W, run, hasWall, canvasTex, groundAt, free, inPit, stands })) stands.push(b);

  // trees behind the barriers, in clumps, kept clear of every road and stand; one mesh for each 300 m or so of lap
  {
    const mat = new THREE.MeshStandardMaterial({ map: treeSheet(canvasTex), vertexColors: true, alphaTest: 0.4, roughness: 1, side: THREE.DoubleSide });
    const want = 3000, tries = want * 1.7 / N, CH = Math.max(40, Math.round(400 / T.ds)), groups = new Map(), cp = CARDS.attributes.position, cu = CARDS.attributes.uv;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), Sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
    for (let j = 0; j < N; j += 2) for (const s of [1, -1]) {
      const n = Math.floor(tries * (0.4 + 1.2 * rnd(Math.floor(j / 40) * 1.7 + s * 0.3)) + rnd(j * 0.77 + s)); // clumps: some 80 m stretches are thick, some thin
      for (let k = 0; k < n; k++) {
        const seed = j * 13.7 + s * 3.3 + k * 101.9, size = 0.9 + rnd(seed + 0.7) * 0.9, wide = 0.85 + rnd(seed + 0.2) * 0.35, tint = 0.8 + rnd(seed + 0.9) * 0.4;
        const reach = 1.5 + 4.4 * size * wide; // half the width of the crown, and a little: no bough hangs over a barrier
        const d = W + run(s, j) + reach + 1 + rnd(seed) * rnd(seed + 0.5) * 70, [x, z] = at(j, s * d);
        if (inPit(x, z, reach) || !free(x, z, j, s, 12, reach) || stands.some(t => (x - t.x) ** 2 + (z - t.z) ** 2 < t.r * t.r)) continue;
        const y = groundAt(x, z); if (!(y > -1e8)) continue;
        M.compose(P.set(x, y - 0.3, z), Q.setFromAxisAngle(up, rnd(seed + 0.4) * 6.283), Sc.set(size * wide, size, size * wide));
        // the tree's 18 corners go straight into the list for its stretch of lap: lit as if facing the sky, so a tree
        // is the same brightness from every side, and coloured a little differently from its neighbours
        const g = Math.floor(j / CH), kind = Math.floor(rnd(seed + 0.33) * 4), u0 = (kind % 2) / 2, v0 = 0.5 - Math.floor(kind / 2) / 2; if (!groups.has(g)) groups.set(g, { pos: [], uv: [], col: [], nor: [] });
        const L = groups.get(g), cr = tint * (0.9 + rnd(seed + 0.1) * 0.35), cb = tint * (0.8 + rnd(seed + 0.6) * 0.3);
        for (let q = 0; q < cp.count; q++) { v.fromBufferAttribute(cp, q).applyMatrix4(M); L.pos.push(v.x, v.y, v.z); L.uv.push(u0 + cu.getX(q) * 0.5, v0 + cu.getY(q) * 0.5); L.col.push(cr, tint, cb); L.nor.push(0, 1, 0); }
      }
    }
    for (const L of groups.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(L.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(L.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(L.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(L.col, 3));
      const m = new THREE.Mesh(g, mat); m.castShadow = true; m.name = 'trees'; m.userData.trees = L.pos.length / 54; scene.add(m);
    }
  }
}
