import * as THREE from 'three';

// The sun's shadow with the circuit's part kept between frames.
//
// three.js draws every shadow caster into the sun's shadow picture on every frame: walls, the lap's merged buildings and
// stands, the trees and every car. All but the cars stand still, and the shadow box only moves in steps (world.js
// follow), so the still part is drawn only when the box has moved (or something about the still casters changed) and a
// copy of it is kept. On every other frame the copy is put back and only the things that move are drawn on top, with
// the depth test, so the picture the shaders read holds the same nearest depth as if everything had been drawn.
//
// Which casters are still: the objects that were in the scene when the circuit was built (world.js hands the scene over
// at the end of buildWorld). Anything added to the scene after that (the player's car, rivals, other players' cars, the
// podium) is drawn into the shadow on every frame, so new moving things need no flag.
//
// three r180's shadow picture is depth packed into colour plus a depth buffer for the depth test, so both are copied
// (blitFramebuffer). The copy costs as much memory again as the shadow picture (about 128 MB at 4096 x 4096), so
// phones and tablets do without it (world.js).
//
// Only for one shadow-casting light in a scene handed over here; any other shadow pass (menu room, mirrors, which
// do not redraw shadows) is three's own.

const caches = new Map(); // the sun light -> its cache
const installed = new WeakSet();

function install(renderer) {
  const sm = renderer.shadowMap;
  if (installed.has(sm)) return;
  installed.add(sm);
  const own = sm.render;
  sm.render = function (lights, scene, camera) {
    if (!lights.length) for (const c of caches.values()) if (c.scene === scene && c.rt && !c.sun.castShadow) { c.rt.dispose(); c.rt = null; c.map = null; } // shadows off (Low graphics): the copy is let go
    if (!sm.enabled || (!sm.autoUpdate && !sm.needsUpdate) || !lights.length) return own.call(sm, lights, scene, camera);
    const c = lights.length === 1 && caches.get(lights[0]);
    if (c && c.scene === scene && !c.off && !(c.sun.shadow.autoUpdate === false && !c.sun.shadow.needsUpdate)) return draw(c, own, lights, scene, camera);
    for (const l of lights) { const x = caches.get(l); if (x) x.key = null; } // three draws that light's whole shadow itself: start over next time
    return own.call(sm, lights, scene, camera);
  };
}

const fbOf = (renderer, rt) => rt && renderer.properties.get(rt).__webglFramebuffer;

// Copies the shadow picture (packed depth and the depth buffer) from one target to another: all of it, or only the
// rectangles in `rects` (x0, y0, x1, y1 in pixels, four numbers each)
function copy(renderer, from, to, rects) {
  const gl = renderer.getContext(), st = renderer.state, a = fbOf(renderer, from), b = fbOf(renderer, to);
  if (!a || !b) return false;
  st.bindFramebuffer(gl.READ_FRAMEBUFFER, a); st.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b);
  st.setScissorTest(false); st.buffers.color.setMask(true); st.buffers.depth.setMask(true);
  const w = from.width, h = from.height, bits = gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT;
  if (!rects) gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, bits, gl.NEAREST);
  else for (let i = 0; i < rects.length; i += 4) gl.blitFramebuffer(rects[i], rects[i + 1], rects[i + 2], rects[i + 3], rects[i], rects[i + 1], rects[i + 2], rects[i + 3], bits, gl.NEAREST);
  st.bindFramebuffer(gl.READ_FRAMEBUFFER, null); st.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  return true;
}

// Where in the shadow picture the moving things can have drawn this frame: one rectangle per moving object (from the
// bounding spheres of its shadow-casting meshes, plus a margin), so the next frame puts back only those parts.
// Answers null (put back all of it) when they cover most of the picture or something has no sensible size.
const _s = new THREE.Sphere(), _v = new THREE.Vector3();
function movedRects(c, list) {
  const cam = c.sun.shadow.camera, map = c.map, W = map.width, H = map.height, sx = W / (cam.right - cam.left), sy = H / (cam.top - cam.bottom);
  const out = c.rects; out.length = 0; let area = 0, bad = false;
  const box = [0, 0, 0, 0];
  const visit = o => {
    if (!o.visible || bad) return;
    if ((o.isMesh || o.isLine || o.isPoints) && o.castShadow) {
      let sp = o.boundingSphere; // skinned and instanced meshes keep their own (as three's culling does)
      if (sp === null) { o.computeBoundingSphere(); sp = o.boundingSphere; }
      if (!sp) { const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); sp = g.boundingSphere; }
      _s.copy(sp).applyMatrix4(o.matrixWorld);
      const r = _s.radius + (o.isSkinnedMesh ? 1 : 0.1);
      if (!(r < 80)) { bad = true; return; }
      _v.copy(_s.center).applyMatrix4(cam.matrixWorldInverse);
      const x0 = (_v.x - r - cam.left) * sx, x1 = (_v.x + r - cam.left) * sx, y0 = (_v.y - r - cam.bottom) * sy, y1 = (_v.y + r - cam.bottom) * sy;
      if (box[2] <= box[0]) { box[0] = x0; box[1] = y0; box[2] = x1; box[3] = y1; }
      else { box[0] = Math.min(box[0], x0); box[1] = Math.min(box[1], y0); box[2] = Math.max(box[2], x1); box[3] = Math.max(box[3], y1); }
    }
    for (const ch of o.children) visit(ch);
  };
  for (const root of list) {
    box[0] = box[1] = box[2] = box[3] = 0;
    visit(root);
    if (bad) return null;
    if (box[2] <= box[0]) continue;
    const x0 = Math.max(0, Math.floor(box[0]) - 2), y0 = Math.max(0, Math.floor(box[1]) - 2), x1 = Math.min(W, Math.ceil(box[2]) + 2), y1 = Math.min(H, Math.ceil(box[3]) + 2);
    if (x1 <= x0 || y1 <= y0) continue;
    out.push(x0, y0, x1, y1); area += (x1 - x0) * (y1 - y0);
  }
  return area > W * H * 0.4 ? null : out;
}

