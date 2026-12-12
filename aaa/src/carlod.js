// Lighter versions of a game car for when it is small on the screen (carview.js builds a car, this file its lighter levels).
// A car is about 45 meshes, drawn once for the picture and once more into the sun's shadow; with ten AI cars that was
// most of the game's draw calls. So each car has three levels, picked by how big it is on the screen:
//   near   the car as loaded, every part;
//   middle the parts that can still be seen (tiny ones such as mirrors, chrome bolts and the steering wheel are left out,
//          the driver is a still copy), the same materials, so paint, logos and the flashing rear light all still work;
//          above about 100 km/h each wheel is one mesh showing its spinning rings (what the full wheel shows at that
//          speed anyway), and the whole car casts its shadow as one mesh;
//   far    the painted bodywork and the logos as they are, everything else (wheels included) one mesh coloured per corner
//          from its own pictures: two to five draws in all.
// The level is chosen while the picture is drawn, from the camera the picture is drawn with (only the game's main camera:
// the mirrors keep what it chose), by the distance the car would be at through a 55-degree lens, with a margin so a car
// at the edge does not flick between two levels.
//   ?nolod        every car always as loaded
//   ?lod=near|mid|far   every car always at that level (for comparing pictures)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ringWheel } from './carlook.js';

const Q = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export const LOD_OFF = Q.has('nolod');
const NEAR = 0, MID = 1, FAR = 2, FORCE = { near: NEAR, mid: MID, far: FAR }[Q.get('lod')];
const TO_MID = 34, TO_FAR = 120, BACK = 0.88;    // metres through a 55-degree lens; BACK: a car goes back up a level only this much nearer
const REF = 1 / Math.tan(27.5 * Math.PI / 180);
const FAST = 29, SLOW = 27;                       // m/s: the full wheels show nothing but rings from 28 m/s (carlook.js spinBlur)
const AREA = 0.15;                                // m2: a part with less surface than this is left out of the middle level
const isPaint = n => /paint|chasis|chassis/i.test(n) && !/driver/i.test(n);
const isLogos = n => /decal|number/i.test(n) && !/sw_/i.test(n);

let MAIN = null; export const lodCamera = c => { MAIN = c; };
const mainCam = () => MAIN || (globalThis.__apx && globalThis.__apx.camera) || null;

// The shadow stand-ins draw nothing in the picture, but three would still send all their triangles through the
// picture's pass. So they are hidden, and shown only while the sun's shadow is drawn: the shadow pass is wrapped once,
// outermost (after shadows.js has wrapped it, since a car is first drawn after its circuit is built).
const ONLY = new Set(), wrapped = new WeakSet();
function shadowOnly(renderer) {
  const sm = renderer.shadowMap; if (wrapped.has(sm)) return; wrapped.add(sm);
  const r = sm.render;
  sm.render = function (...a) { for (const o of ONLY) o.visible = true; try { return r.apply(this, a); } finally { for (const o of ONLY) o.visible = false; } };
}
// shared by every car: the shadow-only stand-in (draws nothing in the picture) and the far level's corner-coloured surface
const CASTER = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }); CASTER.name = 'lod-caster';
const HIDDEN = new THREE.MeshBasicMaterial({ visible: false }); HIDDEN.name = 'lod-hidden';
const FAR_MAT = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.28, side: THREE.DoubleSide });
FAR_MAT.name = 'lod-far';
FAR_MAT.onBeforeCompile = sh => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aLook;\nvarying vec4 vLook;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLook = aLook;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vLook;')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vLook.x;')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vLook.y;')
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = vLook.z;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vColor.rgb * vLook.w;');
};
FAR_MAT.customProgramCacheKey = () => 'car-far';

// A picture's pixels, shrunk to at most 64 x 64 (a far car is a few dozen pixels long: the average colour of an area is
// what shows). Kept per picture.
const pics = new WeakMap();
function pixels(tex) {
  if (!tex || !tex.image) return null; if (pics.has(tex)) return pics.get(tex);
  let p = null;
  try { const img = tex.image, w = Math.max(1, Math.min(64, img.width || 64)), h = Math.max(1, Math.min(64, img.height || 64)), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h); p = { d: x.getImageData(0, 0, w, h).data, w, h, flip: tex.flipY, srgb: tex.colorSpace === THREE.SRGBColorSpace }; } catch { p = null; }
  pics.set(tex, p); return p;
}
const lin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const fract = v => v - Math.floor(v);
function sample(p, u, v, out) { // linear colour of the picture at (u, v)
  const x = Math.min(p.w - 1, Math.floor(fract(u) * p.w)), y = Math.min(p.h - 1, Math.floor(fract(p.flip ? 1 - v : v) * p.h)), i = (y * p.w + x) * 4;
  for (let k = 0; k < 3; k++) { const c = p.d[i + k] / 255; out[k] = p.srgb ? lin(c) : c; } out[3] = p.d[i + 3] / 255; return out;
}

