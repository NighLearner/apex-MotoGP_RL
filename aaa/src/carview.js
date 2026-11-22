// Loads the car model, splits each axle into two wheels that can steer and spin, and moves the body with the forces.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

function splitSides(geo) { // +x is the car's left
  const g = geo.index ? geo.toNonIndexed() : geo, out = { L: {}, R: {} }, names = Object.keys(g.attributes);
  for (const s of ['L', 'R']) for (const n of names) out[s][n] = [];
  const p = g.attributes.position;
  for (let t = 0; t < p.count; t += 3) {
    const s = p.getX(t) + p.getX(t + 1) + p.getX(t + 2) > 0 ? 'L' : 'R';
    for (const n of names) { const a = g.attributes[n], k = a.itemSize; for (let v = t; v < t + 3; v++) for (let q = 0; q < k; q++) out[s][n].push(a.array[v * k + q]); }
  }
  const mk = s => { const r = new THREE.BufferGeometry(); for (const n of names) r.setAttribute(n, new THREE.Float32BufferAttribute(out[s][n], g.attributes[n].itemSize)); return r; };
  return { L: mk('L'), R: mk('R') };
}

export async function loadCar() {
  const src = (await new GLTFLoader().loadAsync('/car.glb')).scene; src.updateMatrixWorld(true);
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body); root.rotation.order = 'YXZ';
  const sets = { FL: [], FR: [], RL: [], RR: [] }, mats = new Map();
  const fix = m => {
    if (mats.has(m)) return mats.get(m);
    let o = m;
    if (m.map && m.metalness > 0.5) o = new THREE.MeshPhysicalMaterial({ map: m.map, metalness: 0.55, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.06 }); // painted bodywork
    else if (m.map) { o = m.clone(); o.roughness = 0.88; o.metalness = 0; } // tyres
    else { o = m.clone(); o.roughness = Math.max(0.18, m.roughness); }
    mats.set(m, o); return o;
  };
  src.traverse(o => {
    if (!o.isMesh) return;
    let axle = null; for (let a = o; a; a = a.parent) { if (a.name.startsWith('Car001')) axle = 'F'; if (a.name.startsWith('Car002')) axle = 'R'; }
    const geo = o.geometry.clone().applyMatrix4(o.matrixWorld), mat = fix(o.material);
    if (!axle) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; body.add(m); return; }
    const sp = splitSides(geo); sets[axle + 'L'].push([sp.L, mat]); sets[axle + 'R'].push([sp.R, mat]);
  });
  const wheels = [];
  for (const key of ['FL', 'FR', 'RL', 'RR']) {
    const box = new THREE.Box3(); for (const [g] of sets[key]) { g.computeBoundingBox(); box.union(g.boundingBox); }
    const c = box.getCenter(new THREE.Vector3()), steer = new THREE.Group(), spin = new THREE.Group();
    steer.position.copy(c); steer.add(spin); root.add(steer);
    for (const [g, mat] of sets[key]) { g.translate(-c.x, -c.y, -c.z); const m = new THREE.Mesh(g, mat); m.castShadow = true; spin.add(m); }
    wheels.push({ steer, spin, front: key[0] === 'F', radius: (box.max.y - box.min.y) / 2, baseY: c.y });
  }
  // soft dark patch under the car so it sits on the road even where the sun shadow is thin
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'), gr = x.createRadialGradient(64, 64, 8, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 6.2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.012; root.add(blob);

  let pitch = 0, roll = 0, t = 0;
  function update(c, T, dt) {
    t += dt;
    const sp = Math.hypot(c.vx, c.vy), rel = c.h - T.th[c.idx];
    root.position.set(c.x, c.y, c.z);
    root.rotation.set(-Math.atan(T.slope[c.idx]) * Math.cos(rel), c.h, 0);
    const k = Math.min(1, dt * 9);
    pitch += (-c.ax * 0.00075 - pitch) * k; roll += (c.ay * 0.00055 - roll) * k;
    const rough = (c.off ? 0.02 : 0) + (c.kerb ? 0.008 : 0), shake = rough * Math.min(1, sp / 20);
    body.rotation.set(pitch + Math.sin(t * 61) * shake * 0.4, 0, roll + Math.sin(t * 47) * shake);
    body.position.y = -Math.min(0.028, sp * sp * 3.2e-6) + Math.sin(t * 53) * shake * 0.5;
    for (const w of wheels) {
      w.spin.rotation.x = c.wheelRot * (0.345 / w.radius);
      if (w.front) w.steer.rotation.y = c.delta;
      w.steer.position.y = w.baseY + Math.sin(t * 59 + w.steer.position.x) * shake * 0.6;
    }
  }
  return { root, body, wheels, update };
}
