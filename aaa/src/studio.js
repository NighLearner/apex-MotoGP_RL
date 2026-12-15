// The room the team select screen shows a car in: the car side-on on a dark floor, in front of a wall in the team's
// colour with the team's name across it in very large outlined letters.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const WALL_W = 44, WALL_H = 14, WALL_Z = -6.5;
const MENU = [9, 1.5, 8, -2.4, 0.95, -0.6], MENU_WORD = -1; // the main menu's camera: where it stands (x, y, z) and the point it looks at; and where along the wall the team's name then goes (off the wall: today's track card stands where the name would be)

// The main menu's pit garage: a still picture of the garage (rendered by tools/garage/garage.py) drawn behind the real
// car. The camera, its angle of view and the car's heading are the ones that picture was rendered with, so the car
// stands on the picture's floor and over the shadow in it.
const GARAGE = [-1.5, 1.5, 8.9, 0.25, 0.5, 0], GARAGE_FOV = 38, GARAGE_H = -0.593, GARAGE_W = 2.4, GARAGE_AT = 0.08; // camera (x, y, z), the point it looks at, degrees top to bottom, the car's heading, the picture's width over its height, and which part of the picture a narrower window shows (0 = its left end, so the car stands right of the middle, clear of the menu; 0.5 = its middle)
const GARAGE_ON = !new URLSearchParams(location.search).has('teamroom');
const NIGHT = !new URLSearchParams(location.search).has('day'); // the garage after dark (tools/garage/garage.py MOOD=night); ?day = the daylight garage

