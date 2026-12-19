// Driving cameras (the set the official F1 game offers) and the cameras used around the menus and before a start.
import * as THREE from 'three';
import { wrapPi, locate } from './track.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// The cameras and their order are the official F1 game's (F1 25): TV pod, TV pod offset, near chase, far chase, wing,
// nose, nose (alt), cockpit. The game publishes no positions; tools/reference/cameras.md has the numbers measured from
// its footage and from the FIA camera rules, and how sure each one is.
// Positions are in metres: x to the car's left, y above the ground, z forward of the point midway between the axles,
// for a real-size car with a 3.6 m wheelbase. driveCams() fits them to the car model in use: z is scaled to the model's
// wheelbase and each onboard camera is lifted until it clears the bodywork under it.
const ONBOARD = [ // id, name, [x, y, z], tilt down in degrees, motion blur share
  ['tvpod', 'TV pod', [0, 1.02, -0.15], 9, 0.5],
  ['tvpod-offset', 'TV pod offset', [0.22, 1.02, -0.25], 9, 0.5],
  ['wing', 'Wing', [0, 0.45, 3.1], 0, 0.7],
  ['nose', 'Nose', [0, 0.5, 2.4], 1.5, 0.6],
  ['nose-alt', 'Nose (alt)', [0, 0.82, 1.0], 2.5, 0.6],
  ['cockpit', 'Cockpit', [0, 0.84, 0.2], 1, 0.45] // the driver's eyes: inside the cockpit opening, so it is not lifted clear of anything
];
const CHASE = [['chase', 'Near chase', 3.6, 1.45, 6, 6], ['far-chase', 'Far chase', 5.0, 1.66, 4, 8]]; // id, name, metres behind the rear axle, height, tilt down in degrees, how far ahead of the car it looks
const ORDER = ['tvpod', 'tvpod-offset', 'chase', 'far-chase', 'wing', 'nose', 'nose-alt', 'cockpit'];
export const CAM_NAMES = Object.fromEntries([...ONBOARD, ...CHASE].map(c => [c[0], c[1]]));

// info = the car model's measurements (carview.js)
export function driveCams(info) {
  const k = info.wheelbase / 3.6, mid = (info.frontAxleZ + info.rearAxleZ) / 2, rad = d => d * Math.PI / 180, cams = {};
  for (const [id, name, [x, y, z], tilt, blur] of ONBOARD) {
    let zz = mid + z * k; if (id === 'wing') zz = Math.max(zz, info.frontZ + 0.06);
    let yy = id === 'cockpit' ? y : Math.max(y, info.topAt(x, zz) + 0.08);
    if (id === 'cockpit' && info.eye) { yy = info.eye[1]; zz = info.eye[2] + 0.06; } // a car with a driver: at his eyes (his helmet is hidden for this camera)
    cams[id] = { id, name, rigid: true, pos: [x, yy, zz], pitch: -rad(tilt), fov: 52, fovSpeed: 5, blur };
  }
  for (const [id, name, behind, height, tilt, ahead] of CHASE) {
    cams[id] = { id, name, behind, height, ahead, tan: Math.tan(rad(tilt)), fov: 46, fovSpeed: 8, blur: 1 };
  }
  return ORDER.map(id => cams[id]);
}

