// How a game car looks while it moves, on top of how it is loaded (carview.js):
//   - wheels that blur with their own spin, where the files' wheels are drawn pin-sharp at any speed;
//   - the steering wheel's screen showing the player's gear, speed, lap and revs;
//   - a driver shaded as a rounded figure, where the files' driver is shaded facet by facet;
//   - the red rear light, which flashes while the car is slowing from speed.
// The eleven cars name their parts differently, so each part is found by what it is called roughly (lcd, rear_light) or
// by where it hangs (under the wheel nodes, under the steering wheel).
import * as THREE from 'three';

const smooth = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// ── Wheels ──
// A wheel turning fast is seen as rings: each distance from the axle shows the average of everything at that distance.
// So each wheel is drawn once from each side with no lighting, the picture is averaged round its rings into a strip
// (colour by distance from the axle), and the wheel's materials are told to fade from their own picture to that strip
// as the car gathers speed. The spokes are also shaded as one flat disc, or their lit edges would still show them.
const BINS = 32, PX = 64;
function ringStrip(renderer, parts, R) {
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.01, R * 6), rt = new THREE.WebGLRenderTarget(PX, PX), px = new Uint8Array(PX * PX * 4), data = new Uint8Array(BINS * 2 * 4);
  const plain = new Map(), flat = m => plain.get(m) || plain.set(m, new THREE.MeshBasicMaterial({ map: m.map, color: m.color, side: THREE.DoubleSide, toneMapped: false })).get(m);
  for (const { mesh, toWheel } of parts) { const c = new THREE.Mesh(mesh.geometry, Array.isArray(mesh.material) ? mesh.material.map(flat) : flat(mesh.material)); c.matrixAutoUpdate = false; c.matrix.copy(toWheel); scene.add(c); }
  const was = renderer.getRenderTarget(), col = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  renderer.setClearColor(0x050505, 1);
  [1, -1].forEach((side, row) => { // +x face first: the strip's upper half
    cam.position.set(side * R * 3, 0, 0); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(rt, 0, 0, PX, PX, px);
    const sum = new Float64Array(BINS * 3), n = new Uint32Array(BINS);
    for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const r = Math.hypot(x + 0.5 - PX / 2, y + 0.5 - PX / 2) / (PX / 2), k = Math.floor(r * BINS); if (k >= BINS) continue; const i = (y * PX + x) * 4; sum[k * 3] += px[i]; sum[k * 3 + 1] += px[i + 1]; sum[k * 3 + 2] += px[i + 2]; n[k]++; }
    for (let k = 0; k < BINS; k++) { const o = (row * BINS + k) * 4, d = Math.max(1, n[k]); data[o] = sum[k * 3] / d; data[o + 1] = sum[k * 3 + 1] / d; data[o + 2] = sum[k * 3 + 2] / d; data[o + 3] = 255; }
  });
  renderer.setRenderTarget(was); renderer.setClearColor(col, alpha); rt.dispose(); for (const m of plain.values()) m.dispose();
  const tex = new THREE.DataTexture(data, BINS, 2, THREE.RGBAFormat); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true; return tex;
}
function spinning(m, u) {
  const o = m.clone();
  o.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uToWheel;\nuniform vec3 uAxle;\nvarying vec3 vWheel;\nvarying vec3 vAxle;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWheel = (uToWheel * vec4(position, 1.0)).xyz;\nvAxle = normalize(normalMatrix * uAxle);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSpin;\nuniform float uWheelR;\nuniform sampler2D uRings;\nvarying vec3 vWheel;\nvarying vec3 vAxle;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat wr = clamp(length(vWheel.yz) / uWheelR, 0.0, 1.0);\nvec3 wring = texture2D(uRings, vec2(wr, vWheel.x > 0.0 ? 0.25 : 0.75)).rgb;\nfloat wface = uSpin * (1.0 - smoothstep(0.5, 0.66, wr));\ndiffuseColor.rgb = mix(diffuseColor.rgb, wring, uSpin);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.8, wface);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, wface);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, vAxle * (dot(vAxle, vViewPosition) < 0.0 ? -1.0 : 1.0), wface));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(totalEmissiveRadiance, emissive * wring, uSpin);');
  };
  o.customProgramCacheKey = () => 'wheel-spin'; return o;
}
// wheels = carview.js's four { spin (the group that turns), radius }. Returns set(speed in m/s), or null if the wheels could not be read.
export function spinBlur(wheels, renderer) {
  const uSpin = { value: 0 }, inv = new THREE.Matrix4();
  try {
    for (const w of wheels) {
      w.spin.updateWorldMatrix(true, true); inv.copy(w.spin.matrixWorld).invert();
      const parts = []; w.spin.traverse(o => { if (o.isMesh) parts.push({ mesh: o, toWheel: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) }); });
      if (!parts.length) continue;
      const rings = ringStrip(renderer, parts, w.radius); w.rings = rings; // also the far wheels' rings (carlod.js)
      for (const { mesh, toWheel } of parts) {
        const axle = new THREE.Vector3(1, 0, 0).transformDirection(new THREE.Matrix4().copy(toWheel).invert()); // the axle, as this mesh sees it
        const u = { uSpin, uWheelR: { value: w.radius }, uRings: { value: rings }, uToWheel: { value: toWheel }, uAxle: { value: axle } };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m => spinning(m, u)) : spinning(mesh.material, u);
      }
    }
  } catch { return null; }
  return v => { uSpin.value = smooth(Math.abs(v), 5, 28); }; // sharp at walking pace, all rings from about 100 km/h
}
// A whole wheel as one mesh showing only its rings: what spinning() shows at full speed, for a car a little way off
// (carlod.js). The mesh is in the wheel's own frame, axle along x. base = one of the wheel's own materials.
export function ringWheel(rings, R, base) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, side: base ? base.side : THREE.FrontSide }); m.name = 'lod-ring-wheel';
  if (base && base.emissiveMap) { m.emissive.setScalar(1); m.emissiveIntensity = base.emissiveIntensity; }
  const u = { uRings: { value: rings }, uWheelR: { value: R } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWheel;\nvarying vec3 vAxle;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWheel = position;\nvAxle = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWheelR;\nuniform sampler2D uRings;\nvarying vec3 vWheel;\nvarying vec3 vAxle;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat wr = clamp(length(vWheel.yz) / uWheelR, 0.0, 1.0);\nvec3 wring = texture2D(uRings, vec2(wr, vWheel.x > 0.0 ? 0.25 : 0.75)).rgb;\nfloat wface = 1.0 - smoothstep(0.5, 0.66, wr);\ndiffuseColor.rgb = wring;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.8, wface);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, vAxle * (dot(vAxle, vViewPosition) < 0.0 ? -1.0 : 1.0), wface));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = emissive * wring;');
  };
  m.customProgramCacheKey = () => 'ring-wheel'; return m;
}