export function makeStudio() {
  const scene = new THREE.Scene(), t = { time: 0 };
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = Math.round(2048 * WALL_H / WALL_W);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(WALL_W, WALL_H), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
  wall.position.set(0, WALL_H / 2 - 1.2, WALL_Z); scene.add(wall);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 40), new THREE.MeshStandardMaterial({ color: 0x101116, roughness: 0.62, metalness: 0 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = 8; floor.receiveShadow = true; scene.add(floor);
  const key = new THREE.DirectionalLight(0xffffff, 3.2); key.position.set(3.5, 9, 6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -4.5, right: 4.5, top: 4, bottom: -4, near: 1, far: 30 }); key.shadow.bias = -0.0004; scene.add(key);
  const rim = new THREE.PointLight(0xffffff, 26, 24); rim.position.set(-3, 3.4, -4.5); scene.add(rim); // light off the coloured wall onto the car's far side
  const part = { win: 0, cam: null }; let plate = null, inGarage = false, roomBg = null, roomFog = null, nightEnv = null, roomEnv = null; // the garage picture: null = not asked for, false = on its way
  const sunIn = new THREE.DirectionalLight(0xfff4e0, 0); sunIn.position.set(2.5, 5, -9); scene.add(sunIn); // daylight through the garage door, behind the car
  let plateAsked = null; // the garage picture (and its night light) asked for: done when both have arrived or failed
  const loadPlate = () => {
    if (plateAsked || !GARAGE_ON) return plateAsked || Promise.resolve(); plate = false;
    const night = NIGHT ? new Promise(done => new HDRLoader().load('/menu/garage-night.hdr', tx => { tx.mapping = THREE.EquirectangularReflectionMapping; nightEnv = tx; if (inGarage) scene.environment = tx; done(); }, undefined, done)) : null;
    const pic = new Promise(done => new THREE.TextureLoader().load(NIGHT ? '/menu/garage-night.webp' : '/menu/garage.webp', tx => { tx.colorSpace = THREE.SRGBColorSpace; plate = tx; done(); }, undefined, done)); // no picture: the room stays
    return (plateAsked = Promise.all([night, pic]));
  };
  const wholeView = () => { if (!part.win) return; part.win = 0; part.cam.clearViewOffset(); part.cam.aspect = innerWidth / innerHeight; part.cam.updateProjectionMatrix(); }; // the camera back to the whole window
  const garage = on => { // swap the room for the garage picture, or back
    if (on === inGarage) return; inGarage = on;
    if (on) { roomBg = scene.background; roomFog = scene.fog; scene.background = plate; scene.fog = null; scene.backgroundIntensity = 1.25; } else { scene.background = roomBg; scene.fog = roomFog; scene.backgroundIntensity = 1; }
    wall.visible = floor.visible = !on; if (man.root) man.root.visible = !on; key.intensity = on ? 1.1 : 3.2; key.castShadow = !on; rim.intensity = on ? 0 : 26; sunIn.intensity = on ? 2.2 : 0; scene.environmentIntensity = on ? 0.55 : 0.7;
    if (NIGHT) { // the garage at night: its own reflections, a cool light from the back, red from the strip lights
      if (on) { roomEnv = scene.environment; if (nightEnv) scene.environment = nightEnv; scene.environmentIntensity = 1; scene.backgroundIntensity = 1; sunIn.color.set(0x9cc4ff); sunIn.intensity = 1.4; key.intensity = 0.7; rim.color.set(0xff2a36); rim.intensity = 14; }
      else { scene.environment = roomEnv; sunIn.color.set(0xfff4e0); rim.color.set(0xffffff); }
    }
  };
  // The team's driver, standing behind the nose of his car: one rigged figure (public/driver/driver.glb, playing its
  // Formal stance) that wears a different suit-and-helmet picture for each team (public/driver/skins/<team>.webp).
  const man = { root: null, mesh: null, mixer: null, team: '', skins: new Map(), ghost: null, wipe: 1, bones: [], yaw: 0, pitch: 0, until: 0, step: 0, react: 0, tgt: new THREE.Vector3(0.6, 0.9, 0) };
  const manReady = new GLTFLoader().loadAsync('/driver/driver.glb').then(g => {
    man.root = g.scene; man.root.position.set(3.25, 0, -1.25); man.root.rotation.y = -0.32;
    man.root.traverse(o => { if (o.isSkinnedMesh) { man.mesh = o; o.castShadow = true; o.frustumCulled = false; } });
    // the bones that turn to look, and the share of the turn each takes: a little from the chest, most from the neck and head
    for (const [end, share] of [['Spine1', 0.08], ['Spine2', 0.14], ['Neck', 0.3], ['Head', 0.48]]) { let b = null; man.root.traverse(o => { if (o.isBone && o.name.endsWith(end)) b = o; }); if (b) man.bones.push([b, share, b.quaternion.clone()]); }
    man.mixer = new THREE.AnimationMixer(man.root); const clip = g.animations.find(a => a.name === 'Formal') || g.animations.find(a => a.name === 'Idle') || g.animations[0]; if (clip) man.mixer.clipAction(clip).play(); // Formal: upright, arms at his sides, breathing
    // a second copy of him on the same bones, drawn as the glowing shape
    man.ghost = new THREE.SkinnedMesh(man.mesh.geometry, glowMan); man.ghost.bind(man.mesh.skeleton, man.mesh.bindMatrix); man.ghost.position.copy(man.mesh.position); man.ghost.quaternion.copy(man.mesh.quaternion); man.ghost.scale.copy(man.mesh.scale);
    man.ghost.frustumCulled = false; man.ghost.visible = false; man.mesh.parent.add(man.ghost); man.mesh.material.clippingPlanes = [below]; man.mesh.material.clipShadows = true;
    scene.add(man.root); if (man.team) dress(man.team); if (stand && wipe >= 1) manWait();
  }).catch(() => { /* no driver file: the car is shown alone */ });
  // What keeps him alive: he looks at the car, along it, down at its nose, up at the name on the wall and at the viewer in
  // turn, a few seconds each; he looks at the car at once when it changes and watches the edge as a new car is drawn in.
  // The stance itself (feet, arms, breathing) stays the Formal clip; this only turns chest, neck and head on top of it.
  const LOOKS = [[0.6, 0.95, 0, 3.4], ['cam', 0, 0, 2.6], [2.5, 0.45, -0.1, 2.2], [-3.2, 0.9, 0.4, 3.0], [0.9, 1.0, 0.2, 2.4], [-1.5, 3.3, -6.5, 2.0], ['cam', 0, 0, 1.8], [-0.8, 0.7, 0.3, 3.2], [6.5, 1.4, 3.0, 1.6]]; // x, y, z, seconds
  const v = new THREE.Vector3(), qd = new THREE.Quaternion(), qp = new THREE.Quaternion(), ax = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function look(camera, dt, edge) {
    if (!man.bones.length) return;
    if (edge != null) man.tgt.set(edge, 0.7, 0.3);                                              // a car being drawn in: follow the bright edge
    else if (t.time < man.react) man.tgt.set(0.6, 0.95, 0);                                    // the car has just changed
    else if (t.time > man.until) { const L = LOOKS[man.step++ % LOOKS.length]; if (L[0] === 'cam') man.tgt.copy(camera.position); else man.tgt.set(L[0], L[1], L[2]); man.until = t.time + L[3] * (0.85 + 0.3 * Math.abs(Math.sin(man.step * 12.9898))); }
    // the turn and the nod that would face the target, measured from the way his body faces, kept inside what a neck can do
    v.copy(man.tgt).sub(man.root.position); v.y -= 1.62; const face = man.root.rotation.y;
    let yaw = Math.atan2(v.x, v.z) - face; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const wantYaw = Math.max(-1.25, Math.min(1.25, yaw)) + 0.035 * Math.sin(t.time * 0.7) + 0.02 * Math.sin(t.time * 1.9), wantPitch = Math.max(-0.4, Math.min(0.5, Math.atan2(-v.y, Math.hypot(v.x, v.z)))) + 0.015 * Math.sin(t.time * 1.3);
    const k = 1 - Math.exp(-dt * (Math.abs(wantYaw - man.yaw) > 0.5 ? 4.2 : 2.6)); man.yaw += (wantYaw - man.yaw) * k; man.pitch += (wantPitch - man.pitch) * k;
    let turned = face;
    for (const [b, share] of man.bones) { // each bone's own turn, worked out in the room's frame and put back into the bone's
      turned += man.yaw * share; ax.set(Math.cos(turned), 0, -Math.sin(turned));               // his right-hand side, to nod about
      qd.setFromAxisAngle(UP, man.yaw * share).multiply(qp.setFromAxisAngle(ax, man.pitch * share));
      b.parent.updateWorldMatrix(true, false); b.parent.getWorldQuaternion(qp);
      b.quaternion.premultiply(qp).premultiply(qd).premultiply(qp.invert());
    }
  }
  function dress(id) {
    man.team = id; if (!man.mesh) return;
    let t = man.skins.get(id);
    if (!t) { t = new THREE.TextureLoader().load('/driver/skins/' + id + '.webp', () => { if (man.team === id) { man.mesh.material.map = t; man.mesh.material.needsUpdate = true; } }); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; man.skins.set(id, t); }
    else if (t.image) { man.mesh.material.map = t; man.mesh.material.needsUpdate = true; }
  }
  let car = null, stand = null, wipe = 1;
  // Changing car. The car on show turns into a glowing see-through shape in the new team's colour (every car here has
  // close to the same outline) and stays like that while the new car's file arrives, filling from tail to nose. When the
  // new car is ready it is drawn in from tail to nose behind a bright edge that runs along the body itself: the real car
  // is cut off ahead of the edge, the shape is cut off behind it, and the edge throws light on the floor as it goes.
  const X0 = -3.5, X1 = 3.5, WIPE = 0.62; // the car's length along the room, and how long the change takes in seconds
  const behind = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1e6), ahead = new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e6); // keep what is behind / ahead of the edge
  // skinned = for the standing driver, whose mesh bends with his bones. uA = the direction the shape fills and is drawn
  // in along (the car: tail to nose; the driver: feet to head); uLo, uHi = where that starts and ends, in metres.
  const glowOf = skinned => new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color() }, uT: { value: 0 }, uP: { value: 0 }, uF: { value: -1e3 }, uB: { value: 0 }, uA: { value: new THREE.Vector3(1, 0, 0) }, uLo: { value: -3.05 }, uHi: { value: 3.05 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: skinned
      ? '#include <common>\n#include <skinning_pars_vertex>\nvarying vec3 vN, vV, vW;\nvoid main(){\n#include <skinbase_vertex>\n#include <beginnormal_vertex>\n#include <skinnormal_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\nvec4 w = modelMatrix * vec4(transformed, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vN = normalize(normalMatrix * objectNormal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }'
      : 'varying vec3 vN, vV, vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    // uP = how much of the car's file has arrived: brighter and fuller from the start up to that point, with a bright line at it.
    // uF = where the edge is while the real thing is drawn in (nothing of the shape is left behind it); uB = 1 while that happens.
    fragmentShader: `uniform vec3 uC, uA; uniform float uT, uP, uF, uB, uLo, uHi; varying vec3 vN, vV, vW;
      void main(){ float c = dot(vW, uA), d = c - uF; if (d < 0.0) discard;
        float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0), lines = 0.62 + 0.38 * sin(vW.y * 110.0 - uT * 6.0), pulse = 0.85 + 0.15 * sin(uT * 3.0 + vW.x * 1.3);
        float at = mix(uLo, uHi, uP), full = 1.0 - smoothstep(at - 0.05, at + 0.05, c), mark = (1.0 - smoothstep(0.0, 0.07, abs(c - at))) * step(0.004, uP) * step(uP, 0.996);
        float a = ((0.05 + 1.0 * edge) * mix(0.5, 1.35, full) + 0.11 * full) * lines * pulse + mark * 0.9;
        float hot = exp(-d * 26.0) * uB, near = exp(-d * 5.0) * uB;                  // the edge itself, and the glow just ahead of it
        a += near * (0.35 + 1.6 * edge) + hot * 2.2;
        gl_FragColor = vec4(uC * a * 1.7 + vec3(1.0) * hot * 1.6, a); }`
  });
  const glow = glowOf(false), glowMan = glowOf(true); glowMan.uniforms.uA.value.set(0, 1, 0); glowMan.uniforms.uLo.value = 0; glowMan.uniforms.uHi.value = 1.85;
  // The driver changes the way his car does: a glowing shape while the team loads, then drawn in from his feet to his
  // helmet. below = his real suit is kept only under the edge. His wipe waits for the new suit picture to have arrived.
  const below = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6), TALL = 1.95;
  const manWhole = () => { man.wipe = 1; below.constant = 1e6; glowMan.uniforms.uF.value = -1e3; glowMan.uniforms.uB.value = 0; if (man.ghost) { man.ghost.visible = false; man.mesh.visible = true; } };
  const manWait = () => { man.wipe = 1; glowMan.uniforms.uF.value = -1e3; glowMan.uniforms.uB.value = 0; if (man.ghost) { man.ghost.visible = true; man.mesh.visible = false; } };
  const manDraw = () => { man.wipe = 0; below.constant = 0; glowMan.uniforms.uF.value = 0; glowMan.uniforms.uB.value = 1; if (man.ghost) { man.ghost.visible = true; man.mesh.visible = true; } };
  const glowSkin = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, clippingPlanes: [ahead] }); // the driver: a skinned mesh needs a built-in material
  const glowOn = v => v.root.traverse(o => { if (!o.isMesh || o.name === 'ground-shade' || o.userData.realMat) return; o.userData.realMat = o.material; o.userData.realShadow = o.castShadow; o.material = o.isSkinnedMesh ? glowSkin : glow; o.castShadow = false; });
  const glowOff = v => v.root.traverse(o => { if (!o.userData.realMat) return; o.material = o.userData.realMat; o.castShadow = o.userData.realShadow; delete o.userData.realMat; delete o.userData.realShadow; });
  // a car's own materials cut off at the edge (on = true), or whole again
  const cut = (v, on) => v.root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.userData.realMat || o.material)) if (m !== glow && m !== glowSkin) { m.clippingPlanes = on ? [behind] : null; m.clipShadows = on; } });
  // the light the edge throws on the floor
  const fc = document.createElement('canvas'); fc.width = fc.height = 128;
  { const x = fc.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 4.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  spill.rotation.x = -Math.PI / 2; spill.position.set(0, 0.012, 0.25); spill.visible = false; scene.add(spill);
  const dropStand = () => { if (!stand) return; glowOff(stand); if (stand !== car) { cut(stand, false); if (stand.root.parent === scene) scene.remove(stand.root); } stand = null; };
  const whole = () => { wipe = 1; behind.constant = 1e6; ahead.constant = 1e6; glow.uniforms.uF.value = -1e3; glow.uniforms.uB.value = 0; spill.visible = false; };

  // team = an entry of /teams.json
  // at = where along the wall the name is centred, 0..1 (the main menu's camera sees a different part of the wall)
  function paint(team, at = 0.5) {
    const x = cv.getContext('2d'), w = cv.width, h = cv.height, c = new THREE.Color(team.colour), hsl = {}; c.getHSL(hsl);
    const tone = (l, s = hsl.s) => '#' + new THREE.Color().setHSL(hsl.h, Math.min(s, 0.92), l).getHexString(), mid = Math.min(0.42, Math.max(0.3, hsl.l * 0.8));
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, tone(mid * 0.55)); g.addColorStop(0.62, tone(mid)); g.addColorStop(1, tone(mid * 0.5)); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const slab = (x0, wd, fill) => { x.fillStyle = fill; x.beginPath(); x.moveTo(x0, h); x.lineTo(x0 + h * 0.36, 0); x.lineTo(x0 + h * 0.36 + wd, 0); x.lineTo(x0 + wd, h); x.fill(); };
    slab(w * 0.56, w * 0.2, tone(mid * 1.25)); slab(w * 0.2, w * 0.07, tone(mid * 0.72)); slab(w * 0.83, w * 0.03, 'rgba(255,255,255,.16)');
    x.strokeStyle = 'rgba(255,255,255,.3)'; x.lineWidth = 2; for (const [x0, wd] of [[w * 0.3, w * 0.12], [w * 0.69, w * 0.05]]) { x.beginPath(); x.moveTo(x0, h); x.lineTo(x0 + h * 0.36, 0); x.moveTo(x0 + wd, h); x.lineTo(x0 + wd + h * 0.36, 0); x.stroke(); }
    // the name: outlined capitals as wide as the part of the wall the camera sees
    const word = team.word.toUpperCase(); x.font = '900 300px Archivo, Helvetica, Arial, sans-serif'; try { x.fontStretch = 'extra-expanded'; } catch { /* older browsers: normal width */ }
    const size = Math.min(300, 300 * (w * 0.235) / x.measureText(word).width); x.font = `900 ${size}px Archivo, Helvetica, Arial, sans-serif`;
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = Math.max(3, size * 0.014); x.strokeStyle = 'rgba(255,255,255,.62)'; x.strokeText(word, w * at, h * 0.745); // just above the car's roof line
    tex.needsUpdate = true;
    scene.background = new THREE.Color(tone(mid * 0.5)); scene.fog = new THREE.Fog(scene.background, 14, 34);
    floor.material.color.set(tone(0.035, 0.5)); rim.color.set(team.colour);
    glow.uniforms.uC.value.set(tone(0.6, 1)); glowMan.uniforms.uC.value.set(tone(0.6, 1)); glowSkin.color.set(tone(0.6, 1)); spill.material.color.set(tone(0.62, 1));
    dress(team.id);
  }

  return {
    scene,
    // ask for the garage picture ahead, so the menu never shows the plain room while it is on its way
    prepare: loadPlate,
    // the driver is here and wears the suit picture of the team on show (or there is no driver file)
    ready: () => manReady.then(() => new Promise(done => { const check = () => !man.mesh || man.mesh.material.map === man.skins.get(man.team) ? done() : setTimeout(check, 40); check(); })),
    // put a loaded car (carview.js) in the room, in the given team's colours
    show(view, team, env, menu) {
      if (stand === view) dropStand();                                                      // came back to the car that was standing in: it is simply shown
      else if (!stand && car && car !== view) { stand = car; glowOn(stand); }               // the car on show becomes the shape the new one is drawn in over
      if (car && car !== view && car !== stand) { cut(car, false); if (car.root.parent === scene) scene.remove(car.root); } // a car that was itself still being drawn in
      if (inGarage) garage(false); car = view; scene.add(view.root); scene.environment = env; scene.environmentIntensity = 0.7; paint(team, menu ? MENU_WORD : 0.5); man.react = t.time + 2.4; if (menu) loadPlate();
      if (stand) { wipe = 0; cut(view, true); behind.constant = X0; ahead.constant = -X0; glow.uniforms.uF.value = X0; glow.uniforms.uB.value = 1; glow.uniforms.uP.value = 1; manDraw(); } else { whole(); manWhole(); }
    },
    // the given team's car is not loaded yet: the car on show becomes the glowing shape, in that team's colours
    wait(team) {
      if (stand && car !== stand) { cut(car, false); if (car.root.parent === scene) scene.remove(car.root); car = stand; } // moved on again while the last car was still being drawn in
      if (!stand && car) { stand = car; glowOn(stand); }
      whole(); manWait(); glow.uniforms.uP.value = 0; paint(team); man.react = t.time + 60; // watches the shape until the car arrives
    },
    // leaving the screen: every car back to its own paint, whole
    leave() { wholeView(); if (inGarage) garage(false); dropStand(); if (car) cut(car, false); whole(); manWhole(); },
    // base = the game car's state, used for everything but where the car is and which way it faces
    // arrived = how much of the awaited car's file is here, 0..1 (null when nothing is awaited)
    // menu = the main menu's view: from ahead of the nose, with car and driver in the right-hand part of the picture
    frame(camera, base, groundY, dt, arrived, menu, selection) {
      t.time += dt; glow.uniforms.uT.value = t.time; const c = Object.create(base);
      glowMan.uniforms.uT.value = t.time; glowMan.uniforms.uP.value = glow.uniforms.uP.value;
      if (man.wipe < 1 && man.mesh && man.mesh.material.map === man.skins.get(man.team)) { // his new suit is here: draw him in, feet to helmet
        man.wipe = Math.min(1, man.wipe + dt / WIPE); const e = man.wipe * man.wipe * (3 - 2 * man.wipe); below.constant = TALL * e; glowMan.uniforms.uF.value = TALL * e; if (man.wipe >= 1) manWhole();
      }
      if (man.mixer) {
        // The stance clip only writes a bone when its value has changed since the last frame, so the turn added by look()
        // is taken off first (each bone goes back to what the clip last gave it) or it would pile up frame after frame.
        for (const e of man.bones) e[0].quaternion.copy(e[2]);
        man.mixer.update(dt); for (const e of man.bones) e[2].copy(e[0].quaternion);
        look(camera, dt, wipe < 1 ? glow.uniforms.uF.value : null);
      }
      if (wipe < 1) { // the real car is being drawn in: move the edge from tail to nose, slow at both ends
        wipe = Math.min(1, wipe + dt / WIPE); const e = wipe * wipe * (3 - 2 * wipe), at = X0 + (X1 - X0) * e;
        behind.constant = at; ahead.constant = -at; glow.uniforms.uF.value = at; spill.visible = true; spill.position.x = at; spill.material.opacity = 0.55 * Math.sin(Math.PI * wipe);
        if (wipe >= 1) { dropStand(); whole(); }
      } else glow.uniforms.uP.value += ((arrived == null ? 1 : arrived) - glow.uniforms.uP.value) * Math.min(1, dt * 10);
      c.x = 0; c.z = 0; c.y = base.y - groundY; c.pitch = c.roll = 0; c.delta = 0; c.ay = c.ax = c.vx = 0;
      const g = !!(menu && plate); garage(g); if (!g) wholeView(); if (g && man.root) man.root.visible = false;
      c.h = Math.PI / 2 + Math.sin(t.time * 0.32) * 0.2; // nose to the right, turning slowly a little each way
      if (g) c.h = GARAGE_H;
      if(selection)c.h=Math.PI/2+selection.angle;
      c.wsteer = [0, 0, 0, 0]; c.wz = [0, 0, 0, 0];
      if (car) car.update(c, null, dt);
      if (stand && stand !== car) stand.update(c, null, dt);
      const wide = camera.aspect < 1.5 ? 1.5 / camera.aspect : 1; // a narrow window stands further back
      if (g) { // the picture fills the height; a window narrower than the picture shows its middle
        camera.position.set(GARAGE[0], GARAGE[1], GARAGE[2]); camera.lookAt(GARAGE[3], GARAGE[4], GARAGE[5]);
        const win = Math.min(GARAGE_W, innerWidth / innerHeight), k = win / GARAGE_W, x0 = (1 - k) * GARAGE_AT; plate.repeat.set(k, 1); plate.offset.set(x0, 0);
        if (part.win !== win || camera.aspect !== GARAGE_W) { part.win = win; part.cam = camera; camera.aspect = GARAGE_W; camera.setViewOffset(GARAGE_W * 1000, 1000, x0 * GARAGE_W * 1000, 0, win * 1000, 1000); } // the camera sees the whole picture's width; the window shows the same part of it as of the picture
      } else if (menu) { const k = Math.max(1, 1.78 / camera.aspect); camera.position.set(MENU[3] + (MENU[0] - MENU[3]) * k, MENU[4] + (MENU[1] - MENU[4]) * k, MENU[5] + (MENU[2] - MENU[5]) * k); camera.lookAt(MENU[3], MENU[4], MENU[5]); } // a narrower window stands further back along the same line
      else if(selection){
        const ratio=innerWidth/innerHeight;
        const compact=selection.phone && selection.painting;
        const distance=Math.max(selection.phone ? 10.35 : 9.35,(compact ? 21.9 : 18.6)/ratio);
        camera.position.set(0,1.22,distance);
        camera.lookAt(0,.59,0);
        camera.setViewOffset(innerWidth,innerHeight,-innerWidth*(compact ? .15 : .095),innerHeight*(selection.phone ? .06 : .035),innerWidth,innerHeight);
        part.cam=camera;part.win=-1;
      }
      else { camera.position.set(-0.05, 1.2, 9.9 * wide); camera.lookAt(-0.55, 1.02, 0); } // the car sits right of the middle and low, clear of the words top left
      const fov = g ? GARAGE_FOV : 28; if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    }
  };
}
