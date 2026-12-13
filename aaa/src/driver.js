// Moves the driver in a game car (cars with a "driver" node: a skinned figure with bones driver_spine, driver_neck,
// driver_head, driver_upperarm_L/R, driver_forearm_L/R, and grip_L / grip_R markers on the steering wheel).
// The head turns into the corner and is pushed outwards by the cornering load, the body leans a little, and the hands
// stay on the wheel as it turns. All the sums are done in the car body's own frame: x to the car's left, y up, z forward.
import * as THREE from 'three';
// The animated drivers' own shadow material, set up as three.js's own (WebGLShadowMap). Without it the one shadow material
// three.js shares between every object switched to and from animated for each driver, every frame, and three.js worked out
// its shader settings again each time (about 50 MB of rubbish a second in a replay, and the pauses to clear it).
export const SKIN_DEPTH = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, RAD = Math.PI / 180, ELBOW_OUT = 0.2; // how far the elbows point outwards, as a share of how far they point down
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// body = the group every part of the car hangs from; sw = the steering wheel node. Returns null for a car with no rigged driver.
export function makeDriver(body, sw) {
  const get = n => body.getObjectByName(n), bone = { spine: get('driver_spine'), neck: get('driver_neck'), head: get('driver_head') };
  for (const s of ['L', 'R']) { bone['upper' + s] = get('driver_upperarm_' + s); bone['fore' + s] = get('driver_forearm_' + s); bone['grip' + s] = get('grip_' + s); }
  if (!sw || Object.values(bone).some(b => !b)) return null;
  body.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert(), m = new THREE.Matrix4(), sc = new THREE.Vector3();
  // where each bone is and how it is turned at rest, in the body's frame
  const rest = {}; for (const k in bone) { const p = new THREE.Vector3(), q = new THREE.Quaternion(); m.multiplyMatrices(inv, bone[k].matrixWorld).decompose(p, q, sc); rest[k] = { p, q }; }
  const parentQ = new THREE.Quaternion(); m.multiplyMatrices(inv, bone.spine.parent.matrixWorld).decompose(new THREE.Vector3(), parentQ, sc); // the pelvis: it does not move
  const gripLocal = { L: bone.gripL.position.clone(), R: bone.gripR.position.clone() };
  const column = Y.clone().applyQuaternion(sw.quaternion).normalize(); // the steering column, the line the wheel turns about
  const arm = {};
  for (const s of ['L', 'R']) {
    const S = rest['upper' + s].p, E = rest['fore' + s].p, G = rest['grip' + s].p, f = G.clone().sub(E);
    arm[s] = { l1: S.distanceTo(E), l2: f.length(), u: E.clone().sub(S).normalize(), f: f.clone().normalize(), twist: Math.sign(column.dot(f)) || 1 };
  }
  // the helmet is hidden for the cockpit camera, which sits at the driver's eyes
  const helmet = []; body.traverse(o => { if (o.isSkinnedMesh) { o.frustumCulled = false; o.customDepthMaterial = SKIN_DEPTH; if (/helmet/i.test(o.material.name)) helmet.push(o); } });
  const eye = get('driver_eye');

  const st = { yaw: 0, tilt: 0, nod: 0, lean: 0 };
  const lean = new THREE.Quaternion(), dq = new THREE.Quaternion(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), spineQ = new THREE.Quaternion(), neckQ = new THREE.Quaternion();
  const S = new THREE.Vector3(), G = new THREE.Vector3(), dir = new THREE.Vector3(), pole = new THREE.Vector3(), E = new THREE.Vector3(), v = new THREE.Vector3();
  const about = (p, pivot) => p.sub(pivot).applyQuaternion(lean).add(pivot); // a point carried round by the body's lean

  // c = the car's state (torcsCar.js): steering angle delta (left is positive), sideways and forward acceleration ay, ax
  // (m/s2, left and forward positive), forward speed vx. wheelAngle = how far the steering wheel is turned, in radians.
  function update(c, wheelAngle, dt) {
    const k = Math.min(1, dt * 7), g = clamp(c.ay / 9.81, -5, 5), fast = clamp(c.vx / 25, 0, 1);
    st.yaw += (clamp(c.delta * 2.6, -1, 1) * 20 * RAD * (0.4 + 0.6 * fast) - st.yaw) * k;   // look into the corner
    st.tilt += (clamp(g / 4, -1, 1) * 8 * RAD - st.tilt) * k;                               // head pushed to the outside
    st.nod += (clamp(-c.ax / 45, -0.4, 1) * 5 * RAD - st.nod) * k;                          // chin down under braking
    st.lean += (clamp(g / 4, -1, 1) * 4 * RAD - st.lean) * k;
    // body: lean about the car's length, to the outside of the corner (a left turn pushes the driver right)
    lean.setFromAxisAngle(Z, st.lean);
    spineQ.copy(lean).multiply(rest.spine.q); bone.spine.quaternion.copy(q1.copy(parentQ).invert()).multiply(spineQ);
    neckQ.copy(lean).multiply(rest.neck.q);
    // head: turned and tilted from its rest position, whatever the body is doing
    dq.setFromAxisAngle(Y, st.yaw).multiply(q1.setFromAxisAngle(Z, st.lean + st.tilt)).multiply(q2.setFromAxisAngle(X, st.nod));
    bone.head.quaternion.copy(q1.copy(neckQ).invert()).multiply(dq).multiply(rest.head.q);
    // arms, after the lean: shoulder fixed to the body, hand on its grip, elbow where the two lengths allow
    for (const s of ['L', 'R']) {
      const a = arm[s], up = bone['upper' + s], fo = bone['fore' + s];
      about(S.copy(rest['upper' + s].p), rest.spine.p);
      sw.updateMatrix(); G.copy(gripLocal[s]).applyMatrix4(sw.matrix);
      dir.subVectors(G, S); const far = dir.length(), d = clamp(far, Math.abs(a.l1 - a.l2) + 0.005, a.l1 + a.l2 - 0.002); dir.divideScalar(far || 1);
      const along = (a.l1 * a.l1 + d * d - a.l2 * a.l2) / (2 * d), out = Math.sqrt(Math.max(0, a.l1 * a.l1 - along * along));
      // The elbow hangs below the line from shoulder to hand and only a little outwards, as a driver's does in the narrow
      // tub. (In the model's own rest pose the elbows are out wide, through the cockpit sides.)
      pole.set(s === 'L' ? ELBOW_OUT : -ELBOW_OUT, -1, 0).applyQuaternion(lean); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      E.copy(S).addScaledVector(dir, along).addScaledVector(pole, out);
      q1.setFromUnitVectors(a.u, v.subVectors(E, S).normalize()).multiply(rest['upper' + s].q);      // the upper arm, in the body's frame
      up.quaternion.copy(q2.copy(spineQ).invert()).multiply(q1);
      v.copy(S).addScaledVector(dir, d).sub(E).normalize();                                          // elbow to hand
      q2.setFromUnitVectors(a.f, v).multiply(dq.setFromAxisAngle(a.f, clamp(wheelAngle * a.twist * 0.7, -1.6, 1.6))).multiply(rest['fore' + s].q); // the fist turns with the rim
      fo.quaternion.copy(q1.invert()).multiply(q2);
    }
  }
  return { update, eye, showHelmet(on) { for (const h of helmet) h.visible = on; } };
}