// What the still part's picture depends on: where the shadow camera is and how big its picture is
function placeKey(c) {
  const sh = c.sun.shadow, cam = sh.camera, a = c.sun.matrixWorld.elements, b = c.sun.target.matrixWorld.elements;
  return [a[12], a[13], a[14], b[12], b[13], b[14], cam.left, cam.right, cam.top, cam.bottom, cam.near, cam.far, sh.mapSize.x, sh.mapSize.y];
}
const same = (p, q) => p && q && p.length === q.length && p.every((v, i) => v === q[i]);

// A number that changes when a still caster is shown, hidden, starts or stops casting, or gets another material or picture
// (the graphics steps switch the trees' shadows on and off)
function stillSum(c) {
  let s = 0, i = 0;
  for (const o of c.still) s += (o.visible && o.parent === c.scene ? 1 : 2) * ++i;
  for (const o of c.meshes) {
    i++;
    if (!o.visible || !o.castShadow) continue;
    const m = Array.isArray(o.material) ? o.material[0] : o.material, t = m && (m.map || m.alphaMap);
    s += i * 7 + (m ? m.id * 13 + (m.visible ? 1 : 0) : 0) + (t ? t.id * 31 + t.version : 0);
  }
  return s;
}

function draw(c, own, lights, scene, camera) {
  const sm = c.renderer.shadowMap, sh = c.sun.shadow, renderer = c.renderer, info = renderer.info.render;
  const wanted = sm.needsUpdate, shWanted = sh.needsUpdate;
  const key = placeKey(c), sum = stillSum(c);
  let fresh = !c.rt || !sh.map || sh.map !== c.map || !same(key, c.key) || sum !== c.sum;
  if (fresh) {
    c.stillRoot.children = c.stillList.filter(o => o.parent === scene);
    const n0 = info.calls, t0 = info.triangles;
    try { own.call(sm, lights, c.stillRoot, camera); } finally { c.stillRoot.children = []; }
    c.stats.stillCalls = info.calls - n0; c.stats.stillTriangles = info.triangles - t0; c.stats.snaps++;
    const map = sh.map;
    if (!c.rt || c.rt.width !== map.width || c.rt.height !== map.height) {
      if (c.rt) c.rt.dispose();
      c.rt = new THREE.WebGLRenderTarget(map.width, map.height, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      renderer.initRenderTarget(c.rt);
    }
    if (!copy(renderer, map, c.rt)) { c.rt.dispose(); c.rt = null; c.map = null; return own.call(sm, lights, scene, camera); }
    c.map = map; c.key = key; c.sum = sum;
    sm.needsUpdate = wanted; sh.needsUpdate = shWanted;
  } else if (c.drawn === null || c.drawn.length) {
    if (!copy(renderer, c.rt, sh.map, c.drawn)) { c.map = null; return own.call(sm, lights, scene, camera); }
  }
  const move = c.moveRoot.children; move.length = 0;
  for (const o of scene.children) if (!c.still.has(o)) move.push(o);
  const clear = renderer.clear, n0 = info.calls, t0 = info.triangles;
  renderer.clear = () => {};
  try { own.call(sm, lights, c.moveRoot, camera); c.drawn = c.whole ? null : movedRects(c, move); } finally { renderer.clear = clear; move.length = 0; }
  c.stats.restored = c.drawn ? c.drawn.length / 4 : -1; c.stats.moveCalls = info.calls - n0; c.stats.moveTriangles = info.triangles - t0; c.stats.fresh = fresh; c.stats.frames++;
}

// Starts keeping the still part of `sun`'s shadow in `scene`. Call when the circuit is built, after the last still
// thing is added. Answers { stats, invalidate, dispose }; invalidate() redraws the still part on the next frame.
export function cacheShadows(renderer, scene, sun) {
  install(renderer);
  const still = new Set(scene.children), meshes = [];
  for (const o of still) o.traverse(m => { if (m.isMesh || m.isLine || m.isPoints) meshes.push(m); });
  const c = { renderer, scene, sun, still, stillList: [...still], meshes, stillRoot: new THREE.Object3D(), moveRoot: new THREE.Object3D(), rt: null, map: null, key: null, sum: 0, rects: [], drawn: null, whole: typeof location !== 'undefined' && new URLSearchParams(location.search).has('shadowwhole'),
    stats: { snaps: 0, frames: 0, fresh: false, stillCalls: 0, stillTriangles: 0, moveCalls: 0, moveTriangles: 0 } };
  caches.set(sun, c);
  return {
    stats: c.stats,
    invalidate() { c.key = null; },
    get off() { return !!c.off; }, set off(v) { c.off = !!v; }, // for tests: three's own pass, everything drawn
    dispose() { if (caches.get(sun) === c) caches.delete(sun); if (c.rt) c.rt.dispose(); c.rt = null; c.map = null; },
  };
}
