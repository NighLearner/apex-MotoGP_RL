// A tunnel: circuit files list covered stretches in metres along the lap (Monaco's runs under the hotel). This draws the
// roof and walls, a row of lamps along the roof, a warm strip along the top of each wall that lights the wall below it,
// pools of light on the road under the lamps, and a portal (a lintel and two piers) at each end.
// The roof faces down only, so a camera above it still sees the car; it casts a shadow, which darkens the road inside.
import * as THREE from 'three';

export const TUNNEL_H = 6.0;
const LAMP_EVERY = 6, LAMP_ROW = 3.4, PORTAL_DEPTH = 1.4, PORTAL_RISE = 2.8, PORTAL_PIER = 4.5;
const HOT = (r, g, b) => new THREE.Color(r, g, b); // brighter than 1: the glow pass picks these up

export function dressTunnel(scene, T, { edge, strip, canvasTex }) {
  const N = T.N, TH = TUNNEL_H, inT = j => T.tunnel[j] === 1;
  const rnd = (() => { let s = 12345; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

  // 6 m x 6 m of wall: x runs up the wall, y along the road
  const wallTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#7a7c80'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 100 + rnd() * 50 | 0; g.fillStyle = `rgba(${v},${v},${v + 4},0.3)`; g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 12, 2 + rnd() * 10); }
    for (let i = 0; i < 40; i++) { const x = rnd() * w * 0.7, len = 40 + rnd() * 200; const k = g.createLinearGradient(x, 0, x + len, 0); k.addColorStop(0, 'rgba(25,22,18,0.28)'); k.addColorStop(1, 'rgba(25,22,18,0)'); g.fillStyle = k; g.fillRect(x, rnd() * h, len, 3 + rnd() * 6); } // damp streaks running down
    let k = g.createLinearGradient(0, 0, w * 0.2, 0); k.addColorStop(0, 'rgba(15,13,10,0.65)'); k.addColorStop(1, 'rgba(15,13,10,0)'); g.fillStyle = k; g.fillRect(0, 0, w * 0.2, h); // road grime at the foot of the wall
    g.fillStyle = 'rgba(232,232,226,0.8)'; g.fillRect(w * 0.34, 0, 6, h); g.fillStyle = 'rgba(20,20,22,0.55)'; g.fillRect(w * 0.34 - 10, 0, 10, h); // a pale reflective line at about 2 m
    k = g.createLinearGradient(w * 0.82, 0, w, 0); k.addColorStop(0, 'rgba(10,10,12,0)'); k.addColorStop(1, 'rgba(10,10,12,0.55)'); g.fillStyle = k; g.fillRect(w * 0.82, 0, w * 0.18, h); // the recess under the roof
    g.fillStyle = 'rgba(22,22,25,0.7)'; for (const y of [0, h / 2]) g.fillRect(0, y - 2, w, 4); // a joint every 3 m
    g.fillStyle = 'rgba(40,40,44,0.8)'; for (const y of [0, h / 2]) for (let x = 40; x < w; x += 90) { g.beginPath(); g.arc(x, y + 9, 3, 0, 6.3); g.fill(); }
  });
  const roofTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#4d4f54'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1200; i++) { const v = 60 + rnd() * 40 | 0; g.fillStyle = `rgba(${v},${v},${v + 4},0.3)`; g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 9, 2 + rnd() * 7); }
    g.fillStyle = 'rgba(15,15,18,0.7)'; g.fillRect(0, 0, w, 5); g.fillRect(0, h / 2 - 2, w, 4); // a rib every 3 m
  });
  const gradient = canvasTex(64, 8, (g, w, h) => { const k = g.createLinearGradient(0, 0, w, 0); k.addColorStop(0, '#000'); k.addColorStop(0.6, '#2a2a2a'); k.addColorStop(1, '#fff'); g.fillStyle = k; g.fillRect(0, 0, w, h); }, false);
  const pool = canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (const x of [0.25, 0.75]) { g.save(); g.translate(w * x, h / 2); g.scale(0.5, 1.9); const k = g.createRadialGradient(0, 0, 0, 0, 0, w * 0.5); k.addColorStop(0, '#fff'); k.addColorStop(0.5, '#777'); k.addColorStop(1, '#000'); g.fillStyle = k; g.beginPath(); g.arc(0, 0, w * 0.5, 0, 6.3); g.fill(); g.restore(); }
  }, false);
  pool.wrapS = THREE.ClampToEdgeWrapping;

  const concrete = (map, color, glow = 0x1d1e21) => new THREE.MeshStandardMaterial({ map, color, roughness: 0.93, envMapIntensity: 0.3, emissive: glow, side: THREE.DoubleSide });
  strip(scene, T, [{ d: j => edge(-1, j), h: TH }, { d: j => edge(1, j), h: TH }], { on: inT, uTile: 6, vTile: 6 }, concrete(roofTex, 0x9a9ca2, 0x34353b), { castShadow: true, name: 'tunnel roof' });
  for (const s of [1, -1]) {
    const wall = [{ d: j => edge(s, j), h: 0 }, { d: j => edge(s, j), h: TH }], on = { on: inT, uTile: 6, vTile: 6 };
    strip(scene, T, wall, on, concrete(wallTex, 0x9a9ca0), { castShadow: true, receiveShadow: true, name: 'tunnel wall' });
    const near = j => edge(s, j) - s * 0.04; // just in front of the wall
    strip(scene, T, [{ d: near, h: TH - 3.6, u: 0 }, { d: near, h: TH - 0.7, u: 1 }], { on: inT, uTile: 1, vTile: 6 }, new THREE.MeshBasicMaterial({ map: gradient, color: HOT(0.5, 0.36, 0.2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }), { name: 'tunnel wash', renderOrder: 3 });
    strip(scene, T, [{ d: near, h: TH - 0.7 }, { d: near, h: TH - 0.46 }], { on: inT, uTile: 1, vTile: 6 }, new THREE.MeshBasicMaterial({ color: HOT(2.4, 1.9, 1.15), side: THREE.DoubleSide }), { name: 'tunnel cove' });
  }
  strip(scene, T, [{ d: j => edge(1, j), h: 0.03, u: 0 }, { d: j => edge(-1, j), h: 0.03, u: 1 }], { on: inT, uTile: 1, vTile: LAMP_EVERY }, new THREE.MeshBasicMaterial({ map: pool, color: HOT(0.26, 0.21, 0.14), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }), { name: 'tunnel pools', renderOrder: 2 });

  // lamps and portals stand on the track's own frame: x across to the driver's left, y up, z along the road
  const frame = (j, across, up, along) => new THREE.Matrix4().makeBasis(new THREE.Vector3(T.nx[j], 0, T.nz[j]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(T.tx[j], 0, T.tz[j])).setPosition(T.x[j] + T.nx[j] * across + T.tx[j] * along, T.y[j] + up, T.z[j] + T.nz[j] * across + T.tz[j] * along);
  const lampAt = [], step = Math.max(1, Math.round(LAMP_EVERY / T.ds));
  for (let j = 0; j < N; j++) if (inT(j) && inT((j + N - 1) % N) && inT((j + 1) % N) && j % step === 0) lampAt.push(j);
  if (lampAt.length) {
    const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.1, 1.5), new THREE.MeshBasicMaterial({ color: HOT(3.4, 2.9, 1.9) }), lampAt.length * 2); lamps.name = 'tunnel lamps'; let q = 0;
    for (const j of lampAt) for (const s of [1, -1]) lamps.setMatrixAt(q++, frame(j, s * LAMP_ROW, TH - 0.07, 0));
    lamps.frustumCulled = false; scene.add(lamps);
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xc9c4ba, roughness: 0.95, envMapIntensity: 0.5, emissive: 0x3a3732, side: THREE.DoubleSide });
  const box = (j, across, up, along, w, h, d) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.applyMatrix4(frame(j, across, up, along)); m.castShadow = m.receiveShadow = true; m.name = 'tunnel portal'; scene.add(m); };
  for (let j = 0; j < N; j++) {
    if (!inT(j)) continue;
    const starts = !inT((j + N - 1) % N), ends = !inT((j + 1) % N); if (!starts && !ends) continue;
    const out = starts ? -PORTAL_DEPTH / 2 : PORTAL_DEPTH / 2, l = edge(1, j), r = edge(-1, j), mid = (l + r) / 2, wide = l - r;
    box(j, mid, TH + PORTAL_RISE / 2, out, wide + PORTAL_PIER * 2, PORTAL_RISE, PORTAL_DEPTH);
    box(j, l + PORTAL_PIER / 2, (TH + PORTAL_RISE) / 2, out, PORTAL_PIER, TH + PORTAL_RISE, PORTAL_DEPTH);
    box(j, r - PORTAL_PIER / 2, (TH + PORTAL_RISE) / 2, out, PORTAL_PIER, TH + PORTAL_RISE, PORTAL_DEPTH);
  }
}
