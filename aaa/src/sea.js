// The sea, from the map's coastline (T.scene.coast, tools/circuits/build.py): where the ground is carved away below it,
// one flat sheet of water over the whole area, and a low quay wall along the shore. The sea lies on the right of each
// coastline's direction in the map, which in the game's x, z is the side the normal (-dz, dx) points to.
//   level          the water's height; the quay stands about 1.5 m above it
//   depth(x, z)    signed distance to the coast, metres: positive at sea
//   carve(x, z, d, y) for a corner of the ground (height y) that is d metres clear of the road: null when it stays as it is, else { y, sd }
//   build(scene, { groundAt, open })   the water and the quay
import * as THREE from 'three';

const CELL = 50;
export function makeSea(T) {
  const ALL = T.scene && T.scene.coast; if (!ALL || !ALL.length) return null;
  // a short closed outline is a pier or an islet, too thin for the 12 m ground: it is built as a block (build), not as a shore
  const ring = l => l.length > 3 && Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]) < 0.5 && l.reduce((n, p, i) => i ? n + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0, 0) < 4000;
  const C = ALL.filter(l => !ring(l)), BLOCKS = ALL.filter(ring);
  if (!C.length) return null;
  const segs = [], grid = new Map(), key = (a, b) => a * 73856093 ^ b * 19349663;
  for (const line of C) for (let i = 0; i + 1 < line.length; i++) {
    const s = [line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]], id = segs.push(s) - 1, n = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / (CELL / 2)));
    for (let k = 0; k <= n; k++) { const kk = key(Math.floor((s[0] + (s[2] - s[0]) * k / n) / CELL), Math.floor((s[1] + (s[3] - s[1]) * k / n) / CELL)); let l = grid.get(kk); if (!l) grid.set(kk, l = []); if (l[l.length - 1] !== id) l.push(id); }
  }
  const depth = (x, z) => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); let best = 1e18, side = 0;
    for (let r = 0; r < 60 && (r - 1) * CELL < best; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
      const l = grid.get(key(cx + a, cz + b)); if (!l) continue;
      for (const id of l) {
        const [ax, az, bx, bz] = segs[id], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), px = ax + dx * t - x, pz = az + dz * t - z, d = px * px + pz * pz;
        if (d < best) { best = d; side = -dz * (x - ax) + dx * (z - az); }
      }
    }
    return best > 1e17 ? -1e4 : Math.sqrt(best) * (side > 0 ? 1 : -1);
  };
  // the water stands 1.5 m below the lowest part of the lap that lies near the shore (a quay is about that high); else 3 m below the lap
  let low = 1e9, any = 1e9; for (let i = 0; i < T.N; i++) { any = Math.min(any, T.y[i]); if (Math.abs(depth(T.x[i], T.z[i])) < 60) low = Math.min(low, T.y[i]); }
  const level = low < 1e8 ? low - 1.5 : any - 3;
  // The ground is a grid of 12 m cells, so its shore is a saw-tooth a few metres either side of the coast. A slope that is a
  // straight function of the distance to the coast crosses the water's height right at the coast whatever the grid: out to
  // sea each corner falls 1 m for every metre (to 8 m down), and inland it rises 0.6 m for every metre of the way in, never
  // higher than the land already was. Corners within 1.5 m of the road are left as they are (the road may run on the quay).
  const carve = (x, z, clear, y) => {
    if (clear < 1.5) return null; const sd = depth(x, z);
    if (sd > 0) return { y: level - Math.min(8, sd), sd };
    if (sd > -40) { const top = level - 0.6 * sd; if (y > top) return { y: top, sd }; }
    return null;
  };

  function build(scene, { groundAt, open }) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < T.N; i++) { x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]); z0 = Math.min(z0, T.z[i]); z1 = Math.max(z1, T.z[i]); }
    const W = 40000, water = new THREE.Mesh(new THREE.PlaneGeometry(W, W).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, level, (z0 + z1) / 2),
      new THREE.MeshStandardMaterial({ color: 0x1d6f9c, roughness: 0.16, metalness: 0.05, envMapIntensity: 1.1 }));
    water.name = 'sea'; water.renderOrder = 1; scene.add(water);
    const near = (x, z) => { for (let i = 0; i < T.N; i += 4) if (Math.abs(T.x[i] - x) < 700 && Math.abs(T.z[i] - z) < 700) return true; return false; }; // within reach of the lap
    // piers and islets: a block standing 1 m above the water, from the sea floor
    for (const r of BLOCKS) {
      const [cx, cz] = r.reduce((q, p) => [q[0] + p[0] / r.length, q[1] + p[1] / r.length], [0, 0]); if (!near(cx, cz) || !open(cx, cz, 0.5)) continue;
      const sh = new THREE.Shape(r.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, -z))), g = new THREE.ExtrudeGeometry(sh, { depth: 7, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, level - 6, 0);
      const m = new THREE.Mesh(g, [new THREE.MeshStandardMaterial({ color: 0xc4c1b8, roughness: 0.9 }), new THREE.MeshStandardMaterial({ color: 0x9c9a92, emissive: 0x3d3b36, roughness: 0.92 })]); m.name = 'pier'; m.receiveShadow = true; scene.add(m);
    }
    // the quay: a wall from the sea floor up to the land's edge, a point every 5 m along each shore within reach of the lap
    const pos = [], idx = [];
    for (const line of C) {
      let prev = -1;
      for (let i = 0; i + 1 < line.length; i++) {
        const [ax, az] = line[i], [bx, bz] = line[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 5)), lx = (az - bz) / L || 0, lz = (bx - ax) / L || 0; // lx, lz: towards the land
        for (let k = (i ? 1 : 0); k <= n; k++) {
          const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
          if (!near(x, z) || !open(x, z, 0.5)) { prev = -1; continue; }
          const top = Math.max(level + 1.0, Math.min(level + 14, groundAt(x + lx * 2, z + lz * 2)));
          const v = pos.length / 3; pos.push(x, level - 7, z, x, top, z);
          if (prev >= 0) idx.push(prev, prev + 1, v, v, prev + 1, v + 1);
          prev = v;
        }
      }
    }
    if (idx.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xb4b1a8, emissive: 0x55524b, roughness: 0.92, side: THREE.DoubleSide })); m.name = 'quay'; m.receiveShadow = true; scene.add(m);
    }
    console.info('sea at', level.toFixed(1), 'm,', idx.length / 3, 'quay triangles');
  }
  return { level, depth, carve, build };
}
