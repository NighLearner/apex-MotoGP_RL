// The pit lane, drawn where track.js planned it (T.pit): the lane behind the pit wall, the garages with a team in each,
// the glass floor and terrace above them, the race control tower, the stands on the pit wall and the trucks behind.
// It is scenery: the car cannot drive into it (the pit wall is the barrier, torcsGround.js).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pitAlong } from './track.js';

const TEAMS = [['FERRARI', '#e8002d'], ['McLAREN', '#ff8000'], ['MERCEDES', '#27f4d2'], ['RED BULL RACING', '#3671c6'], ['ASTON MARTIN', '#229971'], ['ALPINE', '#00a1e8'], ['WILLIAMS', '#1868db'], ['RACING BULLS', '#6692ff'], ['HAAS', '#b6babd'], ['AUDI', '#a3a8ad'], ['CADILLAC', '#6e7a85']];
const SIGNS = [...TEAMS, ['RACE CONTROL', '#15181c'], ['MEDICAL CENTRE', '#f1f3f4'], ['PADDOCK CLUB', '#15181c'], ['BROWSER GP', '#c1121f'], ['PIT LANE', '#15181c']];
const BAY = 7.5, DOOR = 6.5, DOOR_H = 3.8, H1 = 4.8, H2 = 9.0; // one garage bay; its opening; top of the garages; top of the glass floor
const rnd = n => { const s = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return s - Math.floor(s); };
const sm = t => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const dark = hex => { const c = new THREE.Color(hex); return c.r * 0.299 + c.g * 0.587 + c.b * 0.114 < 0.42; };