// ── The steering wheel's screen ──
// A lit panel laid just over the model's own (dead) screen, found by its material's name. Its place, size and which
// way is up are worked out from the screen's own shape: it faces the driver, it is wider than it is tall, and up is up.
export function wheelScreen(sw, body) {
  if (!sw) return null;
  sw.updateWorldMatrix(true, true); body.updateWorldMatrix(true, false);
  const inv = new THREE.Matrix4().copy(sw.matrixWorld).invert(), rel = new THREE.Matrix4(), pts = [], v = new THREE.Vector3();
  sw.traverse(o => {
    if (!o.isMesh) return; const mats = [].concat(o.material), g = o.geometry, p = g.attributes.position, idx = g.index;
    const ranges = mats.length > 1 ? g.groups.filter(gr => /lcd/i.test(mats[gr.materialIndex].name)).map(gr => [gr.start, gr.count]) : /lcd/i.test(mats[0].name) ? [[0, idx ? idx.count : p.count]] : [];
    rel.multiplyMatrices(inv, o.matrixWorld);
    for (const [a, n] of ranges) for (let i = a; i < a + n; i++) pts.push(v.fromBufferAttribute(p, idx ? idx.getX(i) : i).applyMatrix4(rel).clone());
  });
  if (pts.length < 3) return null;
  const box = new THREE.Box3().setFromPoints(pts), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  // the three directions of the wheel node, sorted by how far the screen reaches along each: thinnest = the way it faces
  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((a, k) => ({ a, len: size.getComponent(k) })).sort((p, q) => q.len - p.len);
  const toBody = new THREE.Matrix4().copy(body.matrixWorld).invert().multiply(sw.matrixWorld), inBody = a => a.clone().transformDirection(toBody);
  const right = axes[0].a.clone(), up = axes[1].a.clone(), face = axes[2].a.clone();
  if (inBody(face).z > 0) face.negate();        // towards the driver, who sits behind the wheel
  if (inBody(up).y < 0) up.negate();
  if (new THREE.Vector3().crossVectors(right, up).dot(face) < 0) right.negate();
  const W = axes[0].len, H = axes[1].len, cv = document.createElement('canvas'); cv.width = 256; cv.height = Math.max(64, Math.round(256 * H / W));
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  panel.matrixAutoUpdate = false; panel.matrix.makeBasis(right, up, face).setPosition(c.clone().addScaledVector(face, axes[2].len / 2 + 0.0015)); panel.name = 'wheel-screen'; panel.visible = false; sw.add(panel);
  const x = cv.getContext('2d'), w = cv.width, h = cv.height; let shown = '';
  // gear = a number, 'N' or 'R'; kmh; lap = '2/3' or ''; revs = 0 to 1
  return ({ gear, kmh, lap, revs }) => {
    const lit = Math.round(revs * 12), key = gear + '|' + kmh + '|' + lap + '|' + lit; if (key === shown) return; shown = key; panel.visible = true;
    x.fillStyle = '#04070d'; x.fillRect(0, 0, w, h); x.textBaseline = 'middle'; x.textAlign = 'center';
    x.fillStyle = '#7dffa0'; x.font = `900 ${Math.round(h * 0.6)}px Archivo, Helvetica, Arial, sans-serif`; x.fillText(String(gear), w / 2, h * 0.42);
    x.fillStyle = '#f2f1ed'; x.font = `700 ${Math.round(h * 0.2)}px Archivo, Helvetica, Arial, sans-serif`; x.fillText(String(kmh), w * 0.17, h * 0.36); if (lap) x.fillText(lap, w * 0.83, h * 0.36);
    x.fillStyle = '#9aa0ad'; x.font = `600 ${Math.round(h * 0.1)}px Archivo, Helvetica, Arial, sans-serif`; x.fillText('KM/H', w * 0.17, h * 0.55); if (lap) x.fillText('LAP', w * 0.83, h * 0.55);
    for (let i = 0; i < 12; i++) { x.fillStyle = i >= lit ? '#1c212b' : i < 7 ? '#3fd16b' : i < 10 ? '#ffcf3a' : '#ff3048'; x.fillRect(w * (0.06 + i * 0.075), h * 0.8, w * 0.058, h * 0.12); }
    tex.needsUpdate = true;
  };
}

