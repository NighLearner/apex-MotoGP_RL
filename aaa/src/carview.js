// Loads a car model and moves it with the physics: body lean, and each wheel's spin, steer and suspension travel.
// Two kinds of file: the game cars in /cars/<team>.glb (nodes body, wheel_FL, wheel_FR, wheel_RL, wheel_RR, optional
// steering_wheel; +z forward, +x the car's left, origin on the ground between the axles), and the old placeholder /car.glb.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeDriver } from './driver.js';
import { spinBlur, wheelScreen, roundDriver, rearLight } from './carlook.js';
import { makeLod } from './carlod.js';
export { lodCamera } from './carlod.js';

// The game's renderer, handed over once (main.js): a car's wheels are drawn with it once, when the car is loaded, to work
// out how they look spinning. ?plaincar leaves all of carlook.js out (to time the game with and without it).
let RENDERER = null; export const carRenderer = r => { RENDERER = r; };
const PLAIN = new URLSearchParams(location.search).has('plaincar');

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

const KEYS = ['FL', 'FR', 'RL', 'RR'];

function placeholder(src, root, body) {
  src.updateMatrixWorld(true);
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
  return KEYS.map(key => {
    const box = new THREE.Box3(); for (const [g] of sets[key]) { g.computeBoundingBox(); box.union(g.boundingBox); }
    const c = box.getCenter(new THREE.Vector3()), steer = new THREE.Group(), spin = new THREE.Group();
    steer.position.copy(c); steer.add(spin); root.add(steer);
    for (const [g, mat] of sets[key]) { g.translate(-c.x, -c.y, -c.z); const m = new THREE.Mesh(g, mat); m.castShadow = true; spin.add(m); }
    return { steer, spin, front: key[0] === 'F', radius: (box.max.y - box.min.y) / 2, baseY: c.y };
  });
}

// How a model's surfaces are shown in the game. The files come with the paint as bare metal and some tyres as
// mirrors. Here the paint is a colour coat under a clear coat, carbon has a satin sheen, tyres are the dull grey of
// rubber, and every part gives off a little light of its own colour, standing in for the light a road throws back
// up at a car (without it the shaded half of a car is black).
function finish(src) {
  const done = new Map();
  const fix = m => {
    if (done.has(m)) return done.get(m);
    let o = m; const n = m.name;
    const coat = (cc, rough) => { if (!o.isMeshPhysicalMaterial) { o = new THREE.MeshPhysicalMaterial(); THREE.MeshStandardMaterial.prototype.copy.call(o, m); o.defines = { STANDARD: '', PHYSICAL: '' }; } o.clearcoat = cc; o.clearcoatRoughness = rough; };
    if (m.isMeshStandardMaterial) {
      if (/paint|chasis|chassis|_color$/i.test(n) && !/driver/i.test(n)) { coat(1, 0.05); o.metalness = Math.min(m.metalness, 0.35); o.roughness = 0.45; }
      else if (/carbon/i.test(n)) coat(0.5, 0.28);
      else if (/tyre|tire/i.test(n)) { o.metalness = 0; o.roughness = /tread/i.test(n) ? 0.9 : 0.6; o.color.multiplyScalar(1.6); }
      if (o.map && !o.transparent && !o.emissiveMap && !/mirror|glass|lcd|led/i.test(n)) { o.emissive.setScalar(1); o.emissiveMap = o.map; o.emissiveIntensity = 0.06; }
    }
    done.set(m, o); return o;
  };
  src.traverse(q => { if (q.isMesh) q.material = Array.isArray(q.material) ? q.material.map(fix) : fix(q.material); });
}

function gameCar(src, root, body) {
  const get = n => src.getObjectByName(n), parts = { wheel: KEYS.map(k => get('wheel_' + k)), body: get('body'), sw: get('steering_wheel'), driver: get('driver'), helmet: get('helmet') };
  for (const o of [parts.body, parts.sw, parts.driver, parts.helmet]) if (o) body.add(o);
  if (parts.sw) body.userData.steeringWheel = { node: parts.sw, rest: parts.sw.quaternion.clone() }; // its column runs along the node's own Y axis
  body.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  return KEYS.map((key, i) => {
    const node = parts.wheel[i], steer = new THREE.Group(), spin = new THREE.Group(), full = new THREE.Group(), box = new THREE.Box3().setFromObject(node);
    steer.position.copy(node.position); node.position.set(0, 0, 0); full.add(node); spin.add(full); steer.add(spin); root.add(steer); // full: the wheel as loaded, hidden when the car is drawn lighter (carlod.js)
    node.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return { steer, spin, full, front: key[0] === 'F', radius: (box.max.y - box.min.y) / 2, baseY: steer.position.y };
  });
}

