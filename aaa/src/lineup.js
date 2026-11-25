// The starting grid, shown between the fly-over and the lights as the official game shows it: the drivers two at a
// time, waist-up, each in front of a wall in his own team's colour. This is the room and the two figures; the positions,
// the names and the grid slots are drawn over it by the page (main.js). The figure is the standing driver of Team
// Select and the podium (public/driver/driver.glb) in each team's suit.
import * as THREE from 'three';
import { clone as cloneFigure } from 'three/addons/utils/SkeletonUtils.js';
import { loadFigure, loadSkin } from './podium.js';

const WALL = { w: 10, h: 5, z: -3 }, EYE = 1.36, FOV = 30, NEAR = 2.2; // the wall behind them; the height the camera looks at; its lens; how near it comes
const OUT = 0.6, WORD = 1.5;                                             // each driver's distance from the middle, and his team's name's on the wall, in metres
const STANCE = ['Formal', 'Formal']; // the other stances move about, and a pair is on screen for two seconds: a driver caught mid-gesture looks wrong

// fetch the figure and the suits ahead of time, during the fly-over
export const preloadLineup = teams => { loadFigure().catch(() => {}); for (const t of teams) loadSkin(t).catch(() => {}); };

export async function makeLineup(env) {
  const file = await loadFigure(), scene = new THREE.Scene(); scene.environment = env; scene.environmentIntensity = 0.7; scene.background = new THREE.Color(0x0a0b12);
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 1024;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(WALL.w, WALL.h), new THREE.MeshBasicMaterial({ map: tex, fog: false })); wall.position.set(0, EYE, WALL.z); scene.add(wall);
  const key = new THREE.DirectionalLight(0xffffff, 3.2); key.position.set(1.5, 6, 6); scene.add(key);
  const rims = [-1, 1].map(s => { const l = new THREE.PointLight(0xffffff, 14, 9); l.position.set(s * 1.9, 2.3, -1.7); scene.add(l); return l; }); // light off each half of the wall onto the driver in front of it
  const men = [-1, 1].map((s, k) => {
    const body = cloneFigure(file.scene); let mesh = null;
    body.traverse(o => { if (o.isSkinnedMesh) { mesh = o; o.frustumCulled = false; o.material = o.material.clone(); o.material.clippingPlanes = null; } });
    body.rotation.y = -s * 0.2; body.visible = false; scene.add(body); // turned a little towards the middle
    const mixer = new THREE.AnimationMixer(body), clip = file.animations.find(a => a.name === STANCE[k]) || file.animations.find(a => a.name === 'Formal') || file.animations[0];
    if (clip) { const a = mixer.clipAction(clip); a.play(); a.time = k * 1.7; } // the two do not breathe in step
    return { body, mesh, mixer, side: s, want: '' };
  });

  // One half of the wall in a team's colour: shaded top to bottom, with slanted bands and the team's name in outlined capitals.
  function half(x, w, h, s, team) {
    const c = new THREE.Color(team.colour), hsl = {}; c.getHSL(hsl);
    const tone = (l, sat = hsl.s) => '#' + new THREE.Color().setHSL(hsl.h, Math.min(sat, 0.92), l).getHexString(), mid = Math.min(0.42, Math.max(0.3, hsl.l * 0.8)), lean = h * 0.09;
    x.save(); x.beginPath();
    if (s < 0) { x.moveTo(0, 0); x.lineTo(w / 2 + lean, 0); x.lineTo(w / 2 - lean, h); x.lineTo(0, h); } else { x.moveTo(w / 2 + lean, 0); x.lineTo(w, 0); x.lineTo(w, h); x.lineTo(w / 2 - lean, h); }
    x.closePath(); x.clip();
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, tone(mid * 0.55)); g.addColorStop(0.6, tone(mid)); g.addColorStop(1, tone(mid * 0.5)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const slab = (x0, wd, fill) => { x.fillStyle = fill; x.beginPath(); x.moveTo(x0 - lean, h); x.lineTo(x0 + lean, 0); x.lineTo(x0 + lean + wd, 0); x.lineTo(x0 - lean + wd, h); x.fill(); };
    const at = u => w / 2 + s * u * w / 2; // u = 0 at the middle of the wall, 1 at this half's outer edge
    slab(at(0.42) - w * 0.05, w * 0.1, tone(mid * 1.25)); slab(at(0.12) - w * 0.012, w * 0.024, tone(mid * 0.72));
    x.strokeStyle = 'rgba(255,255,255,.3)'; x.lineWidth = 2; x.beginPath(); x.moveTo(at(0.62) - lean, h); x.lineTo(at(0.62) + lean, 0); x.stroke();
    const word = team.word.toUpperCase(), px = w / WALL.w; x.font = '900 300px Archivo, Helvetica, Arial, sans-serif'; try { x.fontStretch = 'extra-expanded'; } catch { /* older browsers: normal width */ }
    const size = Math.min(300, 300 * (2.3 * px) / x.measureText(word).width); x.font = `900 ${size}px Archivo, Helvetica, Arial, sans-serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = Math.max(3, size * 0.016); x.strokeStyle = 'rgba(255,255,255,.3)'; x.strokeText(word, w / 2 + s * WORD * px, h * 0.34);
    x.restore();
  }
  let seq = 0;
  return {
    scene,
    // a, b = the teams of the pair ({ id, colour, word }), left and right; b is missing when the last car stands alone
    show(a, b) {
      const x = cv.getContext('2d'), n = ++seq; half(x, cv.width, cv.height, -1, a); half(x, cv.width, cv.height, 1, b || a); tex.needsUpdate = true;
      [a, b].forEach((t, k) => {
        const m = men[k]; m.body.visible = false; m.want = t ? t.id : ''; if (!t) return;
        rims[k].color.set(t.colour);
        loadSkin(t.id).then(skin => { if (n !== seq) return; m.mesh.material.map = skin; m.mesh.material.needsUpdate = true; m.body.visible = true; }).catch(() => { /* no suit: this side stays empty */ });
      });
    },
    // u = how far through this pair's time, 0 to 1: the camera comes in a little
    frame(camera, dt, u) {
      const tan = Math.tan(FOV * Math.PI / 360), dist = Math.max(NEAR, 3.5 / camera.aspect) * (1.05 - 0.05 * u), out = Math.max(OUT, 0.57 * dist * tan * camera.aspect); // a narrow window: further back, so both still fit beside the slots
      for (const m of men) { m.body.position.set(m.side * out, 0, 0); m.mixer.update(dt); }
      if (Math.abs(camera.fov - FOV) > 0.01) { camera.fov = FOV; camera.updateProjectionMatrix(); }
      camera.position.set(0, EYE + 0.02, dist); camera.lookAt(0, EYE, 0);
    },
    get ready() { return men.every(m => !m.want || m.body.visible); }
  };
}
