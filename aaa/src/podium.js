// The award ceremony after a race. A podium is stood across the road in the middle of the starting grid (the one
// stretch of every circuit that is known to be clear), facing the sun: three steps, a sponsor wall behind them with a
// doorway for each step, and the first three cars parked nose-in in front. The drivers walk out of their doorways
// (the standing figure of Team Select, in each team's colours), then the camera visits third, second and first, and
// paper falls for the winner. Everything is placed in the podium's own frame: x to the viewer's right, z towards the
// viewer, the road surface at y = 0.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneFigure } from 'three/addons/utils/SkeletonUtils.js';
import { SKIN_DEPTH } from './driver.js';

const STEP = [{ x: 0, h: 0.75 }, { x: -1.5, h: 0.5 }, { x: 1.5, h: 0.3 }];            // first, second, third
const WALL = { w: 8.4, h: 3.5, z: -0.75, door: 0.92, doorH: 2.15 }, BACK = -2.2;      // the sponsor wall, and how far back the steps run behind it
const CARS = [{ x: 0, z: 7.2, turn: 0 }, { x: -2.9, z: 7.7, turn: 0.1 }, { x: 2.9, z: 7.7, turn: -0.1 }];
const WALK = { from: -1.8, to: 0.3, speed: 1.25, starts: [1.7, 1.15, 0.6] };          // each driver's walk out of his doorway: where, how fast, when
const STANCE = ['HandOnHip', 'Idle', 'Formal'];
// The film: [seconds, who (-1 = everyone), camera from, camera to, what it looks at, lens]. Positions for a single
// driver are measured from the top of his step.
const SHOTS = [
  [3.7, -1, [5.2, 2.5, 17], [3.2, 1.9, 13.2], [0, 1.45, 0], 34],
  [2.9, 2, [1.0, 1.25, 3.5], [0.45, 1.3, 3.2], [0, 1.32, 0.3], 27],
  [2.9, 1, [-1.0, 1.25, 3.5], [-0.45, 1.3, 3.2], [0, 1.32, 0.3], 27],
  [3.3, 0, [-0.9, 0.95, 3.9], [0.55, 1.2, 3.3], [0, 1.4, 0.3], 30],
  [4.2, -1, [-4.4, 1.5, 9.2], [-0.6, 2.7, 12.4], [0, 1.5, 0], 36]
];
const PAPER = 260;

let figure = null; const skins = new Map();
export const loadFigure = () => figure || (figure = new GLTFLoader().loadAsync('/driver/driver.glb'));
export const loadSkin = id => { if (!skins.has(id)) skins.set(id, new THREE.TextureLoader().loadAsync('/driver/skins/' + id + '.webp').then(t => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; return t; })); return skins.get(id); };
// the files the figure and these teams' suits still need, for the loading bar to fetch and count (see loader.download)
export const figureFiles = teams => [...(figure ? [] : ['/driver/driver.glb']), ...[...new Set(teams)].filter(t => !skins.has(t)).map(t => '/driver/skins/' + t + '.webp')];
// fetch the figure ahead of time, so the ceremony can start the moment the race ends
export const preloadPodium = teams => { loadFigure().catch(() => {}); for (const t of teams) loadSkin(t).catch(() => {}); };

const picture = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

