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

// Where a wheel really spins. The car files have most wheels tilted 2-4 degrees (camber) and some centres a millimetre
// or two off the node, so spun about the node's x axis a tyre's sides sway in and out by up to 35 mm a turn. Found by
// turns: in 36 slices round the axle guessed so far, the outermost and innermost point across (the side faces' bulges)
// and the farthest point out (the crown). Side faces that lean with the angle mean a tilt, a crown farther on one side
// means the centre is off; both are corrected, eight times over. Returns { centre, turn } in the node's frame, or null
// when within 0.1 degree and 0.5 mm of the node's own axis.
function axleOf(node) {
  node.updateWorldMatrix(true, true); const inv = new THREE.Matrix4().copy(node.matrixWorld).invert(), m = new THREE.Matrix4(), v = new THREE.Vector3(), all = [];
  node.traverse(o => { if (!o.isMesh) return; m.multiplyMatrices(inv, o.matrixWorld); const p = o.geometry.attributes.position; for (let k = 0; k < p.count; k++) all.push(v.fromBufferAttribute(p, k).applyMatrix4(m).clone()); });
  if (all.length < 60) return null;
  const c = new THREE.Box3().setFromPoints(all).getCenter(new THREE.Vector3()), ax = new THREE.Vector3(1, 0, 0), d = new THREE.Vector3(), N = 36;
  const fit = vals => { let a = 0, b = 0, n = 0; vals.forEach((x, k) => { if (x == null) return; const t = (k + 0.5) / N * 2 * Math.PI; a += x * Math.cos(t); b += x * Math.sin(t); n++; }); return [2 * a / n, 2 * b / n]; };
  for (let it = 0; it < 8; it++) {
    const u = new THREE.Vector3(0, 1, 0).addScaledVector(ax, -ax.y).normalize(), w = ax.clone().cross(u), hi = new Array(N).fill(null), lo = new Array(N).fill(null), far = new Array(N).fill(null);
    let R = 0; for (const p of all) { d.subVectors(p, c); R = Math.max(R, Math.hypot(d.dot(u), d.dot(w))); }
    for (const p of all) {
      d.subVectors(p, c); const a = d.dot(ax), y = d.dot(u), z = d.dot(w), r = Math.hypot(y, z); if (r < 0.82 * R) continue; // the rubber only: on some cars the rim sits at a slightly different tilt, and the tyre is what shows
      const k = Math.floor((Math.atan2(z, y) + Math.PI) / (2 * Math.PI) * N) % N;
      if (hi[k] == null || a > hi[k]) hi[k] = a; if (lo[k] == null || a < lo[k]) lo[k] = a; if (far[k] == null || r > far[k]) far[k] = r;
    }
    const H = fit(hi), L = fit(lo), F = fit(far), ty = (H[0] + L[0]) / 2, tz = (H[1] + L[1]) / 2, reff = 0.9 * R; // slice t points along -u cos t - w sin t
    ax.addScaledVector(u, ty / reff).addScaledVector(w, tz / reff).normalize();
    c.addScaledVector(u, -F[0]).addScaledVector(w, -F[1]);
  }
  if (ax.x < 0) ax.negate();
  const off = ax.x > Math.cos(0.1 * Math.PI / 180) && Math.hypot(c.y, c.z) < 0.0005;
  return { off, point: c, axis: ax, centre: new THREE.Vector3(0, c.y, c.z), turn: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), ax) };
}

