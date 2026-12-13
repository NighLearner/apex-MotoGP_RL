// What the player sees of a slipstream (the tow itself is TORCS's rule in torcs/aero.js): pale streaks of air running
// back past the car while it sits in another car's wake, stronger the stronger the tow. The streaks live in the car's
// own frame (+z forward), hung on the car's root, so they lean and turn with it; each runs from ahead of the nose to
// behind the tail and starts again. 44 streaks, each two thin crossed strips: nothing a frame rate would notice.
import * as THREE from 'three';

const N = 44, AHEAD = 16, BEHIND = 4, WIDE = 1.5, LOW = 0.15, HIGH = 1.5;

export function makeTow() {
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 64; const x = cv.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.35, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 4, 64); // bright behind its head, fading to a tail
  const strip = new THREE.PlaneGeometry(0.022, 1).rotateX(Math.PI / 2), cross = strip.clone().rotateZ(Math.PI / 2); // lying along z; and the same on its edge
  const geo = new THREE.BufferGeometry(), pos = [...strip.attributes.position.array, ...cross.attributes.position.array], uv = [...strip.attributes.uv.array, ...cross.attributes.uv.array], idx = [...strip.index.array, ...[...cross.index.array].map(i => i + 4)];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), color: 0xdfeaff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true });
  const mesh = new THREE.InstancedMesh(geo, mat, N); mesh.frustumCulled = false; mesh.visible = false; mesh.name = 'slipstream'; mesh.renderOrder = 5;
  const s = Array.from({ length: N }, (_, k) => ({ x: 0, y: 0, z: -BEHIND + (AHEAD + BEHIND) * k / N, len: 2, pace: 1 })), m = new THREE.Matrix4(), rnd = (a, b) => a + Math.random() * (b - a);
  const fresh = (p, z) => { p.x = rnd(-WIDE, WIDE); p.y = rnd(LOW, HIGH); p.z = z; p.len = rnd(1.6, 4.2); p.pace = rnd(0.75, 1.25); };
  for (const p of s) fresh(p, p.z);
  // strength 0 to 1; speed = the car's, m/s (the air comes back past the car at about that); dt seconds
  function update(strength, speed, dt) {
    mat.opacity = 0.42 * strength; mesh.visible = strength > 0.01; if (!mesh.visible) return;
    for (let k = 0; k < N; k++) {
      const p = s[k]; p.z -= Math.max(20, speed) * 0.55 * p.pace * dt; if (p.z < -BEHIND) fresh(p, AHEAD + rnd(0, 4));
      m.makeScale(1, 1, p.len).setPosition(p.x, p.y, p.z); mesh.setMatrixAt(k, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, update };
}