// What the cameras need to know about a car's shape: where the axles and the front end are, and how high the body is
// at any point seen from above (so a camera can be put just outside the bodywork).
function measure(body, wheels) {
  const CELL = 0.1, top = new Map(), v = new THREE.Vector3(); let frontZ = -9, rearZ = 9;
  body.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert(), m = new THREE.Matrix4();
  body.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh) return; const p = o.geometry.attributes.position; m.multiplyMatrices(inv, o.matrixWorld); // the bodywork only, not the driver
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); frontZ = Math.max(frontZ, v.z); rearZ = Math.min(rearZ, v.z);
      const k = Math.round(v.x / CELL) + ',' + Math.round(v.z / CELL); if (!(top.get(k) >= v.y)) top.set(k, v.y);
    }
  });
  const topAt = (x, z, r = 0.15) => { let y = 0; const n = Math.ceil(r / CELL); for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) y = Math.max(y, top.get((Math.round(x / CELL) + a) + ',' + (Math.round(z / CELL) + b)) || 0); return y; };
  const frontAxleZ = (wheels[0].steer.position.z + wheels[1].steer.position.z) / 2, rearAxleZ = (wheels[2].steer.position.z + wheels[3].steer.position.z) / 2;
  return { frontZ, rearZ, frontAxleZ, rearAxleZ, wheelbase: frontAxleZ - rearAxleZ, topAt };
}

