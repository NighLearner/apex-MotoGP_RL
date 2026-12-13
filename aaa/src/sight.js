// Can a trackside camera see a car? A map of the ground round the circuit in 2 m squares, each holding the height of the
// tallest thing standing in it (stands, buildings, fences, walls, barriers, boards, trees, hills), made once per circuit.
// A sight line is walked across the map in 1 m steps and is blocked where something stands above it. Testing lines
// against the scenery's 225,000 triangles one by one took up to a second for the camera to pick a spot.
import * as THREE from 'three';

const CELL = 2, MARGIN = 300, MAX_CELLS = 2.5e6;

export function sightMap(scene, test) {
  const box = new THREE.Box3(), list = scene.children.filter(o => (o.isMesh || o.isInstancedMesh) && test(o));
  for (const o of list) { o.updateWorldMatrix(true, false); if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); }
  // the area: every blocker, but no further than MARGIN beyond the road (the far skyline is never in the way)
  const road = new THREE.Box3(); scene.traverse(o => { if (o.isMesh && o.name === 'road') { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); road.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); } });
  if (road.isEmpty()) for (const o of list) box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); else box.copy(road).expandByScalar(MARGIN);
  let cell = CELL; while (((box.max.x - box.min.x) / cell) * ((box.max.z - box.min.z) / cell) > MAX_CELLS) cell *= 1.5;
  const W = Math.ceil((box.max.x - box.min.x) / cell) + 1, H = Math.ceil((box.max.z - box.min.z) / cell) + 1, x0 = box.min.x, z0 = box.min.z;
  const top = new Float32Array(W * H).fill(-1e9);
  const put = (x, z, y) => { const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell); if (i < 0 || j < 0 || i >= W || j >= H) return; const k = j * W + i; if (y > top[k]) top[k] = y; };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Matrix4(), im = new THREE.Matrix4();
  const edge = (p, q) => { const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / (cell * 0.5))); for (let s = 0; s <= n; s++) { const t = s / n; put(p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t, p.y + (q.y - p.y) * t); } };
  const tri = () => {
    edge(a, b); edge(b, c); edge(c, a);
    // the inside, at each square's middle: the height of the triangle there
    const d = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z); if (Math.abs(d) < 0.5) return; // standing upright (a fence, a wall): its edges are enough
    const lo = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - x0) / cell)), hi = Math.min(W - 1, Math.floor((Math.max(a.x, b.x, c.x) - x0) / cell));
    const lz = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - z0) / cell)), hz = Math.min(H - 1, Math.floor((Math.max(a.z, b.z, c.z) - z0) / cell));
    for (let j = lz; j <= hz; j++) for (let i = lo; i <= hi; i++) {
      const px = x0 + (i + 0.5) * cell, pz = z0 + (j + 0.5) * cell, u = ((b.x - px) * (c.z - pz) - (c.x - px) * (b.z - pz)) / d, v = ((c.x - px) * (a.z - pz) - (a.x - px) * (c.z - pz)) / d, w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue; const y = u * a.y + v * b.y + w * c.y, k = j * W + i; if (y > top[k]) top[k] = y;
    }
  };
  for (const o of list) {
    const g = o.geometry, P = g.attributes.position, I = g.index, n = I ? I.count : P.count, copies = o.isInstancedMesh ? o.count : 1;
    for (let q = 0; q < copies; q++) {
      if (o.isInstancedMesh) { o.getMatrixAt(q, im); m.multiplyMatrices(o.matrixWorld, im); } else m.copy(o.matrixWorld);
      for (let k = 0; k + 2 < n; k += 3) {
        a.fromBufferAttribute(P, I ? I.getX(k) : k).applyMatrix4(m); b.fromBufferAttribute(P, I ? I.getX(k + 1) : k + 1).applyMatrix4(m); c.fromBufferAttribute(P, I ? I.getX(k + 2) : k + 2).applyMatrix4(m);
        tri();
      }
    }
  }
  return {
    cell,
    // the tallest thing within r metres of (x, z): a camera stands in open air only well above it
    tallest(x, z, r = 4) { let m = -1e9; const i0 = Math.floor((x - r - x0) / cell), i1 = Math.floor((x + r - x0) / cell), j0 = Math.floor((z - r - z0) / cell), j1 = Math.floor((z + r - z0) / cell);
      for (let j = Math.max(0, j0); j <= Math.min(H - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(W - 1, i1); i++) m = Math.max(m, top[j * W + i]); return m; },
    // from a camera spot {x, y, z} to a point: true when nothing stands above the line (the last 4 m, round the car, not tested)
    sees(s, x, y, z) {
      const L = Math.hypot(x - s.x, z - s.z), n = Math.floor(Math.max(0, L - 4) / 1);
      for (let q = 1; q <= n; q++) { const t = q / Math.max(L, 1e-6), px = s.x + (x - s.x) * t, pz = s.z + (z - s.z) * t, i = Math.floor((px - x0) / cell), j = Math.floor((pz - z0) / cell);
        if (i < 0 || j < 0 || i >= W || j >= H) continue; if (top[j * W + i] > s.y + (y - s.y) * t) return false; }
      return true;
    },
  };
}
