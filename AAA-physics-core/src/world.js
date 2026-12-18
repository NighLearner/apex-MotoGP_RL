// Minimal debug visualizer for the physics track: road, kerbs, grass/gravel/runoff, barriers, and start lights.
// Zero HDRIs, zero textures, zero shadows, zero custom shaders, zero decorative trackside assets.
import * as THREE from 'three';
import { CAR } from './car.js';
import { fitRunoff, locate } from './track.js';
import { KERB_W } from './torcsGround.js';

function ribbon(T, profile, { on = () => true } = {}) {
  const pos = [], idx = [], C = profile.length;
  const row = new Int32Array(T.N + 1).fill(-1);
  let n = 0;
  for (let i = 0; i <= T.N; i++) {
    const j = i % T.N;
    if (!on(j) && !on((j + T.N - 1) % T.N)) continue;
    row[i] = n;
    for (let c = 0; c < C; c++) {
      const p = profile[c];
      const dd = typeof p.d === 'function' ? p.d(j) : p.d;
      const x = T.x[j] + T.nx[j] * dd;
      const z = T.z[j] + T.nz[j] * dd;
      pos.push(x, T.y[j] + (p.hOf ? p.hOf(j) : p.h), z);
      n++;
    }
  }
  for (let i = 0; i < T.N; i++) {
    if (!on(i) || row[i] < 0 || row[i + 1] < 0) continue;
    for (let c = 0; c < C - 1; c++) {
      const a = row[i] + c, b = a + 1, e = row[i + 1] + c, f = e + 1;
      idx.push(a, b, e, b, f, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function strip(scene, T, profile, opts, material, name) {
  const g = ribbon(T, profile, opts);
  if (!g.index || g.index.count === 0) {
    g.dispose();
    return null;
  }
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, material);
  if (name) m.name = name;
  scene.add(m);
  return m;
}

export async function buildWorld(renderer, T) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d1117);

  if (!T.runL) fitRunoff(T, CAR.runoff);
  const W = T.halfW;
  const run = (s, j) => (s > 0 ? T.runL[j] : T.runR[j]);
  const hasWall = (s, j) => run(s, j) > 0.3;
  const corner = i => Math.abs(T.k[i]) > 0.0035 || Math.abs(T.k[(i + 12) % T.N]) > 0.0035 || Math.abs(T.k[(i + T.N - 12) % T.N]) > 0.0035;

  // Road surface
  const roadMat = new THREE.MeshBasicMaterial({ color: 0x262b33, side: THREE.DoubleSide });
  strip(scene, T, [{ d: W, h: 0 }, { d: -W, h: 0 }], {}, roadMat, 'road');

  // Edge lines
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  for (const s of [1, -1]) {
    strip(scene, T, [{ d: s * (W - 0.2) + 0.08, h: 0.004 }, { d: s * (W - 0.2) - 0.08, h: 0.004 }], {}, lineMat, 'edge-line');
  }

  // Kerbs matching torcsGround.js dimensions (KERB_W = 1.3m)
  const kerbMat = new THREE.MeshBasicMaterial({ color: 0xc93b3b, side: THREE.DoubleSide });
  for (const s of [1, -1]) {
    const prof = s > 0
      ? [{ d: W + KERB_W, h: 0.0 }, { d: W + 0.15, h: 0.05 }, { d: W, h: 0.005 }]
      : [{ d: -W, h: 0.005 }, { d: -W - 0.15, h: 0.05 }, { d: -W - KERB_W, h: 0.0 }];
    strip(scene, T, prof, { on: j => corner(j) && run(s, j) > KERB_W + 0.3 }, kerbMat, 'kerb');
  }

  // Grass, gravel, and paved runoff matching torcsGround.js
  const grassMat = new THREE.MeshBasicMaterial({ color: 0x1b3b24, side: THREE.DoubleSide });
  const gravelMat = new THREE.MeshBasicMaterial({ color: 0x7c6f55, side: THREE.DoubleSide });
  const pavedMat = new THREE.MeshBasicMaterial({ color: 0x353b47, side: THREE.DoubleSide });
  const wallMat = new THREE.MeshBasicMaterial({ color: 0x64748b, wireframe: true });

  const SIDES = T.side || null;
  for (const s of [1, -1]) {
    const top = j => W + run(s, j);
    if (SIDES) {
      const g = s > 0 ? SIDES.gL : SIDES.gR;
      const kind = s > 0 ? SIDES.kindL : SIDES.kindR;
      const end = j => Math.min(top(j), W + g[j]);
      const grassProf = s > 0
        ? [{ d: end, h: -0.02 }, { d: W, h: -0.02 }]
        : [{ d: -W, h: -0.02 }, { d: j => -end(j), h: -0.02 }];
      strip(scene, T, grassProf, {}, grassMat, 'grass');

      for (const [K, mat, nm] of [[1, pavedMat, 'runoff'], [2, gravelMat, 'gravel']]) {
        if (!kind.some(v => v === K)) continue;
        const on = j => kind[j] === K && top(j) - end(j) > 0.05;
        const outProf = s > 0
          ? [{ d: top, h: -0.018 }, { d: end, h: -0.018 }]
          : [{ d: j => -end(j), h: -0.018 }, { d: j => -top(j), h: -0.018 }];
        strip(scene, T, outProf, { on }, mat, nm);
      }
    } else {
      const grassProf = s > 0
        ? [{ d: top, h: -0.02 }, { d: W, h: -0.02 }]
        : [{ d: -W, h: -0.02 }, { d: j => -top(j), h: -0.02 }];
      strip(scene, T, grassProf, {}, grassMat, 'grass');
    }

    // Barrier wall collider line at W + run(s, j) - 0.15 (matching torcsGround.js wallL / wallR)
    const wallLine = j => s * (W + run(s, j) - 0.15);
    const wallProf = s > 0
      ? [{ d: wallLine, h: 0 }, { d: wallLine, h: 1.0 }]
      : [{ d: wallLine, h: 1.0 }, { d: wallLine, h: 0 }];
    strip(scene, T, wallProf, { on: j => hasWall(s, j) }, wallMat, 'barrier');
  }

  // Start/finish bar and 5 start lights
  const startBar = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * W, 0.8),
    new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide })
  );
  startBar.rotation.x = -Math.PI / 2;
  const startGroup = new THREE.Group();
  startGroup.add(startBar);
  startGroup.position.set(T.x[0], T.y[0] + 0.01, T.z[0]);
  startGroup.rotation.y = T.th[0];
  scene.add(startGroup);

  const lamps = [];
  const gantry = new THREE.Group();
  const lampGeo = new THREE.SphereGeometry(0.22, 8, 8);
  for (let q = 0; q < 5; q++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x220808 });
    const lamp = new THREE.Mesh(lampGeo, mat);
    lamp.position.set((q - 2) * 0.95, 5.2, 0);
    gantry.add(lamp);
    lamps.push(mat);
  }
  const gi = 8 % T.N;
  gantry.position.set(T.x[gi], T.y[gi], T.z[gi]);
  gantry.rotation.y = T.th[gi];
  scene.add(gantry);

  const tmpLoc = {};
  const groundAt = (x, z) => locate(T, x, z, -1, tmpLoc).y - 0.9;
  const startLights = n => lamps.forEach((m, q) => { m.color.setHex(q < n ? 0xff2020 : 0x220808); });

  function dispose() {
    const mats = new Set();
    const geos = new Set();
    scene.traverse(o => {
      if (o.geometry) geos.add(o.geometry);
      for (const m of [].concat(o.material || [])) mats.add(m);
    });
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
  }

  return {
    scene,
    sun: null,
    sunDir: new THREE.Vector3(0.4, 0.85, 0.35).normalize(),
    follow() {},
    startLights,
    dispose,
    shadows: null,
    groundAt
  };
}