export function makeCameras(camera, lens) {
  const st = { yaw: 0, h: 0, dist: 6.4, fov: 55, t: 0, lift: 0, v: null, a: 0 }, at = {}, look = new THREE.Vector3(), off = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
  const setFov = (f, snap, dt) => { st.fov += (f - st.fov) * (snap ? 1 : Math.min(1, dt * 3)); if (Math.abs(camera.fov - st.fov) > 0.02) { camera.fov = st.fov; camera.updateProjectionMatrix(); } };

  // car = the game's car state, view = the car model (already placed for this frame)
  // The lowest a camera beside or behind the car may go: 0.45 m above whatever is under it, the road (its height where
  // the camera stands, not where the car is) or the land beside it (ground(x, z), from the world, set by the game).
  const floorAt = (T, x, z, i) => { let g = -1e9; if (T) { locate(T, x, z, i, fl); if (Math.abs(fl.d) < T.halfW + 30) g = T.y[fl.idx]; } if (api.ground) g = Math.max(g, api.ground(x, z)); return g + 0.45; }, fl = {};
  function drive(cam, car, T, view, dt, snap) {
    const sp = Math.hypot(car.vx, car.vy), s01 = clamp(sp / 95, 0, 1);
    st.t += dt;
    // how hard the car speeds up or slows down, from its real change of speed, smoothed: the physics' own figure swings
    // between -11 and +10 m/s² in a cycle of a few frames when the car creeps at 1-3 km/h, which shook the camera
    if (st.v == null || snap || dt <= 0) { st.v = car.vx; st.a = 0; } else { st.a += (clamp((car.vx - st.v) / dt, -45, 16) - st.a) * Math.min(1, dt * 8); st.v = car.vx; }
    const shake = (car.kerb ? 0.03 : 0) + car.hit * 0.25;
    const jx = (Math.sin(st.t * 71) + Math.sin(st.t * 113)) * 0.5 * shake, jy = (Math.sin(st.t * 89) + Math.sin(st.t * 131)) * 0.5 * shake;
    if (cam.rigid) {
      view.root.updateMatrixWorld();
      off.set(cam.pos[0] + jx * 0.3, cam.pos[1] + jy * 0.3, cam.pos[2]).applyMatrix4(view.rig.matrixWorld); camera.position.copy(off);
      e.set(cam.pitch, Math.PI, 0); camera.quaternion.copy(view.root.quaternion).multiply(q.setFromEuler(e)); // pitch below zero looks down
      // Look to apex (cockpit only, the official game's setting, 0-15): the view turns towards the road 35 m ahead, by
      // apex/15 of the way and never more than 0.35 rad, eased, as a driver's eyes go to the corner
      let yaw = 0;
      if (cam.id === 'cockpit' && api.apex > 0 && T) {
        const i = (car.idx + Math.round(35 / T.ds)) % T.N; off.set(T.x[i], T.y[i] + 0.5, T.z[i]).sub(camera.position).applyQuaternion(q.copy(camera.quaternion).invert());
        yaw = clamp(Math.atan2(-off.x, -off.z), -0.6, 0.6) * api.apex / 15;
      }
      st.yaw += (clamp(yaw, -0.35, 0.35) - st.yaw) * (snap ? 1 : Math.min(1, dt * 4)); if (st.yaw) camera.rotateY(st.yaw);
      st.h = car.h;
    } else {
      const drift = sp > 6 ? Math.atan2(car.vy, Math.abs(car.vx)) : 0;
      st.h += wrapPi(car.h + drift * 0.55 - st.h) * (snap ? 1 : Math.min(1, dt * 5.5));
      const fx = Math.sin(st.h), fz = Math.cos(st.h);
      const back = cam.behind - car.axleR; // metres behind the car's position
      st.dist += (back + st.a * 0.022 + s01 * 0.9 - st.dist) * (snap ? 1 : Math.min(1, dt * 4));
      const lift = T.slope[car.idx] * Math.cos(wrapPi(car.h - T.th[car.idx])) * st.dist;
      let cx = car.x - fx * st.dist, cz = car.z - fz * st.dist, up = 0;
      // Keep the camera on the track side of the barrier. When the car is against it there is no room behind the car,
      // so the camera slides along the barrier and rises to look down over the car, and never ends up behind the boards.
      if (T.runL) {
        const pull = () => { locate(T, cx, cz, car.idx, at); const s = Math.sign(at.d) || 1, r = s > 0 ? T.runL[at.idx] : T.runR[at.idx]; if (r < 0.3) return; const over = Math.abs(at.d) - (T.halfW + r - 0.95); if (over > 0) { cx -= T.nx[at.idx] * over * s; cz -= T.nz[at.idx] * over * s; } };
        pull();
        const room = Math.hypot(cx - car.x, cz - car.z) / st.dist;
        up = room < 1 ? (1 - room) * 3.2 : 0;
        if (room < 0.45) { const k = 0.45 * st.dist / (Math.hypot(cx - car.x, cz - car.z) || 1); cx = car.x + (cx - car.x) * k; cz = car.z + (cz - car.z) * k; pull(); }
      }
      st.lift += (up - st.lift) * (snap ? 1 : Math.min(1, dt * 5));
      camera.position.set(cx + fz * jx, car.y + cam.height + st.lift - lift * 0.6 + jy, cz - fx * jx);
      camera.position.y = Math.max(camera.position.y, floorAt(T, camera.position.x, camera.position.z, car.idx)); // never under the road or the land behind the car
      look.set(car.x + fx * cam.ahead, car.y + cam.height - cam.tan * (back + cam.ahead) + lift, car.z + fz * cam.ahead); camera.lookAt(look);
    }
    setFov(cam.fov + s01 * cam.fovSpeed, snap, dt);
    if (lens?.uniforms?.amt) lens.uniforms.amt.value = clamp((sp - 35) / 60, 0, 1) * cam.blur;
  }

  // slow walk around the parked car (title screen and menus). side shifts the car off-centre to leave room for a menu.
  function orbit(car, dt, side = 0) {
    st.t += dt;
    const a = st.t * 0.11 + 2.4, r = 6.9;
    camera.position.set(car.x + Math.sin(car.h + a) * r, car.y + 1.15 + Math.sin(st.t * 0.09) * 0.3, car.z + Math.cos(car.h + a) * r); camera.position.y = Math.max(camera.position.y, floorAt(null, camera.position.x, camera.position.z));
    look.set(car.x, car.y + 0.55, car.z);
    if (side) { off.subVectors(look, camera.position); look.x += -off.z / r * side; look.z += off.x / r * side; }
    camera.lookAt(look); setFov(36, true, dt); if (lens?.uniforms?.amt) lens.uniforms.amt.value = 0;
  }

  // the parked car seen side-on, low, at the right of the frame, drifting a little (the circuit screen)
  function side(car, dt) {
    st.t += dt;
    const a = Math.PI / 2 + Math.sin(st.t * 0.16) * 0.09, r = 10.8;
    camera.position.set(car.x + Math.sin(car.h + a) * r, car.y + 0.8 + Math.sin(st.t * 0.11) * 0.08, car.z + Math.cos(car.h + a) * r); camera.position.y = Math.max(camera.position.y, floorAt(null, camera.position.x, camera.position.z));
    look.set(car.x, car.y + 0.2, car.z);
    off.subVectors(look, camera.position); look.x += off.z / r * 2.3; look.z += -off.x / r * 2.3;
    camera.lookAt(look); setFov(36, true, dt); if (lens?.uniforms?.amt) lens.uniforms.amt.value = 0;
  }

  // helicopter pass along a stretch of the circuit; u runs 0..1 over the shot
  function flyover(T, shot, u) {
    const n = T.N, i0 = Math.floor(shot.from * n), span = shot.span * n, i = (i0 + Math.floor(u * span)) % n, j = (i + Math.floor(shot.lead * n)) % n;
    const side = shot.side, hgt = shot.height + shot.rise * u;
    camera.position.set(T.x[i] + T.nx[i] * side, T.y[i] + hgt, T.z[i] + T.nz[i] * side);
    look.set(T.x[j], T.y[j], T.z[j]); camera.lookAt(look); setFov(shot.fov, true, 0); if (lens?.uniforms?.amt) lens.uniforms.amt.value = 0;
  }

  // low shot from in front of the grid slot, looking back at the car and the lights
  function grid(car, T, u) {
    const fx = Math.sin(car.h), fz = Math.cos(car.h), d = 9 - 4.5 * u, s = 3.2 - 2.4 * u;
    camera.position.set(car.x - fx * d + fz * s, car.y + 0.7 + 0.9 * u, car.z - fz * d - fx * s);
    look.set(car.x + fx * 12, car.y + 1.6, car.z + fz * 12); camera.lookAt(look); setFov(42 + 10 * u, true, 0); if (lens?.uniforms?.amt) lens.uniforms.amt.value = 0;
    st.h = car.h;
  }
  // a fixed trackside camera that turns to follow a car and zooms to keep it about the same size: the TV picture of a car taking the flag
  // with = a second car to keep in the picture (the director's battles): the camera looks between them and widens to fit both
  function tv(spot, car, dt, snap, with_) {
    let mx = car.x, my = car.y, mz = car.z, half = 3.6;
    if (with_) { mx = (car.x + with_.x) / 2; my = (car.y + with_.y) / 2; mz = (car.z + with_.z) / 2; half = Math.hypot(car.x - with_.x, car.z - with_.z) / 2 + 3.6; }
    // where it looks, as an offset from the car shown, eases over about a fifth of a second, so a second car coming into
    // the picture or leaving it is a smooth turn of the camera, never a jump (and the car itself is never lagged behind)
    const ox = mx - car.x, oy = my - car.y, oz = mz - car.z;
    if (snap || !st.tvOff) st.tvOff = { x: ox, y: oy, z: oz }; else { const e = 1 - Math.exp(-dt / 0.2); st.tvOff.x += (ox - st.tvOff.x) * e; st.tvOff.y += (oy - st.tvOff.y) * e; st.tvOff.z += (oz - st.tvOff.z) * e; }
    st.tvAim = { x: car.x + st.tvOff.x, y: car.y + st.tvOff.y, z: car.z + st.tvOff.z };
    const d = Math.hypot(st.tvAim.x - spot.x, st.tvAim.z - spot.z);
    camera.position.set(spot.x, spot.y, spot.z); look.set(st.tvAim.x, st.tvAim.y + 0.5, st.tvAim.z); camera.lookAt(look);
    setFov(clamp(2 * Math.atan(half / Math.max(d, 4)) * 180 / Math.PI, 9, 48), snap, dt); if (lens?.uniforms?.amt) lens.uniforms.amt.value = 0; st.h = car.h; // never narrower than 9 degrees: a long lens flattens the picture
  }
  // Look back (held): from just ahead of the car's nose, above it, facing backwards over the car at the road behind,
  // as the official game's look-back camera
  function back(car, T, dt) {
    const fx = Math.sin(car.h), fz = Math.cos(car.h);
    camera.position.set(car.x + fx * 3.4, car.y + 1.25, car.z + fz * 3.4); camera.position.y = Math.max(camera.position.y, floorAt(T, camera.position.x, camera.position.z, car.idx));
    look.set(car.x - fx * 14, car.y + 0.55, car.z - fz * 14); camera.lookAt(look); setFov(62, true, dt); if (lens?.uniforms?.amt) lens.uniforms.amt.value = 0;
  }
  const api = { drive, back, orbit, side, flyover, grid, tv, ground: null, apex: 4, mirrors: null, reset(car) { st.h = car.h; st.dist = 6.4; st.lift = 0; } };
  return api;
}