// The tyres in the car files are not round: 20-40 flat sides, and a tread face a few millimetres higher in places, so a
// spinning tyre's top steps up and down by up to 7 mm (a flicker of 1-3 pixels at the cockpit camera). The tread face is
// lifted to one height all the way round, and each triangle of the rubber is cut into 16, with the new corners placed
// on the curve round the axle (angle, distance out and position across taken halfway), not on the flat side. Only materials named as rubber (tread, tyre, tire, sidewall); everything else is left as it is.
const RUBBER = /tread|tyre|tire|sidewall/i, ROUND = typeof location === 'undefined' || !new URLSearchParams(location.search).has('flattyres'); // ?flattyres: the files' own tyres, for comparing
function roundTyres(node, axle) {
  node.updateWorldMatrix(true, true);
  const toNode = new THREE.Matrix4().copy(node.matrixWorld).invert(), u = new THREE.Vector3(0, 1, 0).addScaledVector(axle.axis, -axle.axis.y).normalize(), w = axle.axis.clone().cross(u), v = new THREE.Vector3();
  node.traverse(o => {
    if (!o.isMesh || Array.isArray(o.material) || !RUBBER.test(o.material.name || '')) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, P = g.attributes.position, Nn = g.attributes.normal, UV = g.attributes.uv; if (!P || P.count > 30000) return;
    const m = new THREE.Matrix4().multiplyMatrices(toNode, o.matrixWorld), mi = m.clone().invert(), nm = new THREE.Matrix3().getNormalMatrix(m), nmi = new THREE.Matrix3().getNormalMatrix(mi);
    // a corner as (angle, out, across) about the axle, with its normal turned into the same frame and its uv
    const corner = k => { v.fromBufferAttribute(P, k).applyMatrix4(m).sub(axle.point); const y = v.dot(u), z = v.dot(w), t = Math.atan2(z, y);
      const n = Nn ? new THREE.Vector3().fromBufferAttribute(Nn, k).applyMatrix3(nm) : null, ct = Math.cos(t), st = Math.sin(t);
      return { t, r: Math.hypot(y, z), a: v.dot(axle.axis), n: n ? [n.dot(axle.axis), n.dot(u) * ct + n.dot(w) * st, -n.dot(u) * st + n.dot(w) * ct] : null, uv: UV ? [UV.getX(k), UV.getY(k)] : null }; };
    const half = (p, q) => { let d = q.t - p.t; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      return { t: p.t + d / 2, r: (p.r + q.r) / 2, a: (p.a + q.a) / 2, n: p.n && q.n ? p.n.map((x, i) => (x + q.n[i]) / 2) : null, uv: p.uv && q.uv ? [(p.uv[0] + q.uv[0]) / 2, (p.uv[1] + q.uv[1]) / 2] : null }; };
    const split = (A, B, C, depth, out) => { if (!depth) { out.push(A, B, C); return; } const ab = half(A, B), bc = half(B, C), ca = half(C, A); for (const [x, y, z] of [[A, ab, ca], [ab, B, bc], [ca, bc, C], [ab, bc, ca]]) split(x, y, z, depth - 1, out); };
    const cs = []; for (let k = 0; k < P.count; k++) cs.push(corner(k));
    // the tread face as one curve across the tyre: distance out = c0 + c2 a^2 + c4 a^4 (a = position across), fitted to
    // the corners that face outwards near the top. The file's tread is a thin scatter of corners joined by long
    // triangles, so between corners it dips by several millimetres; every point of it is put back on the curve.
    let R = 0; for (const q of cs) R = Math.max(R, q.r);
    const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], rhs = [0, 0, 0]; let lo = 0, hi = 0, nOut = 0;
    for (const q of cs) if (q.n && q.n[1] > 0.5 && q.r > 0.9 * R) { const f = [1, q.a * q.a, q.a ** 4]; for (let x = 0; x < 3; x++) { rhs[x] += f[x] * q.r; for (let y = 0; y < 3; y++) S[x][y] += f[x] * f[y]; } lo = Math.min(lo, q.a); hi = Math.max(hi, q.a); nOut++; }
    const M3 = new THREE.Matrix3().set(...S[0], ...S[1], ...S[2]), cf = nOut >= 12 && Math.abs(M3.determinant()) > 1e-30 ? new THREE.Vector3(...rhs).applyMatrix3(M3.invert()) : null;
    const onCurve = q => { if (!cf || q.a < lo || q.a > hi) return q; const top = cf.x + cf.y * q.a * q.a + cf.z * q.a ** 4; if (Math.abs(top - q.r) < 0.02 && (!q.n || q.n[1] > 0.3)) q.r = top; return q; };
    const tris = []; for (let k = 0; k < P.count; k += 3) { const A = onCurve(cs[k]), B = onCurve(cs[k + 1]), C = onCurve(cs[k + 2]); if (Math.min(A.r, B.r, C.r) < 0.02) { tris.push(A, B, C); continue; } split(A, B, C, 2, tris); }
    const pos = new Float32Array(tris.length * 3), nor = Nn ? new Float32Array(tris.length * 3) : null, uvs = UV ? new Float32Array(tris.length * 2) : null, n3 = new THREE.Vector3();
    tris.forEach((q, i) => {
      onCurve(q); const ct = Math.cos(q.t), st = Math.sin(q.t);
      v.copy(axle.point).addScaledVector(axle.axis, q.a).addScaledVector(u, q.r * ct).addScaledVector(w, q.r * st).applyMatrix4(mi); pos.set([v.x, v.y, v.z], i * 3);
      if (nor) { n3.copy(axle.axis).multiplyScalar(q.n[0]).addScaledVector(u, q.n[1] * ct - q.n[2] * st).addScaledVector(w, q.n[1] * st + q.n[2] * ct).applyMatrix3(nmi).normalize(); nor.set([n3.x, n3.y, n3.z], i * 3); }
      if (uvs) uvs.set(q.uv, i * 2);
    });
    const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.BufferAttribute(pos, 3)); if (nor) ng.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); if (uvs) ng.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    if (g !== o.geometry) g.dispose(); o.geometry.dispose(); o.geometry = ng;
  });
}

function gameCar(src, root, body) {
  const get = n => src.getObjectByName(n), parts = { wheel: KEYS.map(k => get('wheel_' + k)), body: get('body'), sw: get('steering_wheel'), driver: get('driver'), helmet: get('helmet') };
  for (const o of [parts.body, parts.sw, parts.driver, parts.helmet]) if (o) body.add(o);
  if (parts.sw) body.userData.steeringWheel = { node: parts.sw, rest: parts.sw.quaternion.clone() }; // its column runs along the node's own Y axis
  body.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
  return KEYS.map((key, i) => {
    const node = parts.wheel[i], steer = new THREE.Group(), spin = new THREE.Group(), full = new THREE.Group(), box = new THREE.Box3().setFromObject(node);
    steer.position.copy(node.position); node.position.set(0, 0, 0); full.add(node); spin.add(full); steer.add(spin); root.add(steer); // full: the wheel as loaded, hidden when the car is drawn lighter (carlod.js)
    // spin it about the tyre's own axle (axleOf), not the node's x axis
    const axle = axleOf(node); if (axle && ROUND) roundTyres(node, axle);
    if (axle && !axle.off) { // a group at the tyre's centre turned onto its axle; inside spin the wheel is put back where the file has it
      const g = new THREE.Group(); g.position.copy(axle.centre); g.quaternion.copy(axle.turn); steer.remove(spin); g.add(spin); steer.add(g);
      full.quaternion.copy(axle.turn).invert(); full.position.copy(axle.centre).negate().applyQuaternion(full.quaternion);
    }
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