// entries = the first cars of the result, winner first, at most three: [{ team: { id, colour } }]. names = { title, place }.
// Resolves to the set, or rejects when the driver's file cannot be had.
export async function makePodium(scene, T, sunDir, entries, names) {
  const n = Math.min(3, entries.length), [file, ...tex] = await Promise.all([loadFigure(), ...entries.slice(0, n).map(e => loadSkin(e.team.id))]);
  // where it stands: 70 m before the line, facing whichever way along the road has the sun on the drivers' faces
  const i0 = Math.round((T.len - 70) / T.ds) % T.N, th = T.th[i0], lit = Math.sin(th) * sunDir.x + Math.cos(th) * sunDir.z >= 0, yaw = lit ? th : th + Math.PI;
  const root = new THREE.Group(); root.position.set(T.x[i0], T.y[i0], T.z[i0]); root.rotation.y = yaw; root.name = 'podium';
  const junk = []; // what to throw away afterwards
  const mat = (o, keep) => { const m = new THREE.MeshStandardMaterial(o); if (!keep) junk.push(m); return m; }, geo = g => { junk.push(g); return g; };
  const add = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; root.add(o); return o; };
  const dark = mat({ color: 0x15161d, roughness: 0.6 }), top = mat({ color: 0x2a2c36, roughness: 0.45 }), black = mat({ color: 0x050507, roughness: 1 });

  // the steps: each runs back through its doorway, so a driver walks out onto it on the level
  STEP.forEach((s, k) => {
    add(geo(new THREE.BoxGeometry(1.5, s.h, 0.9 - BACK)), dark, s.x, s.h / 2, (0.9 + BACK) / 2);
    add(geo(new THREE.BoxGeometry(1.5, 0.02, 0.9 - WALL.z)), top, s.x, s.h + 0.01, (0.9 + WALL.z) / 2);
    const num = picture(256, 256, (c, w, h) => { c.clearRect(0, 0, w, h); c.fillStyle = k < n ? entries[k].team.colour : '#f4f3ef'; c.fillRect(0, h - 26, w, 26); c.fillStyle = '#f4f3ef'; c.font = 'italic 900 200px Archivo, Helvetica, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(k + 1), w / 2 - 8, h / 2 - 6); });
    junk.push(num); const face = Math.min(s.h, 0.62);
    const p = new THREE.Mesh(geo(new THREE.PlaneGeometry(face, face)), mat({ map: num, transparent: true, roughness: 0.6 })); p.position.set(s.x, s.h - face / 2, 0.905); root.add(p);
  });
  // the wall: one sheet with the three doorways cut out of it, printed with the game's name and the circuit's
  const sheet = new THREE.Shape(); sheet.moveTo(-WALL.w / 2, 0); sheet.lineTo(WALL.w / 2, 0); sheet.lineTo(WALL.w / 2, WALL.h); sheet.lineTo(-WALL.w / 2, WALL.h); sheet.closePath();
  for (const s of STEP) { const d = new THREE.Path(), a = s.x - WALL.door / 2, b = s.x + WALL.door / 2; d.moveTo(a, s.h); d.lineTo(b, s.h); d.lineTo(b, s.h + WALL.doorH); d.lineTo(a, s.h + WALL.doorH); d.closePath(); sheet.holes.push(d); }
  const wallGeo = geo(new THREE.ShapeGeometry(sheet)), uv = wallGeo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) + WALL.w / 2) / WALL.w, uv.getY(k) / WALL.h);
  const print = picture(2048, 854, (c, w, h) => {
    c.fillStyle = '#0a0b12'; c.fillRect(0, 0, w, h); c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let r = 0; r < 6; r++) for (let q = -1; q < 9; q++) { const x = q * 256 + (r % 2 ? 128 : 0) + 64, y = h - 72 - r * 142, odd = (q + r) % 2 === 0;
      c.fillStyle = odd ? '#f4f3ef' : '#e8112d'; c.font = (odd ? 'italic 900 34px ' : '800 24px ') + 'Archivo, Helvetica, Arial, sans-serif'; c.fillText(odd ? names.title : names.place.toUpperCase(), x, y, 236); }
    c.fillStyle = '#e8112d'; c.fillRect(0, 0, w, 14);
  }); junk.push(print);
  const wall = new THREE.Mesh(wallGeo, mat({ map: print, roughness: 0.7, side: THREE.DoubleSide })); wall.position.z = WALL.z; wall.castShadow = wall.receiveShadow = true; root.add(wall);
  // the dark room behind the doorways
  add(geo(new THREE.BoxGeometry(WALL.w, WALL.h, 0.06)), black, 0, WALL.h / 2, BACK);
  add(geo(new THREE.BoxGeometry(WALL.w, 0.06, WALL.z - BACK)), black, 0, WALL.h, (WALL.z + BACK) / 2);
  for (const sx of [-1, 1]) add(geo(new THREE.BoxGeometry(0.06, WALL.h, WALL.z - BACK)), black, sx * WALL.w / 2, WALL.h / 2, (WALL.z + BACK) / 2);

  // the drivers
  const men = [];
  for (let k = 0; k < n; k++) {
    const body = cloneFigure(file.scene), s = STEP[k]; let mesh = null;
    body.traverse(o => { if (o.isSkinnedMesh) { mesh = o; o.castShadow = true; o.frustumCulled = false; o.material = o.material.clone(); o.material.map = tex[k]; o.material.clippingPlanes = null; o.customDepthMaterial = SKIN_DEPTH; junk.push(o.material); } });
    body.position.set(s.x, s.h, WALK.from); root.add(body);
    const mixer = new THREE.AnimationMixer(body), clip = name => file.animations.find(a => a.name === name);
    // the walk, kept on the spot: the figure is carried forward here, at the speed its feet are walking
    let walkClip = clip('Walk');
    if (walkClip) { walkClip = walkClip.clone(); for (const tr of walkClip.tracks) if (/Hips\.position$/.test(tr.name)) for (let q = 0; q < tr.values.length; q += 3) { tr.values[q] = tr.values[0]; tr.values[q + 2] = tr.values[2]; } }
    const stand = mixer.clipAction(clip(STANCE[k]) || clip('Formal') || file.animations[0]), walk = walkClip ? mixer.clipAction(walkClip) : null;
    stand.play(); stand.setEffectiveWeight(walk ? 0 : 1); if (walk) { walk.play(); walk.setEffectiveWeight(1); walk.timeScale = 1.05; }
    stand.time = k * 1.3; // out of step with each other
    men.push({ body, mixer, stand, walk, start: WALK.starts[k], z: WALK.from });
  }

  // paper for the winner: small sheets in his team's colour, white and gold
  const paper = new THREE.InstancedMesh(geo(new THREE.PlaneGeometry(0.045, 0.075)), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), PAPER); junk.push(paper.material);
  paper.frustumCulled = false; paper.visible = false; root.add(paper);
  const bits = [], tint = new THREE.Color(), shades = [entries[0].team.colour, '#f4f3ef', '#ffd338', entries[0].team.colour];
  for (let k = 0; k < PAPER; k++) { bits.push({ x: (Math.random() - 0.5) * 8, y: 3.6 + Math.random() * 5.5, z: -0.4 + Math.random() * 5, v: 0.75 + Math.random() * 0.8, a: Math.random() * 6.28, b: Math.random() * 6.28, s: 1.5 + Math.random() * 3, w: 0.2 + Math.random() * 0.5 }); paper.setColorAt(k, tint.set(shades[k % shades.length])); }
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
  function paperFall(dt, time) {
    for (let k = 0; k < PAPER; k++) { const p = bits[k]; p.y -= p.v * dt; p.a += p.s * dt; p.b += p.s * 0.7 * dt; if (p.y < 0.02) { p.y = 5.5 + Math.random() * 3; p.x = (Math.random() - 0.5) * 8; }
      P.set(p.x + Math.sin(time * 0.9 + p.b) * p.w, p.y, p.z + Math.cos(time * 0.7 + p.a) * p.w * 0.5); M.compose(P, Q.setFromEuler(E.set(p.a, p.b, p.a * 0.5)), ONE); paper.setMatrixAt(k, M); }
    paper.instanceMatrix.needsUpdate = true;
  }

  scene.add(root); root.updateMatrixWorld(true);
  // A narrow road: the cars and the cameras are brought in towards the middle so that nothing ends up past a barrier.
  const squeeze = Math.min(1, (T.halfW - 0.7) / 5.2), out = (x, y, z) => P.set(x * squeeze, y, z).applyMatrix4(root.matrixWorld);
  const spots = CARS.slice(0, n).map(c => { const p = out(c.x * Math.min(1, (T.halfW - 1.2) / 3.9) / squeeze, 0, c.z); return { x: p.x, y: p.y, z: p.z, h: yaw + Math.PI + c.turn, idx: i0 }; });
  const shots = SHOTS.filter(s => s[1] < n), total = shots.reduce((a, s) => a + s[0], 0), from = new THREE.Vector3(), to = new THREE.Vector3(), at = new THREE.Vector3();
  let time = 0;
  const ease = u => u * u * (3 - 2 * u);
  function live(dt) { // the drivers, whether or not the film is still running
    time += dt;
    for (const m of men) {
      const u = (time - m.start) * WALK.speed, z = Math.min(WALK.to, WALK.from + Math.max(0, u)), arrived = z >= WALK.to;
      m.body.position.z = z;
      if (m.walk) { const w = arrived ? Math.max(0, m.walk.getEffectiveWeight() - dt / 0.3) : 1; m.walk.setEffectiveWeight(w); m.stand.setEffectiveWeight(1 - w); m.walk.paused = u <= 0; }
      m.mixer.update(dt);
    }
    if (paper.visible) paperFall(dt, time);
  }
  // one frame of the film: moves the drivers and the camera. Returns who the shot is of (-1 = everyone, -2 = the last look at them all).
  function frame(camera, dt) {
    live(dt);
    let t = Math.min(time, total - 1e-3), k = 0; while (k < shots.length - 1 && t >= shots[k][0]) { t -= shots[k][0]; k++; }
    const s = shots[k], who = s[1], u = ease(Math.min(1, t / s[0])), base = who < 0 ? null : STEP[who], lastOne = k === shots.length - 1;
    const pt = (v, a, single) => single ? v.set(base.x + a[0], base.h + a[1], a[2]).applyMatrix4(root.matrixWorld) : v.copy(out(a[0], a[1], a[2]));
    pt(from, s[2], !!base); pt(to, s[3], !!base); pt(at, s[4], !!base);
    camera.position.lerpVectors(from, to, u); camera.lookAt(at); if (camera.fov !== s[5]) { camera.fov = s[5]; camera.updateProjectionMatrix(); }
    if (who === 0 || (lastOne && shots.length > 1)) paper.visible = true;
    return lastOne && shots.length > 1 ? -2 : who;
  }
  // behind the result afterwards: a slow drift across the whole scene
  function rest(camera, dt) {
    live(dt); paper.visible = true;
    const a = Math.sin(time * 0.16); camera.position.copy(out(a * 3.4, 2.2 + 0.25 * Math.cos(time * 0.11), 13.2)); camera.lookAt(at.copy(out(0, 1.45, 0)));
    if (camera.fov !== 36) { camera.fov = 36; camera.updateProjectionMatrix(); }
  }
  const mid = out(0, 0, 4).clone();
  return { root, spots, mid, frame, rest, total, get time() { return time; }, get done() { return time >= total; },
    dispose() { root.removeFromParent(); for (const j of junk) j.dispose(); for (const m of men) m.mixer.stopAllAction(); } };
}
