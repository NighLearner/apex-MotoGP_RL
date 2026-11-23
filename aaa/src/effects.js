// What the cars throw up: tyre smoke when a tyre slides or locks, dust when wheels are on the grass, and sparks from
// under the floor at speed, over kerbs and against a barrier. Each is a pool of soft round dots; nothing here touches
// the physics. One set serves every car on the track.
import * as THREE from 'three';

function dots(scene, count, additive) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(count * 3), tint = new Float32Array(count * 4), size = new Float32Array(count);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 4).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { scale: { value: 800 } },
    vertexShader: 'attribute vec4 tint; attribute float size; uniform float scale; varying vec4 vTint; void main() { vTint = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size * scale / max(0.3, -mv.z); }',
    fragmentShader: `varying vec4 vTint; void main() { vec2 p = gl_PointCoord - 0.5; float d = dot(p, p) * 4.0; if (d > 1.0) discard; float a = 1.0 - d; gl_FragColor = vec4(vTint.rgb, vTint.a * ${additive ? 'a' : 'a * a'}); }` });
  const mesh = new THREE.Points(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.name = 'effects'; scene.add(mesh);
  // each dot: where it is, how it moves, how old it is, how long it lasts, its size at birth and at the end, colour, strength;
  // weight = how fast it falls (smoke has a little less than none and rises)
  const P = new Float32Array(count * 14), fall = new Float32Array(count); let next = 0;
  return {
    mat, add(x, y, z, vx, vy, vz, life, s0, s1, r, gr, b, a, weight) { const o = next * 14; fall[next] = weight; next = (next + 1) % count; P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = vx; P[o + 4] = vy; P[o + 5] = vz; P[o + 6] = 0; P[o + 7] = life; P[o + 8] = s0; P[o + 9] = s1; P[o + 10] = r; P[o + 11] = gr; P[o + 12] = b; P[o + 13] = a; },
    step(dt, drag) {
      for (let i = 0; i < count; i++) {
        const o = i * 14, life = P[o + 7]; if (!(life > 0)) { size[i] = 0; continue; }
        const age = P[o + 6] += dt; if (age >= life) { P[o + 7] = 0; size[i] = 0; continue; }
        const k = age / life, slow = Math.exp(-drag * dt); P[o + 3] *= slow; P[o + 5] *= slow; P[o + 4] = P[o + 4] * slow - fall[i] * dt;
        P[o] += P[o + 3] * dt; P[o + 1] += P[o + 4] * dt; P[o + 2] += P[o + 5] * dt;
        pos[i * 3] = P[o]; pos[i * 3 + 1] = P[o + 1]; pos[i * 3 + 2] = P[o + 2]; size[i] = P[o + 8] + (P[o + 9] - P[o + 8]) * Math.sqrt(k);
        tint[i * 4] = P[o + 10]; tint[i * 4 + 1] = P[o + 11]; tint[i * 4 + 2] = P[o + 12]; tint[i * 4 + 3] = P[o + 13] * Math.min(1, age / 0.08) * (1 - k) * (1 - k);
      }
      g.attributes.position.needsUpdate = g.attributes.tint.needsUpdate = g.attributes.size.needsUpdate = true;
    }
  };
}

export function makeEffects(scene) {
  const soft = dots(scene, 700, false), hot = dots(scene, 900, true);
  const mem = new WeakMap(), R = Math.random;
  // cars = the cars' physics states; camera and the picture's height in pixels size the dots
  function update(dt, cars, camera, pixelsHigh) {
    if (!(dt > 0)) return; dt = Math.min(dt, 0.05);
    soft.mat.uniforms.scale.value = hot.mat.uniforms.scale.value = pixelsHigh / (2 * Math.tan(camera.fov * Math.PI / 360));
    for (const c of cars) {
      let m = mem.get(c); if (!m) mem.set(c, m = { smoke: 0, dust: 0, spark: 0, wait: 1 + R() * 3, burst: 0 });
      const sh = Math.sin(c.h), ch = Math.cos(c.h), wx = sh * c.vx + ch * c.vy, wz = ch * c.vx - sh * c.vy, sp = Math.hypot(c.vx, c.vy); // forward is (sh, ch), the car's left is (ch, -sh)
      const at = (ahead, left, out) => { out[0] = c.x + sh * ahead + ch * left; out[1] = c.z + ch * ahead - sh * left; return out; }, q = m.q || (m.q = [0, 0]);
      // tyre smoke: rear tyres spinning or sliding, front tyres locked under braking
      for (const [slip, ahead] of [[c.slipR, c.axleR], [c.slipF, c.axleF]]) {
        const much = Math.min(1, Math.max(0, slip - 1.05) * 1.8) * (sp > 5 || ahead === c.axleR ? 1 : 0); if (much <= 0 || c.grassWheels > 2) continue;
        for (m.smoke += much * 70 * dt; m.smoke >= 1; m.smoke--) { at(ahead - 0.3, R() < 0.5 ? 0.8 : -0.8, q);
          const k = 0.75 + R() * 0.2; soft.add(q[0], c.y + 0.12, q[1], wx * 0.3 + (R() - 0.5) * 1.2, 0.5 + R() * 0.9, wz * 0.3 + (R() - 0.5) * 1.2, 0.8 + R() * 0.8, 0.5, 2.6 + R(), k, k, k, 0.2 + 0.14 * much, -0.25); }
      }
      // dust and bits of grass from wheels off the road
      if (c.grassWheels > 0 && sp > 5) for (m.dust += Math.min(70, 8 + sp * 1.6) * (c.grassWheels / 4) * dt; m.dust >= 1; m.dust--) { at(c.axleR + (R() < 0.3 ? c.axleF - c.axleR : 0), (c.d > 0 ? 0.8 : -0.8) * (c.grassWheels > 2 && R() < 0.5 ? -1 : 1), q);
        const k = 0.8 + R() * 0.3; soft.add(q[0], c.y + 0.1, q[1], wx * 0.4 + (R() - 0.5) * 2, 0.9 + R() * 1.6, wz * 0.4 + (R() - 0.5) * 2, 1.1 + R() * 1.1, 0.6, 3 + R() * 1.5, 0.47 * k, 0.43 * k, 0.3 * k, 0.42, 0.4); }
      // sparks: in short bursts at high speed, on a kerb at speed, and all the while the car scrapes a barrier
      if (sp > 68 && (m.wait -= dt) < 0) { m.wait = 1.2 + R() * 4; m.burst = 0.25 + R() * 0.35; }
      const rate = (m.burst > 0 ? 520 : 0) + (c.kerb && sp > 35 ? 260 : 0) + (c.hit > 0.3 && sp > 8 ? 420 : 0); m.burst -= dt;
      for (m.spark += rate * dt; m.spark >= 1; m.spark--) { at(c.axleR + 0.4 + R() * 1.6, (R() - 0.5) * 1.1, q);
        const hotness = 0.6 + R() * 0.4; hot.add(q[0], c.y + 0.04, q[1], wx * (0.55 + R() * 0.3) + (R() - 0.5) * 3, 0.6 + R() * 3.2, wz * (0.55 + R() * 0.3) + (R() - 0.5) * 3, 0.3 + R() * 0.5, 0.17, 0.05, 6 * hotness, 3 * hotness * hotness, 0.6 * hotness, 1, 9.8); }
    }
    soft.step(dt, 1.6); hot.step(dt, 0.4);
  }
  return { update };
}