// ── The driver ──
// The files' driver has a separate corner at every face, each with that face's own direction, so light falls on it facet
// by facet. Here corners that share a place share one direction (the average of the faces meeting there that lie within
// 75 degrees of each other, so a real edge stays an edge). The hands, which hold the wheel at the two grip marks, are
// darkened into gloves, and the suit gives off some light of its own colour: it sits in the cockpit's shadow, where the
// game has no light to bounce off the bodywork, and was near black.
export function roundDriver(body) {
  body.updateWorldMatrix(true, true);
  const grips = ['grip_L', 'grip_R'].map(n => body.getObjectByName(n)).filter(Boolean).map(o => o.getWorldPosition(new THREE.Vector3())), at3 = new THREE.Vector3();
  body.traverse(o => {
    if (!o.isSkinnedMesh) return; const g = o.geometry, p = g.attributes.position, n = g.attributes.normal, idx = g.index; if (!p || !n) return;
    if (grips.length && !/helmet/i.test(o.material.name)) {
      const col = new Float32Array(p.count * 3);
      for (let v = 0; v < p.count; v++) { o.getVertexPosition(v, at3).applyMatrix4(o.matrixWorld); const d = Math.min(...grips.map(q => q.distanceTo(at3))), k = 0.12 + 0.88 * smooth(d, 0.1, 0.14); col[v * 3] = col[v * 3 + 1] = col[v * 3 + 2] = k; } // within a hand's length of a grip: glove
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); o.material.vertexColors = true; o.material.emissiveIntensity = Math.max(o.material.emissiveIntensity, 0.3); o.material.needsUpdate = true;
    }
    const at = new Map(), face = new Float32Array(p.count * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), fn = new THREE.Vector3(), tri = idx ? idx.count : p.count;
    for (let t = 0; t < tri; t += 3) { // each corner's own face direction, weighted by the face's size
      const i = [0, 1, 2].map(k => idx ? idx.getX(t + k) : t + k);
      a.fromBufferAttribute(p, i[0]); b.fromBufferAttribute(p, i[1]); c.fromBufferAttribute(p, i[2]); fn.crossVectors(b.sub(a), c.sub(a));
      for (const v of i) { face[v * 3] += fn.x; face[v * 3 + 1] += fn.y; face[v * 3 + 2] += fn.z; }
    }
    for (let v = 0; v < p.count; v++) { const k = Math.round(p.getX(v) * 2000) + ',' + Math.round(p.getY(v) * 2000) + ',' + Math.round(p.getZ(v) * 2000); (at.get(k) || at.set(k, []).get(k)).push(v); }
    const out = new Float32Array(p.count * 3), me = new THREE.Vector3(), other = new THREE.Vector3(), sum = new THREE.Vector3();
    for (const group of at.values()) for (const v of group) {
      me.set(face[v * 3], face[v * 3 + 1], face[v * 3 + 2]).normalize(); sum.set(0, 0, 0);
      for (const q of group) { other.set(face[q * 3], face[q * 3 + 1], face[q * 3 + 2]); if (me.dot(fn.copy(other).normalize()) > 0.26) sum.add(other); }
      sum.normalize(); out[v * 3] = sum.x; out[v * 3 + 1] = sum.y; out[v * 3 + 2] = sum.z;
    }
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  });
}

