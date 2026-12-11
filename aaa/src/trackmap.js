// A circuit's 3D map, the way the F1 game shows a track before a race: dark ground, the town as plain white blocks at
// their real heights, faint red streets, dark water and parks, and the lap as a glowing red ribbon with a white core, seen
// at a tilt from a camera that turns slowly round it. The surroundings come from public/tracks/<id>.map.json (made by
// tools/tracks/map3d.py from OpenStreetMap); pts = the circuit file's points [x, z, height] in metres.
// trackMap(canvas, id, pts) resolves to false when there is no map file (the card then keeps its outline).
// o.lap: the lap drawn this many times wider (for small pictures). With o.still it draws once at the canvas's own pixel size, seen from the angle o.still, and frees the drawing context
// (tools/tracks/stills.mjs saves those pictures for every circuit card).
// It stops and frees its drawing context once the canvas leaves the page.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BG = 0x0b0e13;
const pairs = a => { const p = []; for (let i = 0; i < a.length; i += 2) p.push([a[i], a[i + 1]]); return p; };
const shape = p => new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)));
// a flat band along a line, w metres wide, at height y (closed: joined back to its start)
function band(p, w, y, closed) {
  const n = p.length, pos = [], idx = [];
  for (let i = 0; i < n; i++) {
    const a = p[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = p[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1]; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
    pos.push(p[i][0] - dz * w / 2, y, p[i][1] + dx * w / 2, p[i][0] + dz * w / 2, y, p[i][1] - dx * w / 2);
  }
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) { const j = (i + 1) % n; idx.push(2 * i, 2 * j, 2 * i + 1, 2 * i + 1, 2 * j, 2 * j + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}
const flatOf = (list, y) => { const gs = []; for (const a of list) { const g = new THREE.ShapeGeometry(shape(pairs(a))); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); gs.push(g); } return gs.length ? mergeGeometries(gs) : null; };

export async function trackMap(canvas, id, pts, o = {}) {
  const m = await fetch(`/tracks/${id}.map.json`).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!m || !canvas.isConnected) return false;
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, size = Math.max(x1 - x0, z1 - z0), k = Math.max(size, 1700) / 2000; // k: lines drawn wider on bigger circuits, so they read at card size
  const scene = new THREE.Scene(), world = new THREE.Group(); world.position.set(-cx, 0, -cz); const turn = new THREE.Group(); turn.add(world); scene.add(turn);
  scene.background = new THREE.Color(BG); scene.fog = new THREE.Fog(BG, size * 1.6, size * 2.7);
  const geos = [], add = (g, mat, order = 0) => { if (!g) return; geos.push(g); const o = new THREE.Mesh(g, mat); o.renderOrder = order; world.add(o); };
  add(new THREE.PlaneGeometry(size * 6, size * 6).rotateX(-Math.PI / 2).translate(cx, 0, cz), new THREE.MeshBasicMaterial({ color: 0x10141a }));
  const grid = new THREE.GridHelper(size * 6, 36, 0x6a2430, 0x4a1a22); grid.position.set(cx, 0.15, cz); world.add(grid); geos.push(grid.geometry); // faint red lines across the ground, as on the F1 game's map
  add(flatOf(m.g, 0.3), new THREE.MeshBasicMaterial({ color: 0x15211b }));
  add(flatOf(m.w, 0.5), new THREE.MeshBasicMaterial({ color: 0x0a1626 }));
  const roads = m.r.map(a => band(pairs(a.slice(1)), Math.max(a[0], 5) * 1.4 * k, 0.8, false)).concat(m.c.map(a => band(pairs(a), 6 * k, 0.8, false)));
  if (roads.length) add(mergeGeometries(roads), new THREE.MeshBasicMaterial({ color: 0x6e2632 }));
  const blocks = [];
  for (const a of m.b) { const g = new THREE.ExtrudeGeometry(shape(pairs(a.slice(1))), { depth: a[0], bevelEnabled: false }); g.rotateX(-Math.PI / 2); blocks.push(g.toNonIndexed ? g : g); }
  if (blocks.length) add(mergeGeometries(blocks.map(g => { g.deleteAttribute('uv'); return g; })), new THREE.MeshLambertMaterial({ color: 0xdde2e8 }));
  // the lap: a wide soft red glow, a brighter red band and a white core, drawn on top of the streets
  const lap = pts.map(p => [p[0], p[1]]), L = k * (o.lap || 1);
  add(band(lap, 70 * L, 2, true), new THREE.MeshBasicMaterial({ color: 0xff1e2d, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }), 1);
  add(band(lap, 32 * L, 2.2, true), new THREE.MeshBasicMaterial({ color: 0xff2a36, transparent: true, opacity: 0.85, depthWrite: false }), 2);
  add(band(lap, 13 * L, 2.4, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }), 3); // see-through like the red under it, or three.js would draw it first
  const s0 = lap[0], s1 = lap[3], ang = Math.atan2(s1[1] - s0[1], s1[0] - s0[0]); // the start line, across the lap
  const start = new THREE.Mesh(new THREE.PlaneGeometry(10 * k, 50 * k).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false })); start.position.set(s0[0], 2.6, s0[1]); start.rotation.y = -ang; start.renderOrder = 4; world.add(start); geos.push(start.geometry);
  scene.add(new THREE.HemisphereLight(0xcfd8e6, 0x1a1d24, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-1, 2, 0.8); scene.add(sun);
  const cam = new THREE.PerspectiveCamera(32, 1, size * 0.05, size * 6);
  let R; try { R = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: o.still != null }); } catch { return false; }
  R.outputColorSpace = THREE.SRGBColorSpace;
  // The camera's distance, worked out for the card's shape so the whole lap stays inside it at every angle it turns through:
  // the lap is drawn at 16 angles, and the distance scaled until its farthest point is FIT of the way to the edge.
  const FIT = 0.84, fits = new Map(), v = new THREE.Vector3(), fitPts = pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / 240)) === 0);
  const fitDist = aspect => {
    const key = aspect.toFixed(2); if (fits.has(key)) return fits.get(key);
    let d = size * 1.4;
    for (let it = 0; it < 4; it++) {
      cam.aspect = aspect; cam.position.set(0, d * 0.7, d * 0.72); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      let most = 0;
      for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, c = Math.cos(a), sn = Math.sin(a);
        for (const p of fitPts) { const x = p[0] - cx, z = p[1] - cz; v.set(x * c + z * sn, p[2] || 0, -x * sn + z * c).project(cam); most = Math.max(most, Math.abs(v.x), Math.abs(v.y)); } }
      d *= Math.max(0.5, Math.min(2, most / FIT));
    }
    fits.set(key, d); return d;
  };
  if (o.still != null) {
    cam.aspect = canvas.width / canvas.height; const d = fitDist(cam.aspect); cam.position.set(0, d * 0.7, d * 0.72); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
    turn.rotation.y = o.still; R.setSize(canvas.width, canvas.height, false); R.render(scene, cam);
    const url = canvas.toDataURL('image/png'); R.dispose(); R.forceContextLoss(); for (const g of geos) g.dispose(); return url;
  }
  let yaw = 0.4, last = 0, w = 0, h = 0;
  // The size is told by the browser when it changes (0 while the screen is hidden). Reading clientWidth every frame
  // instead made the browser lay out the whole page again in every frame of a race: 7% of a slow processor's time.
  const seen = new ResizeObserver(([e]) => { w = e.contentRect.width; h = e.contentRect.height; }); seen.observe(canvas);
  const frame = t => {
    if (!canvas.isConnected) { seen.disconnect(); R.dispose(); R.forceContextLoss(); for (const g of geos) g.dispose(); return; }
    requestAnimationFrame(frame);
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0; last = t; yaw += dt * 2 * Math.PI / 90;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio || 1); if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { R.setPixelRatio(dpr); R.setSize(w, h, false); }
    cam.aspect = w / h; const d = fitDist(cam.aspect); cam.position.set(0, d * 0.7, d * 0.72); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
    turn.rotation.y = yaw; R.render(scene, cam);
  };
  requestAnimationFrame(frame);
  return true;
}
