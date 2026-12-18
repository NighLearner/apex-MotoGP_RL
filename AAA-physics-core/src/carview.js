// Minimal primitive debug representation of a car, sized strictly from the physics config (public/torcs/apex-f1.xml).
// Zero GLB loading, zero textures, zero shadows, zero mesh-bounding-box measurement.
import * as THREE from 'three';

export const CAR_COLLIDER = Object.freeze({
  length: 5.53,
  width: 1.90,
  overallWidth: 1.96,
  height: 1.08,
  frontZ: 2.765,
  rearZ: -2.765,
  frontAxleZ: 1.4965,
  rearAxleZ: -2.0365,
  wheelbase: 3.533,
  frontTrackHalf: 0.7995,
  rearTrackHalf: 0.763,
  frontTyreWidth: 0.305,
  rearTyreWidth: 0.405,
  wheelRadius: 0.358,
  eye: [0, 0.78, -0.25]
});

const TEAM_COLORS = {
  ferrari: 0xe8002d,
  mclaren: 0xff8000,
  mercedes: 0x27f4d2,
  'red-bull-racing': 0x3671c6,
  'aston-martin': 0x229971,
  alpine: 0x00a1e8,
  williams: 0x1868db,
  'racing-bulls': 0x6692ff,
  haas: 0xb6babd,
  audi: 0xa3a8ad,
  cadillac: 0x6e7a85
};

const WHEEL_SPECS = [
  { key: 'FL', front: true, x: CAR_COLLIDER.frontTrackHalf, z: CAR_COLLIDER.frontAxleZ, w: CAR_COLLIDER.frontTyreWidth },
  { key: 'FR', front: true, x: -CAR_COLLIDER.frontTrackHalf, z: CAR_COLLIDER.frontAxleZ, w: CAR_COLLIDER.frontTyreWidth },
  { key: 'RL', front: false, x: CAR_COLLIDER.rearTrackHalf, z: CAR_COLLIDER.rearAxleZ, w: CAR_COLLIDER.rearTyreWidth },
  { key: 'RR', front: false, x: -CAR_COLLIDER.rearTrackHalf, z: CAR_COLLIDER.rearAxleZ, w: CAR_COLLIDER.rearTyreWidth }
];

const TORCS_WHEEL = [1, 0, 3, 2]; // FL, FR, RL, RR -> TORCS FR, FL, RR, RL
const EASE = 0.05;

export const carRenderer = () => {};

function topAt(x, z) {
  if (Math.abs(x) > CAR_COLLIDER.width * 0.5 || z < CAR_COLLIDER.rearZ || z > CAR_COLLIDER.frontZ) return 0;
  if (z > 1.2) return 0.38;
  if (z > -1.2) return 0.92;
  return 0.98;
}

export async function loadCar(id, colorHex) {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  const body = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.add(rig);
  rig.add(body);

  const color = typeof colorHex === 'number' ? colorHex : (TEAM_COLORS[id] || 0x4cc9f0);
  const bodyMat = new THREE.MeshBasicMaterial({ color });
  const wireMat = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35 });
  const wheelMat = new THREE.MeshBasicMaterial({ color: 0x1e222a });
  const spokeMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, wireframe: true });

  // Main chassis primitive + full physics collider wireframe box
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, CAR_COLLIDER.length - 0.5), bodyMat);
  chassis.position.set(0, 0.32, -0.1);
  body.add(chassis);

  const frontWing = new THREE.Mesh(new THREE.BoxGeometry(CAR_COLLIDER.width, 0.10, 0.55), bodyMat);
  frontWing.position.set(0, 0.14, CAR_COLLIDER.frontZ - 0.275);
  body.add(frontWing);

  const rearWing = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.26, 0.42), bodyMat);
  rearWing.position.set(0, 0.85, CAR_COLLIDER.rearZ + 0.22);
  body.add(rearWing);

  const colliderWire = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_COLLIDER.overallWidth, CAR_COLLIDER.height, CAR_COLLIDER.length),
    wireMat
  );
  colliderWire.position.set(0, CAR_COLLIDER.height * 0.5, 0);
  colliderWire.name = 'collider-box';
  body.add(colliderWire);

  const wheels = WHEEL_SPECS.map(spec => {
    const steer = new THREE.Group();
    const spin = new THREE.Group();
    steer.position.set(spec.x, CAR_COLLIDER.wheelRadius, spec.z);
    steer.add(spin);
    rig.add(steer);

    const cylGeo = new THREE.CylinderGeometry(CAR_COLLIDER.wheelRadius, CAR_COLLIDER.wheelRadius, spec.w, 12);
    cylGeo.rotateZ(Math.PI / 2);
    spin.add(new THREE.Mesh(cylGeo, wheelMat));
    spin.add(new THREE.Mesh(cylGeo, spokeMat));

    return {
      steer,
      spin,
      full: spin,
      front: spec.front,
      radius: CAR_COLLIDER.wheelRadius,
      baseY: CAR_COLLIDER.wheelRadius,
      shown: null
    };
  });

  const info = {
    frontZ: CAR_COLLIDER.frontZ,
    rearZ: CAR_COLLIDER.rearZ,
    frontAxleZ: CAR_COLLIDER.frontAxleZ,
    rearAxleZ: CAR_COLLIDER.rearAxleZ,
    wheelbase: CAR_COLLIDER.wheelbase,
    topAt,
    eye: [...CAR_COLLIDER.eye]
  };

  let size = 0;

  function update(c, T, dt = 0) {
    root.position.set(c.x, c.y, c.z);
    root.rotation.set(c.pitch, c.h, c.roll);
    if (!size) {
      size = (c.axleF - c.axleR) / info.wheelbase;
      rig.scale.setScalar(size);
    }
    rig.position.z = (c.axleF + c.axleR) / 2 - size * (info.frontAxleZ + info.rearAxleZ) / 2;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const k = TORCS_WHEEL[i];
      w.spin.rotation.x = c.wrot[k] * (c.wradius ? c.wradius[k] / (w.radius * size) : 1);
      if (w.front) {
        const t = c.wsteer[k];
        w.shown = dt > 0 && w.shown != null && Math.abs(t - w.shown) < 0.6
          ? w.shown + (t - w.shown) * (1 - Math.exp(-dt / EASE))
          : t;
        w.steer.rotation.y = w.shown;
      }
      w.steer.position.y = w.baseY + c.wz[k] / size;
    }
  }

  return {
    root,
    rig,
    body,
    wheels,
    info,
    driver: null,
    update,
    screen() {},
    plain() {},
    lod: null
  };
}