// ── The rear lights ──
// As on the 2026 cars: the centre light on the crash structure and a thin red LED strip on each rear-wing endplate,
// all flashing together while the car slows from speed (the real ones flash while the car recovers energy, which it does
// most under braking). Lit dimly otherwise. Clean, solid shapes that read from several lengths back, no glow.
// The endplates are found from the body's own shape: the rearmost, highest parts, at their widest. Returns update(c, dt), or null.
const TEST = typeof location !== 'undefined' && /[?&]lighttest/.test(location.search); // the lights held on, for pictures
export function rearLight(body) {
  const mats = new Set(); body.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (/^rear_light/i.test(m.name)) mats.add(m); });
  for (const m of mats) { m.emissive = new THREE.Color(0xff1408); m.emissiveMap = null; m.emissiveIntensity = 1.4; m.needsUpdate = true; }
  const strip = new THREE.MeshBasicMaterial({ color: 0x3a0604, toneMapped: false }), plates = endplates(body);
  for (const p of plates) { const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, 0.012), strip); m.position.copy(p.at); m.userData.strip = true; body.add(m); }
  if (!mats.size && !plates.length) return null;
  const DIM = new THREE.Color(0x3a0604), ON = new THREE.Color(1, 0.035, 0.02).multiplyScalar(1.7);
  let t = 0;
  return (c, dt) => {
    t += dt; const slowing = TEST || ((c.ax || 0) < -3 && Math.abs(c.vx) > 20), on = TEST || (slowing && !(Math.floor(t * 8) % 2));
    for (const m of mats) m.emissiveIntensity = slowing ? (on ? 14 : 0.3) : 1.4;
    strip.color.copy(on ? ON : DIM);
  };
}
function endplates(body) {
  body.updateWorldMatrix(true, true); const inv = new THREE.Matrix4().copy(body.matrixWorld).invert(), rel = new THREE.Matrix4(), v = new THREE.Vector3(), pts = [];
  body.traverse(o => { if (!o.isMesh || /driver|helmet|steering/i.test(o.name)) return; rel.multiplyMatrices(inv, o.matrixWorld); const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i += 2) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(rel).clone()); });
  if (!pts.length) return [];
  let zMin = Infinity, yMax = -Infinity; for (const p of pts) { zMin = Math.min(zMin, p.z); yMax = Math.max(yMax, p.y); }
  const wing = pts.filter(p => p.z < zMin + 0.45 && p.y > yMax - 0.45); if (wing.length < 20) return [];
  const out = [];
  for (const side of [1, -1]) { // each side on its own: the two endplates are not always exact mirror images
    let xMax = 0; for (const p of wing) if (p.x * side > xMax) xMax = p.x * side; if (xMax < 0.2) continue;
    const e = wing.filter(p => p.x * side > xMax - 0.03); if (e.length < 4) continue;
    let y0 = Infinity, y1 = -Infinity, z0 = Infinity; for (const p of e) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); z0 = Math.min(z0, p.z); }
    const h = Math.min(0.32, Math.max(0.1, (y1 - y0) * 0.55));
    out.push({ at: new THREE.Vector3(side * (xMax - 0.012), (y0 + y1) / 2, z0 - 0.008), w: 0.022, h });
  }
  return out;
}