// the name boards: one row for each team and each sign
const signs = canvasTex => canvasTex(1024, 1024, (x, w) => {
  SIGNS.forEach(([txt, bg], k) => {
    x.fillStyle = bg; x.fillRect(0, k * 64, w, 64); x.fillStyle = dark(bg) ? '#ffffff' : '#111316';
    x.font = 'italic 800 46px Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, w / 2, k * 64 + 34, w * 0.92);
  });
});
const signUV = k => [0, 1 - (k + 1) / 16, 1, 1 - k / 16];
// the inside of a garage, four pictures on one sheet: back wall, side wall, floor, ceiling. Each is darker away from the door.
const garage = canvasTex => canvasTex(1024, 1024, x => {
  const shade = (x0, y0, w, h, dir) => { const g = dir === 'x' ? x.createLinearGradient(x0, 0, x0 + w, 0) : x.createLinearGradient(0, y0, 0, y0 + h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.42)'); x.fillStyle = g; x.fillRect(x0, y0, w, h); };
  // back wall: white panels, a row of screens, cabinets along the bottom
  x.fillStyle = '#d4d8dc'; x.fillRect(0, 0, 512, 512); x.fillStyle = 'rgba(0,0,0,0.12)'; for (let k = 1; k < 8; k++) x.fillRect(k * 64 - 1, 0, 2, 512);
  for (let k = 0; k < 4; k++) { x.fillStyle = '#0c1422'; x.fillRect(46 + k * 112, 150, 84, 54); x.fillStyle = '#3fa9ff'; for (let r = 0; r < 4; r++) x.fillRect(52 + k * 112, 158 + r * 11, 30 + rnd(k * 7 + r) * 40, 4); }
  x.fillStyle = '#272b30'; x.fillRect(0, 340, 512, 172); x.fillStyle = '#3a4047'; for (let k = 0; k < 8; k++) { x.fillRect(k * 64 + 4, 350, 56, 70); x.fillRect(k * 64 + 4, 428, 56, 76); }
  { const g = x.createLinearGradient(0, 0, 0, 120); g.addColorStop(0, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 512, 120); }
  // side wall: across the picture is into the garage
  x.fillStyle = '#e3e6e9'; x.fillRect(512, 0, 512, 512); x.fillStyle = 'rgba(0,0,0,0.1)'; for (let k = 1; k < 6; k++) x.fillRect(512 + k * 86, 0, 2, 512);
  x.fillStyle = '#2b3036'; x.fillRect(512, 400, 512, 112); x.fillStyle = '#c9ced3'; x.fillRect(512, 392, 512, 8); shade(512, 0, 512, 512, 'x');
  // floor: painted grey, shiny, with scuffs; down the picture is into the garage
  x.fillStyle = '#8e9398'; x.fillRect(0, 512, 512, 512); x.fillStyle = '#a3a8ad'; x.fillRect(96, 560, 320, 400);
  x.strokeStyle = 'rgba(20,20,22,0.25)'; x.lineWidth = 5; for (let k = 0; k < 9; k++) { x.beginPath(); const px = 150 + rnd(k) * 210; x.moveTo(px, 520); x.quadraticCurveTo(px + (rnd(k + 9) - 0.5) * 60, 700, px + (rnd(k + 5) - 0.5) * 40, 900); x.stroke(); }
  shade(0, 512, 512, 512, 'y');
  // ceiling: dark, with strip lights
  x.fillStyle = '#1b1e22'; x.fillRect(512, 512, 512, 512); x.fillStyle = '#ffffff'; for (let k = 0; k < 3; k++) for (let r = 0; r < 3; r++) x.fillRect(560 + k * 150, 560 + r * 150, 110, 16);
});
const G = { back: [0.004, 0.504, 0.496, 0.996], side: [0.504, 0.504, 0.996, 0.996], floor: [0.004, 0.004, 0.496, 0.496], ceil: [0.504, 0.004, 0.996, 0.496] };
const glassTex = canvasTex => canvasTex(256, 256, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#8fa6b8'); g.addColorStop(1, '#5d7386'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.fillStyle = '#c4cbd1'; for (let k = 0; k < 4; k++) x.fillRect(k * 64 - 2, 0, 4, h); x.fillRect(0, 0, w, 5); x.fillRect(0, h - 5, w, 5); x.fillStyle = 'rgba(196,203,209,0.7)'; x.fillRect(0, h * 0.62, w, 3);
});
// people standing at a rail, on a clear background
const people = canvasTex => canvasTex(1024, 128, (x, w, h) => {
  x.clearRect(0, 0, w, h); const shirts = ['#f2f2f0', '#1f2a44', '#c1121f', '#e9c46a', '#15171a', '#2f8f4e', '#d8dde2', '#3a6fd8'], skin = ['#e8c4a0', '#c99a72', '#8d5b3a', '#f1d3b8'];
  for (let k = 0; k < 46; k++) {
    if (rnd(k * 3.3) < 0.28) continue; const px = (k + 0.5) * w / 46 + (rnd(k) - 0.5) * 6, tall = 0.86 + rnd(k + 0.5) * 0.14, top = h - h * tall;
    x.fillStyle = '#22252b'; x.fillRect(px - 6, h * 0.55, 12, h * 0.45);
    x.fillStyle = shirts[Math.floor(rnd(k + 0.2) * shirts.length)]; x.fillRect(px - 8, top + 20, 16, h * 0.55 - top - 16);
    x.fillStyle = skin[Math.floor(rnd(k + 0.7) * skin.length)]; x.beginPath(); x.arc(px, top + 11, 8, 0, 7); x.fill();
  }
});