// One geometry per team (it is the same in every copy of a car): every solid part of the car, wheels at rest, in the
// rig's frame, with a colour and a surface (roughness, metal, clear coat, glow) per corner; group 0 = everything but the
// paint, group 1 = the paint (drawn at the far level with its own material, so a player's paint still shows).
const bakes = new Map();
function bake(id, parts) {
  if (bakes.has(id)) return bakes.get(id);
  const pos = [], nor = [], col = [], look = [], idx = [[], []]; let base = 0;
  const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3(), px = [1, 1, 1, 1], px2 = [0, 0, 0, 0];
  const sp = new THREE.Vector3();
  for (const { mesh, rel, paint, ring } of parts) {
    const g = mesh.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const map = U && m.map ? pixels(m.map) : null, rmap = U && m.roughnessMap ? pixels(m.roughnessMap) : null, mmap = U && m.metalnessMap ? pixels(m.metalnessMap) : null;
    const glow = m.emissiveMap && m.emissiveMap === m.map ? m.emissiveIntensity * m.emissive.r : 0, coat = m.clearcoat || 0;
    nm.getNormalMatrix(rel);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(rel); pos.push(v.x, v.y, v.z);
      if (N) n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); else n.set(0, 1, 0); nor.push(n.x, n.y, n.z);
      if (ring) { // a wheel: the colour of its ring at this distance from the axle, as it looks spinning (carlook.js)
        sp.fromBufferAttribute(P, i).applyMatrix4(ring.toSpin); const W = ring.tex.image.width, k = Math.min(W - 1, Math.floor(Math.hypot(sp.y, sp.z) / ring.R * W)), o = ((sp.x > 0 ? 0 : W) + k) * 4, d = ring.tex.image.data;
        col.push(d[o] / 255, d[o + 1] / 255, d[o + 2] / 255);
      } else {
        if (map) sample(map, U.getX(i), U.getY(i), px); else px[0] = px[1] = px[2] = 1;
        col.push(px[0] * m.color.r, px[1] * m.color.g, px[2] * m.color.b);
      }
      const r = (m.roughness ?? 1) * (rmap ? sample(rmap, U.getX(i), U.getY(i), px2)[1] : 1), mt = (m.metalness ?? 0) * (mmap ? sample(mmap, U.getX(i), U.getY(i), px2)[2] : 1);
      look.push(r, mt, coat, glow);
    }
    const ix = g.index, out = idx[paint ? 1 : 0];
    if (ix) for (let i = 0; i < ix.count; i++) out.push(base + ix.getX(i)); else for (let i = 0; i < P.count; i++) out.push(base + i);
    base += P.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('aLook', new THREE.Float32BufferAttribute(look, 4));
  geo.setIndex(base > 65535 ? new THREE.Uint32BufferAttribute(idx[0].concat(idx[1]), 1) : new THREE.Uint16BufferAttribute(idx[0].concat(idx[1]), 1));
  geo.addGroup(0, idx[0].length, 0); geo.addGroup(idx[0].length, idx[1].length, 1);
  geo.computeBoundingSphere(); geo.computeBoundingBox(); geo.name = 'lod-bake-' + id;
  bakes.set(id, geo); return geo;
}

// surface of a mesh's own geometry in the rig's frame, m2
function area(g, rel) {
  const P = g.attributes.position, ix = g.index, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), t = ix ? ix.count : P.count; let s = 0;
  for (let i = 0; i < t; i += 3) {
    a.fromBufferAttribute(P, ix ? ix.getX(i) : i).applyMatrix4(rel); b.fromBufferAttribute(P, ix ? ix.getX(i + 1) : i + 1).applyMatrix4(rel); c.fromBufferAttribute(P, ix ? ix.getX(i + 2) : i + 2).applyMatrix4(rel);
    s += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return s;
}

