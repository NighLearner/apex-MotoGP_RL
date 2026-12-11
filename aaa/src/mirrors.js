// Live mirrors: a small camera on the player's car looks backwards, and its picture is put on the car model's own mirror
// glass (the parts whose material is named "mirror"), the left half on the left mirror and the right half on the right,
// flipped as a mirror is. Drawn only in the onboard views, at low resolution, every other frame, without shadows or
// anything further than 250 m.
import * as THREE from 'three';

const W = 512, H = 128;
export function makeMirrors(renderer) {
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: true });
  const cam = new THREE.PerspectiveCamera(20, W / H, 0.3, 250);
  const DEBUG = typeof location !== 'undefined' && /mirrordebug/.test(location.search);
  const mat = DEBUG ? new THREE.MeshBasicMaterial({ color: 0xff00ff, side: THREE.DoubleSide }) : new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: true, side: THREE.DoubleSide });
  let glass = [], root = null, n = 0;
  // the mirror on the screen: the same picture, flipped left to right, in a dark frame at the top middle
  const hudScene = new THREE.Scene(), hudCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const frame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x0b0c10, toneMapped: false }));
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: true }));
  { const uv = pane.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); }
  hudScene.add(frame, pane);

  // each mirror mesh gets a copy of its shape with new picture coordinates: across = how far out along its own side of
  // the car, flipped so the outer edge shows the outer part of the view; up = height
  function attach(r) {
    detach(); root = r; if (!r) return;
    r.traverse(o => {
      if (!o.isMesh || !o.material || !/mirror/i.test(o.material.name || '') || /light/i.test(o.material.name)) return;
      const g = o.geometry.clone(), p = g.attributes.position; g.computeBoundingBox(); const b = g.boundingBox;
      const side = { l: [Infinity, -Infinity], r: [Infinity, -Infinity] };
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), s = x >= 0 ? side.l : side.r; s[0] = Math.min(s[0], x); s[1] = Math.max(s[1], x); }
      const uv = new Float32Array(p.count * 2), dy = b.max.y - b.min.y || 1;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), s = x >= 0 ? side.l : side.r, f = (x - s[0]) / ((s[1] - s[0]) || 1);
        uv[i * 2] = x >= 0 ? 0.5 * (1 - f) : 0.5 + 0.5 * (1 - f); uv[i * 2 + 1] = (p.getY(i) - b.min.y) / dy;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      glass.push({ o, geo: o.geometry, mat: o.material }); o.geometry = g; o.material = mat;
    });
  }
  function detach() { for (const g of glass) { g.o.geometry.dispose(); g.o.geometry = g.geo; g.o.material = g.mat; } glass = []; root = null; }

  // car = the game's car state (x, y, z, h); scene = the world. Returns false when there is nothing to draw on.
  function draw(scene, car) {
    if (n++ & 1) return true;
    const fx = Math.sin(car.h), fz = Math.cos(car.h);
    cam.position.set(car.x - fx * 2.9, car.y + 0.85, car.z - fz * 2.9); cam.lookAt(car.x - fx * 40, car.y + 0.5, car.z - fz * 40); // just behind the rear wing, so the car itself does not block the view
    for (const g of glass) g.o.visible = false;
    const keep = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(keep); renderer.shadowMap.autoUpdate = auto;
    for (const g of glass) g.o.visible = true;
    return true;
  }
  // after the frame is drawn: the on-screen mirror over it. w, h = the canvas in pixels.
  function hud(w, h) {
    const pw = Math.min(0.3 * w, 560 * (w / Math.max(1, w / renderer.getPixelRatio()))), ph = pw / 4, y = h * 0.5 - h * 0.045 - ph / 2, b = Math.max(3, pw * 0.012);
    pane.scale.set(pw / w * 2, ph / h * 2, 1); pane.position.set(0, y / h * 2, 0);
    frame.scale.set((pw + 2 * b) / w * 2, (ph + 2 * b) / h * 2, 1); frame.position.copy(pane.position);
    const auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(null); renderer.render(hudScene, hudCam); renderer.autoClear = auto;
  }
  return { attach, detach, draw, hud, get count() { return glass.length; }, get root() { return root; } };
}