export function buildPit(scene, T, { strip, canvasTex, pbr, aniso, noise }) {
  const P = T.pit; if (!P) return null;
  const N = T.N, s = P.side, len = P.count * T.ds, edge = i => T.hw[i] + P.wall + 0.45, D = P.depth; // edge(i): metres from the road's middle to the pit lane's near side at sample i
  const laneW = D >= 34 ? 13 : 10.5, deep = Math.max(8, Math.min(15, D - laneW - 1)), yard = D - laneW - deep, ease = Math.min(55, len * 0.18);
  const fit = Math.min(24, Math.floor((len - 2 * (ease + 14)) / BAY)), per = fit >= 24 ? 2 : 1, teams = Math.max(0, Math.min(11, Math.floor((fit - 2) / per))), bays = teams ? teams * per + 2 : 0;
  const u0 = len / 2 - bays * BAY / 2, u1 = u0 + bays * BAY;
  // width of the lane at u metres along it, and of all the paved ground (the lane, and under and behind the building)
  const lane = u => laneW * sm(u / ease) * sm((len - u) / ease), paved = u => lane(u) + (bays ? (D + 2 - laneW) * sm((u - u0 + 14) / 10) * sm((u1 + 14 - u) / 10) : 0);

  // The frame for a part standing u metres along the lane and e metres behind the pit wall's line: x runs along the
  // lane, y is up, z points away from the road. It leans with the road's slope, so a long building follows the hill.
  const frame = (u, e, M = new THREE.Matrix4()) => {
    const q = Math.round(u / T.ds), i = (P.from + q + N) % N, al = u - q * T.ds, o = s * (edge(i) + e), zx = s * T.nx[i], zz = s * T.nz[i], xx = zz, xz = -zx;
    return M.set(xx, 0, zx, T.x[i] + T.tx[i] * al + T.nx[i] * o, T.slope[i] * (xx * T.tx[i] + xz * T.tz[i]), 1, 0, T.y[i] + T.slope[i] * al, xz, 0, zz, T.z[i] + T.tz[i] * al + T.nz[i] * o, 0, 0, 0, 1);
  };
  const along = -s; // +1 where a part's x runs the way the cars go, -1 where it runs against them

  // every part goes into the list for its material; each list becomes one mesh
  const lists = {}, put = (key, g, M) => { g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(M); (lists[key] || (lists[key] = [])).push(g); };
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
  const tint = (g, hex, k = 1) => { const c = new THREE.Color(hex).multiplyScalar(k), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let q = 0; q < n; q++) { a[q * 3] = c.r; a[q * 3 + 1] = c.g; a[q * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  // a flat panel w by h with a part [u0, v0, u1, v1] of a picture on it; face: 'front' looks at the road, 'back' away, 'up', 'down', 'left'/'right' along the lane
  const panel = (w, h, uv, face, x, y, z) => {
    const g = new THREE.PlaneGeometry(w, h), a = g.attributes.uv; for (let q = 0; q < a.count; q++) a.setXY(q, uv[0] + a.getX(q) * (uv[2] - uv[0]), uv[1] + a.getY(q) * (uv[3] - uv[1]));
    if (face === 'front') g.rotateY(Math.PI); else if (face === 'up') g.rotateX(-Math.PI / 2); else if (face === 'down') g.rotateX(Math.PI / 2); else if (face === 'left') g.rotateY(-Math.PI / 2); else if (face === 'right') g.rotateY(Math.PI / 2);
    return g.translate(x, y, z);
  };
  const tiled = (w, h) => [0, 0, w / BAY, h / (H2 - H1 - 0.35)]; // glass: one run of the picture for each bay and floor

  // ── the ground: lane asphalt, then pale concrete under and behind the building, with a side down to the earth ──
  {
    const prof = [{ e: () => 0, c: 0 }, { e: u => Math.max(0, lane(u) - 0.05), c: 0 }, { e: u => lane(u) + 0.05, c: 1 }, { e: u => Math.max(lane(u) + 0.05, paved(u)), c: 1 }, { e: u => Math.max(lane(u) + 0.05, paved(u)), c: 1, drop: 1 }];
    const cols = prof.map(p => ({ d: j => s * (edge(j) + p.e(Math.max(0, pitAlong(T, j)))), h: p.drop ? -4 : 0.0, c: p.c })); if (s > 0) cols.reverse();
    strip(scene, T, cols, { on: j => pitAlong(T, j) >= 0, worldUV: 6.5, color: (j, c, x, z) => { const k = cols[c].c ? 3.5 * (0.88 + 0.16 * noise(x * 0.06, z * 0.06)) : 2.35 * (0.86 + 0.2 * noise(x * 0.05, z * 0.05)); return [k, k * 0.99, k * 0.965]; } },
      pbr('asphalt_track', 1, 1, aniso, { vertexColors: true, roughness: 1 }), { receiveShadow: true, name: 'pit-lane' });
    // the line along the fast lane's edge
    const white = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const on = j => { const u = pitAlong(T, j); return u > ease * 0.9 && u < len - ease * 0.9; };
    let line = [{ d: j => s * (edge(j) + 4.55), h: 0.006 }, { d: j => s * (edge(j) + 4.7), h: 0.006 }]; if (s > 0) line.reverse();
    strip(scene, T, line, { on }, white, { receiveShadow: true, name: 'pit-paint' });
  }
  const up = 0.012; // paint lies this far above the ground
  const mark = (u, e, w, d, hex, k = 1) => put('paint', tint(panel(w, d, [0, 0, 1, 1], 'up', 0, up, 0), hex, k), frame(u, e));
  for (const u of [ease, len - ease]) mark(u, laneW / 2, 0.3, laneW - 0.6, '#e9e9e4'); // the lines where the speed limit begins and ends

  // ── the pit building ──
  const M = new THREE.Matrix4(), gd = Math.min(8, deep - 1.5);
  for (let b = 0; b < bays; b++) {
    const u = u0 + (b + 0.5) * BAY; frame(u, laneW, M);
    const tower = b >= bays - 2, team = tower ? -1 : Math.floor((along > 0 ? b : bays - 3 - b) / per), col = team >= 0 ? TEAMS[team][1] : '#15181c';
    put('white', box(0.5, H1, 0.7, -BAY / 2, 0, 0.15), M); if (b === bays - 1) put('white', box(0.5, H1, 0.7, BAY / 2, 0, 0.15), M);
    put('white', box(BAY, H1 - DOOR_H, 0.5, 0, DOOR_H, 0.25), M);                                  // the beam over the door
    if (!tower) {
      put('signs', panel(DOOR, 0.82, signUV(team), 'front', 0, DOOR_H + (H1 - DOOR_H) / 2, -0.012), M);
      // inside the garage
      put('garage', panel(DOOR, gd, G.floor, 'up', 0, 0.02, 0.3 + gd / 2), M); put('garage', panel(DOOR, DOOR_H, G.back, 'front', 0, DOOR_H / 2, 0.3 + gd), M); put('garage', panel(DOOR, gd, G.ceil, 'down', 0, DOOR_H, 0.3 + gd / 2), M);
      put('garage', panel(gd, DOOR_H, G.side, 'left', DOOR / 2, DOOR_H / 2, 0.3 + gd / 2), M); { const g = panel(gd, DOOR_H, G.side, 'right', -DOOR / 2, DOOR_H / 2, 0.3 + gd / 2), a = g.attributes.uv; for (let q = 0; q < a.count; q++) a.setX(q, G.side[0] + G.side[2] - a.getX(q)); put('garage', g, M); }
      put('tint', tint(box(DOOR, 0.8, 0.04, 0, 2.55, 0.3 + gd - 0.05), col), M); put('signs', panel(4.6, 0.58, signUV(team), 'front', 0, 2.95, 0.3 + gd - 0.08), M);
      put('tint', tint(box(DOOR, 0.02, 0.4, 0, 0.02, 0.55), col), M);                              // the team's line across the door
      put('tint', tint(box(1.5, 0.95, 0.7, 2.2 * (b % 2 ? 1 : -1), 0.02, 0.3 + gd - 1.2), col, 0.8), M); // a tool chest
      for (const sx of [-1, 1]) for (let q = 0; q < 2; q++) put('dark', new THREE.CylinderGeometry(0.36, 0.36, 1.2, 12).translate(sx * (2.75 - q * 0.02), 0.6, 1.1 + q * 0.8), M); // tyres in their stacks
      put('dark', box(DOOR + 1, H1 - 0.1, deep - gd - 0.6, 0, 0, 0.3 + gd + (deep - gd - 0.6) / 2), M);                      // the rooms behind the garage (dark through the back wall's edge gaps)
      put('white', box(BAY, H1, 0.3, 0, 0, deep - 0.3), M);                                          // the back wall of the building
    } else {
      put('white', box(BAY, DOOR_H, deep - 0.3, 0, 0, 0.3 + (deep - 0.3) / 2), M);
      put('signs', panel(DOOR, 0.82, signUV(b === bays - 1 ? 11 : 12), 'front', 0, DOOR_H + (H1 - DOOR_H) / 2, -0.012), M);
      put('glass', panel(DOOR, 2.4, tiled(DOOR, 2.4), 'front', 0, 1.9, 0.28), M);
    }
    // the floor above: a terrace over the lane with people at the rail, glass behind it, and the roof over both
    put('white', box(BAY, 0.35, 3.4, 0, H1, 0.5), M);
    put('dark', box(BAY, 0.07, 0.07, 0, H1 + 1.42, -1.15), M); for (let q = 0; q < 5; q++) put('dark', box(0.05, 1.1, 0.05, -BAY / 2 + (q + 0.5) * BAY / 5, H1 + 0.35, -1.15), M);
    if (!tower) { const g = panel(BAY - 0.4, 1.62, [0, 0, 1, 1], 'front', 0, H1 + 0.35 + 0.81, -0.75), a = g.attributes.uv, o = rnd(b * 5.1); for (let q = 0; q < a.count; q++) a.setX(q, o + a.getX(q) * 0.3); put('people', g, M); }
    put('dark', box(BAY, H2 - H1 - 0.35, deep - 2.05, 0, H1 + 0.35, 2.05 + (deep - 2.05) / 2), M);
    put('glass', panel(BAY, H2 - H1 - 0.35, tiled(BAY, H2 - H1 - 0.35), 'front', 0, H1 + 0.35 + (H2 - H1 - 0.35) / 2, 2.03), M);
    put('glass', panel(BAY, H2 - H1 - 0.35, tiled(BAY, H2 - H1 - 0.35), 'back', 0, H1 + 0.35 + (H2 - H1 - 0.35) / 2, deep + 0.02), M);
    if (!tower) {
      put('roof', box(BAY, 0.4, deep + 3.2, 0, H2 + 0.1, deep / 2 - 1.6 + 0.3), M);                 // the roof, reaching out over the terrace
      if (b % 3 === 1) put('roof', box(2.6, 1.1, 1.8, (rnd(b) - 0.5) * 3, H2 + 0.5, deep * (0.45 + rnd(b + 3) * 0.3)), M); // plant on the roof
      for (const sx of [-1, 1]) put('dark', box(0.16, H2 - H1 - 0.25, 0.16, sx * BAY / 2, H1 + 0.35, -1.0), M); // the roof's columns
      if (b % 2 === 0) { // a flag on the roof's edge
        put('dark', box(0.07, 4.2, 0.07, -BAY / 2, H2 + 0.5, -1.5), M);
        put('tint', tint(box(1.9, 1.15, 0.03, -BAY / 2 + 0.98 * along, H2 + 3.5, -1.5), team >= 0 && b % 4 === 0 ? col : ['#c1121f', '#f4f1ec', '#0b3d91', '#ffd21a'][Math.floor(rnd(b) * 4)]), M);
      }
      if (b % per === 0) { // the frame over the team's box in the lane, with its light
        const cx = per === 2 ? BAY / 2 : 0;
        for (const sx of [-1.7, 1.7]) put('dark', box(0.14, 0.14, 5.4, cx + sx, 3.5, -2.7), M);
        put('dark', box(3.54, 0.14, 0.14, cx, 3.5, -5.4), M); put('dark', box(0.55, 0.3, 0.3, cx, 3.18, -5.4), M); put('tint', tint(box(0.18, 0.18, 0.04, cx, 3.24, -5.57), '#19e04b', 2.2), M);
      }
    }
  }
  if (bays) {
    // the tower: three more glass floors over the last two bays, a roof with a wide brim, a mast
    const top = H2 + 3 * 3.6, w = 2 * BAY; frame(u1 - BAY, laneW, M);
    put('dark', box(w - 0.3, top - H2, deep - 0.3, 0, H2, deep / 2 + 0.15), M);
    for (const [face, ww, x, z] of [['front', w, 0, 0.13], ['back', w, 0, deep + 0.02], ['right', deep, w / 2 + 0.02, deep / 2 + 0.15], ['left', deep, -w / 2 - 0.02, deep / 2 + 0.15]]) put('glass', panel(ww, top - H2, [0, 0, ww / BAY, 3], face, x, H2 + (top - H2) / 2, z), M);
    put('roof', box(w + 3, 0.45, deep + 3, 0, top, deep / 2 + 0.15), M); put('white', box(w + 0.6, 0.3, deep + 0.6, 0, H2 - 0.05, deep / 2 + 0.15), M);
    put('dark', box(0.12, 7, 0.12, 2, top + 0.45, deep / 2), M); put('signs', panel(9, 1.1, signUV(14), 'front', 0, top - 1.0, 0.1), M);
    // the building's two ends
    for (const [uu, sx] of [[u0, -1], [u1, 1]]) { frame(uu, laneW, M); put('white', box(0.45, H2 + 0.1, deep, sx * 0.22, 0, deep / 2 + 0.15), M); }
  }

  // ── in the lane: each team's box, and its stand on the pit wall ──
  for (let k = 0; k < teams; k++) {
    const b = along > 0 ? k * per : bays - 2 - (k + 1) * per, u = u0 + (b + per / 2) * BAY, col = TEAMS[k][1], e0 = laneW - 8.2, e1 = laneW - 3.4;
    mark(u - 2.7, (e0 + e1) / 2, 0.1, e1 - e0, '#e9e9e4'); mark(u + 2.7, (e0 + e1) / 2, 0.1, e1 - e0, '#e9e9e4'); mark(u, e0, 5.5, 0.1, '#e9e9e4'); mark(u, e1 - 0.3, 5.3, 0.6, col);
    mark(u, e0 + 1.2, 0.12, 1.6, '#f2c81d'); mark(u, e0 + 0.4, 1.4, 0.12, '#f2c81d');           // where the front wheels stop
    frame(u, 0.95, M);
    put('dark', box(3.9, 1.0, 0.55, 0, 0, -0.1), M); put('tint', tint(box(3.9, 0.22, 0.03, 0, 0.62, 0.19), col), M); put('dark', box(3.9, 0.5, 0.06, 0, 1.25, -0.3), M); put('tint', tint(box(3.6, 0.36, 0.02, 0, 1.32, -0.26), '#1f6fd0', 1.6), M);
    for (let q = 0; q < 4; q++) put('dark', box(0.42, 0.5, 0.42, -1.35 + q * 0.9, 0.55, 0.55), M); // the seats
    for (const sx of [-1.95, 1.95]) for (const sz of [-0.5, 0.75]) put('dark', box(0.07, 2.5, 0.07, sx, 0, sz), M);
    put('roof', box(4.4, 0.09, 1.9, 0, 2.5, 0.12), M);
  }
  // ── behind the building: two trucks for each team ──
  if (bays && yard >= 11) for (let k = 0; k < teams; k++) {
    const b = along > 0 ? k * per : bays - 2 - (k + 1) * per, u = u0 + (b + per / 2) * BAY, L = Math.min(13.5, yard - 4.5), col = TEAMS[k][1];
    for (const sx of per === 2 ? [-3.4, 3.4] : [0]) {
      frame(u + sx, laneW + deep + 2.2, M);
      put('tint', tint(box(2.55, 2.75, L, 0, 1.15, L / 2), '#eef0f2'), M); put('tint', tint(box(2.58, 0.7, L - 0.4, 0, 1.6, L / 2), col), M);
      put('dark', box(2.4, 1.1, L - 1, 0, 0.05, L / 2), M); put('tint', tint(box(2.5, 2.9, 2.3, 0, 0.5, L + 1.35), col, 0.85), M); put('dark', box(2.3, 0.9, 0.06, 0, 2.1, L + 2.52), M);
    }
  }

  const mats = {
    white: new THREE.MeshStandardMaterial({ color: 0xd6d9dc, roughness: 0.82 }),
    roof: new THREE.MeshStandardMaterial({ color: 0xa9aeb3, roughness: 0.7, metalness: 0.2 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.6, metalness: 0.35 }),
    tint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    glass: new THREE.MeshStandardMaterial({ map: glassTex(canvasTex), roughness: 0.07, metalness: 0.92, envMapIntensity: 1.25 }),
    signs: new THREE.MeshStandardMaterial({ map: signs(canvasTex), roughness: 0.55 }),
    people: new THREE.MeshStandardMaterial({ map: people(canvasTex), alphaTest: 0.5, roughness: 0.9, side: THREE.DoubleSide })
  };
  { const g = garage(canvasTex); mats.garage = new THREE.MeshStandardMaterial({ map: g, emissive: 0xffffff, emissiveMap: g, emissiveIntensity: 0.2, roughness: 0.55 }); }
  for (const key in lists) {
    const m = new THREE.Mesh(mergeGeometries(lists[key]), mats[key]); m.name = 'pit'; m.receiveShadow = true; m.castShadow = ['white', 'roof', 'dark', 'tint', 'glass'].includes(key);
    scene.add(m);
  }
  return { u0, u1, laneW, deep, bays, teams };
}