// id = a team in /cars (for example 'ferrari'); anything else, or a missing file, gives the placeholder car.
// data = that car's file if it has already been downloaded (the team select screen does, to show its progress).
export async function loadCar(id, data) {
  // root follows the physics car's position (its centre of gravity); rig slides the model along it so the model's axles sit on the physics axles
  const root = new THREE.Group(), rig = new THREE.Group(), body = new THREE.Group(); root.rotation.order = 'YXZ';
  root.userData.dynamicShadow = true; // it moves: its shadow is drawn every frame
  // Three.js asks anything marked isLOD which level to show, with the camera of the picture being drawn, before it looks
  // at the thing's own parts: the hook is the car's first child, so the lighter levels are picked before the car is drawn.
  const hook = new THREE.Object3D(); hook.name = 'lod-hook'; hook.isLOD = true; hook.autoUpdate = true; hook.update = cam => { if (lod) lod.pick(cam); };
  root.add(hook, rig); rig.add(body); let lod = null;
  const loader = new GLTFLoader(); let src = null, game = false;
  if (id) try { src = (data ? await loader.parseAsync(data, '/cars/') : await loader.loadAsync('/cars/' + id + '.glb')).scene; game = !!src.getObjectByName('wheel_FL'); } catch { src = null; }
  if (!src) src = (await loader.loadAsync('/car.glb')).scene;
  if (game) finish(src);
  const wheels = game ? gameCar(src, rig, body) : placeholder(src, rig, body), info = measure(body, wheels);
  const driver = game ? makeDriver(body, body.userData.steeringWheel?.node) : null; // null for a car with no rigged driver
  const look = game && !PLAIN; if (look) roundDriver(body);
  const blur = look && RENDERER ? spinBlur(wheels, RENDERER) : null, light = look ? rearLight(body) : null; let screen = null;
  if (game) lod = makeLod({ root, rig, body, wheels, driver, sw: body.userData.steeringWheel?.node }, id);
  if (driver?.eye) { body.updateWorldMatrix(true, true); info.eye = driver.eye.getWorldPosition(new THREE.Vector3()).applyMatrix4(new THREE.Matrix4().copy(body.matrixWorld).invert()).toArray(); }
  // soft dark patch under the car so it sits on the road even where the sun shadow is thin
  // (the shape of the car seen from above, dark under the floor and soft at its edge)
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256; const x = cv.getContext('2d');
  x.shadowColor = 'rgba(0,0,0,0.9)'; x.shadowBlur = 26; x.shadowOffsetX = 400; x.fillStyle = '#000'; x.fillRect(27 - 400, 36, 74, 184); // only the rectangle's soft shadow lands on the picture
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.7, (info.frontZ - info.rearZ) * 1.25), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  blob.rotation.x = -Math.PI / 2; blob.position.set(0, 0.012, (info.frontZ + info.rearZ) / 2); blob.name = 'ground-shade'; rig.add(blob);

  const TORCS_WHEEL = [1, 0, 3, 2]; // our wheels are FL, FR, RL, RR; TORCS orders them FR, FL, RR, RL
  const sw = body.userData.steeringWheel, turn = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
  let delta = null; const EASE = 0.05; // s: the drawn steering (wheels, steering wheel, hands) eases this long after the physics
  let size = 0;
  // c = the car's state from the physics (torcsCar.js). The model's wheels are a different size from the physics car's,
  // so they are turned by the distance rolled, not by the physics wheel's own angle.
  function update(c, T, dt = 0) {
    root.position.set(c.x, c.y, c.z); root.rotation.set(c.pitch, c.h, c.roll);
    // Every team's car runs on the same physics, so each model is sized to the physics car's wheelbase (a few percent at most)
    // and slid along so its axles sit on the physics axles.
    if (!size) { size = (c.axleF - c.axleR) / info.wheelbase; rig.scale.setScalar(size); }
    rig.position.z = (c.axleF + c.axleR) / 2 - size * (info.frontAxleZ + info.rearAxleZ) / 2;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i], k = TORCS_WHEEL[i];
      w.spin.rotation.x = c.wrot[k] * (c.wradius ? c.wradius[k] / (w.radius * size) : 1);
      // the front wheels' steering as drawn: the physics' own angle (each wheel its own: the inner one turns more), eased
      // over 0.05 s only to take out what a frame's timing adds; the AI's hands are smooth themselves (torcsCar.js hands)
      if (w.front) { const t = c.wsteer[k]; w.shown = dt > 0 && w.shown != null && Math.abs(t - w.shown) < 0.6 ? w.shown + (t - w.shown) * (1 - Math.exp(-dt / EASE)) : t; w.steer.rotation.y = w.shown; }
      w.steer.position.y = w.baseY + c.wz[k] / size;
    }
    // the steering wheel and the driver are only seen at the near level (carlod.js)
    if (lod) { lod.speed = Math.abs(c.vx); lod.warmUp(RENDERER); }
    if (!lod || lod.level === 0) {
      // the steering wheel and the driver's hands turn with the front wheels, eased the same way, so all three move as one
      delta = dt > 0 && delta != null && Math.abs(c.delta - delta) < 0.6 ? delta + (c.delta - delta) * (1 - Math.exp(-dt / EASE)) : c.delta;
      if (sw) sw.node.quaternion.copy(sw.rest).multiply(turn.setFromAxisAngle(Y, delta * 7)); // about 150 degrees of wheel at full lock
      if (driver) driver.update(c, delta * 7, dt);
    }
    if (blur) blur(c.vx); if (light) light(c, dt);
  }
  // the steering wheel's screen, for the player's own car: made the first time it is given something to show
  const show = g => { if (!look) return; if (!screen) screen = wheelScreen(body.userData.steeringWheel?.node, body) || (() => {}); screen(g); };
  // Far away on a low graphics step (main.js STEPS): only the big pieces are drawn. A car is about 40 meshes, so ten AI
  // cars were most of the draw calls a slow processor has to send each frame. Pieces under 0.6 m across (and the driver)
  // are left out; whatever was hidden for another reason stays hidden when they come back.
  let small = null, plainNow = false;
  const plain = on => {
    if (lod) { lod.plain = on; return; } // the middle level already leaves the small parts and the driver out
    if (on === plainNow) return; plainNow = on;
    if (!small) {
      small = []; const inWheel = new Set(); for (const w of wheels) w.spin.traverse(o => inWheel.add(o));
      body.updateWorldMatrix(true, true); const inv = new THREE.Matrix4().copy(body.matrixWorld).invert(), box = new THREE.Box3(), m4 = new THREE.Matrix4(), v = new THREE.Vector3();
      body.traverse(o => { if (!o.isMesh || inWheel.has(o) || !o.geometry) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); box.copy(o.geometry.boundingBox).applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld)); if (o.isSkinnedMesh || box.getSize(v).length() < 0.6) small.push({ o, was: true }); });
    }
    for (const s of small) if (on) { s.was = s.o.visible; s.o.visible = false; } else s.o.visible = s.was;
  };
  return { root, rig, body, wheels, info, driver, update, screen: show, plain, lod };
}