// A still copy of the skinned driver, posed as it is now, in the rig's frame (same material, so it looks the same).
function stillCopy(s, toRig) {
  const g = s.geometry, P = g.attributes.position, N = g.attributes.normal, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, sk = s.skeleton;
  const pos = new Float32Array(P.count * 3), nor = new Float32Array(P.count * 3), M = new THREE.Matrix4(), B = new THREE.Matrix4(), v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  const bm = sk.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, sk.boneInverses[i]));
  const all = new THREE.Matrix4().multiplyMatrices(toRig, new THREE.Matrix4().copy(s.matrixWorld)); // mesh frame -> rig frame
  for (let i = 0; i < P.count; i++) {
    M.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (!w) continue; const e = bm[SI.getComponent(i, k)].elements, o = M.elements; for (let q = 0; q < 16; q++) o[q] += e[q] * w; }
    B.multiplyMatrices(s.bindMatrixInverse, M).multiply(s.bindMatrix).premultiply(all);
    v.fromBufferAttribute(P, i).applyMatrix4(B); pos.set([v.x, v.y, v.z], i * 3);
    if (N) { nm.getNormalMatrix(B); n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([n.x, n.y, n.z], i * 3); }
  }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  for (const k of ['uv', 'color']) if (g.attributes[k]) out.setAttribute(k, g.attributes[k]);
  if (g.index) out.setIndex(g.index); out.computeBoundingSphere(); return out;
}

// v = { root, rig, body, wheels (each { steer, spin, full (the group holding the loaded wheel) }), driver, sw }
// id = the team. Returns null if this car cannot have the lighter levels.
export function makeLod(v, id) {
  if (LOD_OFF || !id) return null;
  const { rig, body, wheels, driver } = v;
  rig.updateWorldMatrix(true, true);
  const toRig = new THREE.Matrix4().copy(rig.matrixWorld).invert(), under = new Set();
  if (v.sw) v.sw.traverse(o => under.add(o));
  // the driver posed as he sits at rest, hands on the wheel, for the still copy (not the file's own pose, arms out wide)
  if (driver) { driver.update({ delta: 0, ay: 0, ax: 0, vx: 0 }, 0, 1); rig.updateWorldMatrix(true, true); }
  const mid = new THREE.Group(), far = new THREE.Group(); mid.name = 'lod-mid'; far.name = 'lod-far'; mid.visible = far.visible = false;
  const proxy = (m, rel, into, shadow) => { const p = new THREE.Mesh(m.geometry, m.material); p.matrixAutoUpdate = false; p.matrix.copy(rel); p.castShadow = shadow; p.receiveShadow = m.receiveShadow; p.name = 'lod-' + m.name; into.add(p); return p; };
  const parts = [], strips = [], stills = []; let stripMat = null;
  const watch = []; // meshes whose material is checked: if another piece of code has swapped it (the ghost car), the car stays as loaded
  body.traverse(o => {
    if (!o.isMesh || under.has(o)) return;
    const rel = new THREE.Matrix4().multiplyMatrices(toRig, o.matrixWorld);
    if (o.userData.strip) { strips.push(o.geometry.clone().applyMatrix4(rel)); stripMat = o.material; return; }
    const m = Array.isArray(o.material) ? o.material[0] : o.material, name = m.name || '';
    if (o.isSkinnedMesh) {
      const s = new THREE.Mesh(stillCopy(o, toRig), o.material); s.castShadow = false; s.receiveShadow = o.receiveShadow; s.name = 'lod-still-' + name; mid.add(s);
      const chain = []; for (let a = o; a && a !== body; a = a.parent) chain.push(a); stills.push({ s, chain }); return;
    }
    watch.push([o, o.material]);
    const paint = isPaint(name) && !!m.map;
    if (m.transparent) { if (isLogos(name)) { proxy(o, rel, mid, false); proxy(o, rel, far, false); } else if (area(o.geometry, rel) >= AREA) proxy(o, rel, mid, false); return; }
    if (paint || /rear_light/i.test(name) || area(o.geometry, rel) >= AREA) proxy(o, rel, mid, false);
    if (paint) proxy(o, rel, far, true);
    parts.push({ mesh: o, rel, paint });
  });
  if (strips.length) { const s = new THREE.Mesh(mergeGeometries(strips), stripMat); s.name = 'lod-strips'; mid.add(s); }
  // the wheels at rest go into the far level and the shadow stand-in; at speed each wheel is one mesh of rings
  const wheelMeshes = [];
  for (const w of wheels) {
    w.spin.updateWorldMatrix(true, true); const toSpin = new THREE.Matrix4().copy(w.spin.matrixWorld).invert(), geos = [];
    w.full.traverse(o => {
      if (!o.isMesh) return; wheelMeshes.push(o); watch.push([o, o.material]);
      parts.push({ mesh: o, rel: new THREE.Matrix4().multiplyMatrices(toRig, o.matrixWorld), paint: false, ring: w.rings ? { tex: w.rings, R: w.radius, toSpin: new THREE.Matrix4().multiplyMatrices(toSpin, o.matrixWorld) } : null });
      const s = o.geometry; if (!s.attributes.normal) return;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', s.attributes.position); g.setAttribute('normal', s.attributes.normal); if (s.index) g.setIndex(s.index);
      geos.push((s.index ? g.toNonIndexed() : g.clone()).applyMatrix4(new THREE.Matrix4().multiplyMatrices(toSpin, o.matrixWorld)));
    });
    w.ring = null;
    if (w.rings && geos.length) {
      const base = (() => { let b = null; w.full.traverse(o => { if (!b && o.isMesh) b = Array.isArray(o.material) ? o.material[0] : o.material; }); return b; })();
      w.ring = new THREE.Mesh(mergeGeometries(geos), ringWheel(w.rings, w.radius, base));
      w.ring.name = 'lod-ring-wheel'; w.ring.visible = false; w.ring.castShadow = false; w.ring.receiveShadow = true; w.spin.add(w.ring);
    }
  }
  const geo = bake(id, parts);
  const caster = new THREE.Mesh(geo, CASTER); caster.castShadow = true; caster.receiveShadow = false; caster.name = 'lod-caster'; caster.visible = false; ONLY.add(caster); mid.add(caster);
  const flat = new THREE.Mesh(geo, [FAR_MAT, HIDDEN]); flat.castShadow = true; flat.receiveShadow = true; flat.name = 'lod-flat'; far.add(flat);
  rig.add(mid, far);

  const shadowWas = wheelMeshes.map(o => o.castShadow);
  let level = NEAR, ringOn = false, warmIn = null, plainNow = false;
  const st = {
    level: NEAR, speed: 0,
    set plain(on) { plainNow = on; },
    // called while a picture is drawn (carview.js: the car's hook), before the car's own parts are looked at
    pick(cam) {
      const main = mainCam(); if (main && cam !== main) return;
      let L = NEAR;
      if (watch.some(([o, m]) => o.material !== m)) L = NEAR; // its materials were swapped by other code: as loaded
      else if (globalThis.__lodForce !== undefined) L = globalThis.__lodForce; // tools: every car at one level, set from the page
      else if (FORCE !== undefined) L = FORCE;
      else if (cam.isPerspectiveCamera) {
        const e = cam.matrixWorld.elements, r = v.root.matrixWorld.elements, d = Math.hypot(e[12] - r[12], e[13] - r[13], e[14] - r[14]) * REF / cam.projectionMatrix.elements[5];
        L = d >= TO_FAR * (level === FAR ? BACK : 1) ? FAR : d >= TO_MID * (level >= MID ? BACK : 1) ? MID : NEAR;
      }
      if (plainNow && L === NEAR) L = MID;
      const ring = L === MID && (ringOn ? st.speed > SLOW : st.speed > FAST);
      if (L !== level || ring !== ringOn) show(L, ring);
      if (L === MID) for (const { s, chain } of stills) { let on = true; for (let i = 0; i < chain.length; i++) if (!chain[i].visible) { on = false; break; } s.visible = on; }
    },
    // the shaders of the lighter levels made before they are first needed (otherwise the first car to go far makes the race stutter)
    warmUp(renderer) {
      if (!renderer) return; shadowOnly(renderer); let top = v.root; while (top.parent) top = top.parent;
      if (top === warmIn || !top.isScene) return; const cam = mainCam(); if (!cam) return; warmIn = top; // once in each scene the car is put in
      try { renderer.compile(mid, cam, top); renderer.compile(far, cam, top); for (const w of wheels) if (w.ring) renderer.compile(w.ring, cam, top); } catch { /* compiled when first drawn instead */ }
    },
  };
  function show(L, ring) {
    if (L === NEAR && level !== NEAR) wheelMeshes.forEach((o, i) => { o.castShadow = shadowWas[i]; });
    else if (L !== NEAR && level === NEAR) wheelMeshes.forEach((o, i) => { shadowWas[i] = o.castShadow; o.castShadow = false; });
    level = st.level = L; ringOn = ring;
    body.visible = L === NEAR; mid.visible = L === MID; far.visible = L === FAR;
    for (const w of wheels) { w.full.visible = L === NEAR || (L === MID && !ring); if (w.ring) w.ring.visible = ring; }
  }
  return st;
}
