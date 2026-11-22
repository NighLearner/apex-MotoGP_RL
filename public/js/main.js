import * as THREE from 'three';
import { TRACK_DEFS, buildTrack, locate, wrapPi, inDrsZone } from './track.js';
import { F1, TEAMS, teamStats, newCar, placeOnGrid, stepCar, updateLap, speedProfile, botInput, rpmFor } from './physics.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const hex = n => '#' + n.toString(16).padStart(6, '0');
const fmt = t => { if (!t || t <= 0) return '–'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3); };
const show = (id, on) => $(id).classList.toggle('hidden', !on);

// ───────────────────────── renderer ─────────────────────────
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 4000);
let scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0d12);
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

// ───────────────────────── state ─────────────────────────
let ws, me = null, room = null, race = null;
let myTeam = +(localStorage.apxTeam || 0), camMode = 0, soundOn = true;
const trackCache = {}, profCache = {};
const getTrack = k => trackCache[k] || (trackCache[k] = buildTrack(TRACK_DEFS[k]));

// ───────────────────────── menu ─────────────────────────
$('name').value = localStorage.apxName || '';
$('num').value = localStorage.apxNum || (1 + Math.floor(Math.random() * 99));
function drawTeams() {
  $('teams').innerHTML = '';
  TEAMS.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = i === myTeam ? 'on' : '';
    b.innerHTML = `<i style="background:${hex(t.col)};border-color:${hex(t.acc)}"></i>`;
    b.append(t.name);
    b.onclick = () => { myTeam = i; localStorage.apxTeam = i; drawTeams(); };
    $('teams').append(b);
  });
  const t = TEAMS[myTeam], s = teamStats(t), num = clamp(+$('num').value | 0, 1, 99);
  const row = (l, v, f) => `<div class="stat"><span>${l}</span><div><i style="width:${clamp(f, 0.05, 1) * 100}%"></i></div><b>${v}</b></div>`;
  $('card').innerHTML = `<h3>${t.name}<em style="background:${hex(t.col)};color:${hex(t.acc)}">${num}</em></h3><p>${t.tag}</p>` +
    row('Power', s.hp + ' hp', (s.hp - 960) / 70) +
    row('Top speed', Math.min(362, s.top) + ' km/h', (s.top - 340) / 22) +
    row('Downforce', s.down + ' kg', (s.down - 1450) / 280) +
    row('Cornering', s.cornerG + ' g', (s.cornerG - 3.9) / 0.5) +
    row('Tyre life', s.tyre + '%', s.tyre / 140) +
    row('Battery', s.mj + ' MJ', s.mj / 5) +
    `<p style="margin:10px 0 0">798 kg · 8 gears · DRS · 0–100 km/h in 2.5 s</p>`;
}
$('num').oninput = drawTeams; drawTeams();

function profile() {
  const name = $('name').value.trim() || 'Driver', num = clamp(+$('num').value | 0, 1, 99);
  localStorage.apxName = name; localStorage.apxNum = num;
  return { name, num, team: myTeam };
}
function connect(first) {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => first && send(first);
  ws.onmessage = e => onMsg(JSON.parse(e.data));
  ws.onclose = () => { if (room) { $('err').textContent = 'Connection to the game server was lost.'; endRace(); room = null; show('lobby', false); show('results', false); show('menu', true); } };
}
const send = m => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
function go(m) { $('err').textContent = ''; initAudio(); if (ws && ws.readyState === 1) send(m); else connect(m); }
$('solo').onclick = () => go({ t: 'create', solo: true, ...profile() });
$('create').onclick = () => go({ t: 'create', ...profile() });
$('join').onclick = () => { const code = $('code').value.trim().toUpperCase(); if (code.length !== 4) return $('err').textContent = 'Enter the 4-letter room code.'; go({ t: 'join', code, ...profile() }); };
const leaveAll = () => { send({ t: 'leave' }); location.href = location.pathname; };
$('leaveL').onclick = leaveAll; $('bleave').onclick = leaveAll;
const qCode = new URLSearchParams(location.search).get('room'); if (qCode) $('code').value = qCode.toUpperCase();

// ───────────────────────── lobby ─────────────────────────
for (const k in TRACK_DEFS) $('ctrack').add(new Option(TRACK_DEFS[k].name, k));
for (const n of [1, 2, 3, 5, 8, 10, 15, 20]) $('claps').add(new Option(n, n));
for (let n = 0; n <= 7; n++) $('cbots').add(new Option(n, n));
const pushCfg = () => send({ t: 'cfg', cfg: { track: $('ctrack').value, laps: +$('claps').value, bots: +$('cbots').value } });
$('ctrack').onchange = () => { $('claps').value = TRACK_DEFS[$('ctrack').value].defaultLaps; pushCfg(); };
$('claps').onchange = $('cbots').onchange = pushCfg;
$('start').onclick = () => send({ t: 'start' });
$('next').onclick = () => send({ t: 'lobby' });

function drawLobby() {
  const host = room.hostId === me;
  $('lcode').textContent = room.code;
  $('lhint').textContent = `Friends open ${location.host} and enter this code. Up to 8 players.`;
  $('lplayers').innerHTML = '';
  for (const p of room.players) {
    const d = document.createElement('div'); d.className = 'pl';
    const t = TEAMS[p.ci];
    d.innerHTML = `<i style="background:${hex(t.col)};border:2px solid ${hex(t.acc)}"></i>`;
    d.append(`#${p.num} ${p.name}`);
    const em = document.createElement('em');
    em.textContent = t.name + (p.id === room.hostId ? ' · host' : '') + (room.points[p.id] ? ` · ${room.points[p.id]} pts` : '');
    d.append(em); $('lplayers').append(d);
  }
  $('ctrack').value = room.cfg.track; $('claps').value = room.cfg.laps; $('cbots').value = room.cfg.bots;
  $('ctrack').disabled = $('claps').disabled = $('cbots').disabled = !host;
  show('start', host);
  $('lwait').textContent = room.phase === 'race' ? 'A race is in progress. You join the next one.' : host ? '' : 'Waiting for the host to start the race…';
  const rec = (room.records || {})[room.cfg.track] || [];
  $('lrecs').textContent = rec.length ? 'Track records: ' + rec.map((r, i) => `${i + 1}. ${fmt(r.time)} ${r.name}`).join('   ') : 'No lap records on this track yet.';
}

function onMsg(m) {
  switch (m.t) {
    case 'err': $('err').textContent = m.msg; break;
    case 'room': {
      const wasHost = room && room.hostId === me;
      room = m; me = m.you;
      if (race) {
        if (!wasHost && room.hostId === me) for (const c of race.cars.values()) if (c.bot) { c.local = true; c.lapStart = race.time; }
        if (room.phase === 'lobby') endRace();
      }
      if (!race) { show('menu', false); show('results', room.phase === 'results' && !!$('rtable').innerHTML); show('lobby', $('results').classList.contains('hidden')); drawLobby(); }
      $('next').classList.toggle('hidden', room.hostId !== me);
      $('rwait').textContent = room.hostId === me ? '' : 'Waiting for the host…';
      break;
    }
    case 'start': startRace(m); break;
    case 's': if (race) for (const a of m.c) { const c = race.cars.get(a[0]); if (c && !c.local) c.net = { x: a[1], z: a[2], h: a[3], v: a[4], st: a[5], lap: a[6], s: a[7], f: a[8], t: performance.now() }; } break;
    case 'lap': if (race) { const c = race.cars.get(m.id); if (c && !c.local) { c.last = m.time; if (!c.best || m.time < c.best) c.best = m.time; } if (m.fl) { race.fl = m.id; if (m.id !== me) flash(`Fastest lap: ${c ? c.name : ''} ${fmt(m.time)}`, 2200, 26); } race.recs = m.records; drawRecs(); } break;
    case 'fin': if (race) { const c = race.cars.get(m.id); if (c) { c.fin = true; c.finTime = m.time; c.finPos = m.pos; } } break;
    case 'gone': if (race) { const c = race.cars.get(m.id); if (c) { race.scene.remove(c.mesh); race.cars.delete(m.id); } } break;
    case 'results': drawResults(m); break;
  }
}

function drawResults(m) {
  const rows = m.order.map((o, i) => `<tr class="${o.id === me ? 'me' : ''}"><td>${o.time ? i + 1 : 'DNF'}</td><td></td><td>${o.time ? (i === 0 ? fmt(o.time) : '+' + (o.time - m.order[0].time).toFixed(3)) : '–'}</td><td class="${o.fl ? 'fl' : ''}">${fmt(o.best)}</td><td>${o.pts ? '+' + o.pts : ''}</td><td>${o.total}</td></tr>`).join('');
  $('rtable').innerHTML = '<tr><th>POS</th><th>DRIVER</th><th>TIME</th><th>BEST LAP</th><th>PTS</th><th>TOTAL</th></tr>' + rows;
  [...$('rtable').rows].slice(1).forEach((r, i) => r.cells[1].textContent = m.order[i].name);
  setTimeout(() => { endRace(); show('lobby', false); show('results', true); }, race ? 2500 : 0);
}

// ───────────────────────── scene ─────────────────────────
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

function buildScene(T) {
  const sc = new THREE.Scene();
  sc.background = new THREE.Color(0x8fb8e6);
  sc.fog = new THREE.Fog(0xa9c8e8, 350, 2200);
  sc.add(new THREE.HemisphereLight(0xdfeeff, 0x4c5a3a, 1.5));
  const sun = new THREE.DirectionalLight(0xfff2d8, 1.6); sun.position.set(300, 500, 200); sc.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), new THREE.MeshLambertMaterial({ color: 0x3f7a3a }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -1.05; sc.add(ground);

  // road ribbon
  const N = T.N, hw = T.halfW, BASE = -1;
  const offs = [hw + T.runL + 20, hw + T.runL, hw + 1.2, hw, -hw, -hw - 1.2, -hw - T.runR, -hw - T.runR - 20];
  const pos = [], col = [];
  const P = (i, e) => { const d = offs[e], y = (e === 0 || e === 7) ? BASE : T.y[i] - d * Math.tan(T.bank[i]) + (e === 2 || e === 5 ? 0.01 : 0); return [T.x[i] + T.nx[i] * d, y, T.z[i] + T.nz[i] * d]; };
  const C = { grass: [0.29, 0.56, 0.27], grass2: [0.25, 0.5, 0.24], road: [0.2, 0.2, 0.22], road2: [0.215, 0.215, 0.235], red: [0.82, 0.13, 0.15], white: [0.93, 0.93, 0.93] };
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, curve = Math.abs(T.k[i]) > 0.003, alt = (i >> 1) & 1, alt2 = (i >> 3) & 1;
    for (let e = 0; e < 7; e++) {
      let c = e === 3 ? (alt2 ? C.road : C.road2) : (e === 2 || e === 5) ? (curve ? (alt ? C.red : C.white) : C.white) : (alt2 ? C.grass : C.grass2);
      const a = P(i, e), b = P(i, e + 1), c2 = P(j, e), d = P(j, e + 1);
      pos.push(...a, ...c2, ...b, ...b, ...c2, ...d);
      for (let q = 0; q < 6; q++) col.push(...c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  sc.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));

  // walls
  const wp = [], wc = [];
  for (const e of [1, 6]) for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, a = P(i, e), b = P(j, e), c = ((i >> 2) & 1) ? [0.78, 0.8, 0.84] : [0.2, 0.32, 0.7];
    wp.push(a[0], a[1], a[2], b[0], b[1], b[2], a[0], a[1] + 1.3, a[2], a[0], a[1] + 1.3, a[2], b[0], b[1], b[2], b[0], b[1] + 1.3, b[2]);
    for (let q = 0; q < 6; q++) wc.push(...c);
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3));
  sc.add(new THREE.Mesh(wg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));

  // start line
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 32; const cx = cv.getContext('2d');
  for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { cx.fillStyle = (x + y) & 1 ? '#111' : '#eee'; cx.fillRect(x * 16, y * 16, 16, 16); }
  const line = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv) }));
  line.rotation.set(-Math.PI / 2, 0, 0); const lg = new THREE.Group(); lg.add(line);
  lg.position.set(T.x[0], T.y[0] + 0.03, T.z[0]); lg.rotation.set(0, T.th[0], -T.bank[0], 'YXZ'); sc.add(lg);

  // gantry with start lights
  const gi = Math.round(16 / T.ds), gan = new THREE.Group(), dark = new THREE.MeshLambertMaterial({ color: 0x23262e });
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 9, 0.6), dark); p.position.set(sx * (hw + 2), 4.5, 0); gan.add(p); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 5, 1.4, 0.8), dark); beam.position.y = 8.3; gan.add(beam);
  const lamps = [];
  for (let q = 0; q < 5; q++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 8), new THREE.MeshBasicMaterial({ color: 0x330808 })); l.position.set((q - 2) * 1.15, 7.1, -0.5); gan.add(l); lamps.push(l); }
  gan.position.set(T.x[gi], T.y[gi], T.z[gi]); gan.rotation.y = T.th[gi]; sc.add(gan);

  // grandstands on the main straight
  const r = rng(7);
  for (let q = -70; q <= 60; q += 13) {
    const i = (q + N) % N, d = hw + T.runL + 30;
    const st = new THREE.Mesh(new THREE.BoxGeometry(14, 9, 24), new THREE.MeshLambertMaterial({ color: [0x3d5a9a, 0xb7402f, 0xd9b233, 0x4a8f5b][Math.floor(r() * 4)] }));
    st.position.set(T.x[i] + T.nx[i] * d, 3.5, T.z[i] + T.nz[i] * d); st.rotation.y = T.th[i]; st.rotation.z = 0.25; sc.add(st);
  }
  // trees
  const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(3, 9, 7), new THREE.MeshLambertMaterial({ color: 0x2c6a35 }), 420);
  const dm = new THREE.Object3D(), o = {}; let n = 0, tries = 0;
  while (n < 420 && tries++ < 4000) {
    const i = Math.floor(r() * N), side = r() < 0.5 ? 1 : -1, d = side * (hw + 40 + r() * 140);
    const x = T.x[i] + T.nx[i] * d, z = T.z[i] + T.nz[i] * d;
    locate(T, x, z, -1, o); if (Math.abs(o.d) < hw + Math.max(T.runL, T.runR) + 26) continue;
    const s = 0.7 + r() * 0.9; dm.position.set(x, BASE + 4.5 * s, z); dm.scale.setScalar(s); dm.updateMatrix(); trees.setMatrixAt(n++, dm.matrix);
  }
  trees.count = n; sc.add(trees);
  return { sc, lamps };
}

function numTexture(num, bg, fg) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 64, 64); x.fillStyle = fg; x.font = '900 44px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(num, 32, 35);
  return new THREE.CanvasTexture(c);
}
function makeCar(c) {
  const t = c.tm, G = new THREE.Group();
  const body = new THREE.MeshLambertMaterial({ color: t.col }), acc = new THREE.MeshLambertMaterial({ color: t.acc });
  const carbon = new THREE.MeshLambertMaterial({ color: 0x15161a }), tyre = new THREE.MeshLambertMaterial({ color: 0x0c0c0e });
  const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); G.add(b); return b; };
  box(1.5, 0.08, 3.9, carbon, 0, 0.13, -0.1);                 // floor
  box(0.72, 0.42, 2.7, body, 0, 0.42, 0.25);                 // tub
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.3, 1.9, 4), body); nose.rotation.set(Math.PI / 2, Math.PI / 4, 0, 'XYZ'); nose.position.set(0, 0.36, 2.35); G.add(nose);
  box(0.5, 0.36, 1.7, body, 0.6, 0.36, -0.35); box(0.5, 0.36, 1.7, body, -0.6, 0.36, -0.35); // sidepods
  box(0.5, 0.05, 1.7, acc, 0.6, 0.56, -0.35); box(0.5, 0.05, 1.7, acc, -0.6, 0.56, -0.35);
  box(0.42, 0.5, 1.9, body, 0, 0.66, -1.1);                  // engine cover
  box(0.3, 0.2, 0.5, carbon, 0, 0.98, -0.25);                // airbox
  box(1.95, 0.05, 0.55, acc, 0, 0.14, 3.0);                  // front wing
  box(0.05, 0.25, 0.6, body, 0.97, 0.24, 3.0); box(0.05, 0.25, 0.6, body, -0.97, 0.24, 3.0);
  box(1.05, 0.06, 0.42, carbon, 0, 0.92, -2.55);             // rear wing main plane
  box(0.05, 0.62, 0.7, body, 0.53, 0.86, -2.5); box(0.05, 0.62, 0.7, body, -0.53, 0.86, -2.5);
  box(0.12, 0.5, 0.12, carbon, 0, 0.65, -2.45);
  const flap = new THREE.Group(); flap.position.set(0, 1.07, -2.72); G.add(flap);
  const fm = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.22, 0.04), acc); fm.position.set(0, 0, 0.0); flap.add(fm);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 6, 14, Math.PI), carbon); halo.rotation.x = -Math.PI / 2; halo.position.set(0, 0.78, 0.35); G.add(halo);
  box(0.05, 0.2, 0.05, carbon, 0, 0.7, 0.69);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), acc); helm.position.set(0, 0.7, 0.2); G.add(helm);
  const tex = numTexture(c.num, hex(t.col), hex(t.acc)), nm = new THREE.MeshBasicMaterial({ map: tex });
  const n1 = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), nm); n1.rotation.x = -Math.PI / 2; n1.position.set(0, 0.64, 1.25); G.add(n1);
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), nm); p.rotation.y = sx * Math.PI / 2; p.position.set(sx * 0.565, 0.86, -2.5); G.add(p); }
  const brake = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.05), new THREE.MeshBasicMaterial({ color: 0x440000 })); brake.position.set(0, 0.42, -2.72); G.add(brake);
  const wheels = [], pivots = [];
  for (const [x, z, w] of [[0.84, 1.8, 0.33], [-0.84, 1.8, 0.33], [0.82, -1.8, 0.42], [-0.82, -1.8, 0.42]]) {
    const pv = new THREE.Group(); pv.position.set(x, 0.36, z); G.add(pv);
    const wg = new THREE.CylinderGeometry(0.36, 0.36, w, 16); wg.rotateZ(Math.PI / 2);
    const wm = new THREE.Mesh(wg, tyre); pv.add(wm);
    const hub = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.36, 0.1), acc); wm.add(hub);
    wheels.push(wm); if (z > 0) pivots.push(pv);
  }
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 6), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.32, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.04; G.add(sh);
  // name tag
  const tc = document.createElement('canvas'); tc.width = 256; tc.height = 48; const tx = tc.getContext('2d');
  tx.fillStyle = 'rgba(10,12,18,.7)'; tx.fillRect(0, 0, 256, 48); tx.fillStyle = hex(t.col); tx.fillRect(0, 0, 10, 48);
  tx.fillStyle = '#fff'; tx.font = '700 26px Arial'; tx.textBaseline = 'middle'; tx.fillText(`${c.num} ${c.name}`, 18, 25);
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(tc), depthTest: false })); tag.scale.set(3.6, 0.68, 1); tag.position.y = 2.1; G.add(tag);
  G.rotation.order = 'YXZ';
  c.mesh = G; c.parts = { wheels, pivots, flap, brake, tag };
  return G;
}

// ───────────────────────── race ─────────────────────────
function startRace(m) {
  endRace();
  const key = m.cfg.track, T = getTrack(key), prof = profCache[key] || (profCache[key] = speedProfile(T));
  const { sc, lamps } = buildScene(T);
  const cars = new Map();
  m.grid.forEach((g, i) => {
    const c = newCar(g.id, g.name, g.ci, g.bot, g.skill, g.num);
    placeOnGrid(c, T, i);
    c.local = g.id === me || (g.bot && m.hostId === me);
    sc.add(makeCar(c)); cars.set(g.id, c);
  });
  const now = performance.now();
  race = { T, prof, key, laps: m.cfg.laps, scene: sc, lamps, cars, lightsAt: now + 2500, goAt: now + 7500 + m.hold, go: false, time: 0, order: [...cars.values()], fl: null,
    recs: (room.records || {})[key] || [], my: cars.get(me), camH: 0, trace: [], bestTrace: null, sendT: 0, hudT: 0, solo: cars.size === 1 };
  if (race.my) { race.camH = race.my.h; race.my.manual = manualGears; race.my.parts.tag.visible = false; }
  scene = sc;
  show('menu', false); show('lobby', false); show('results', false); show('hud', true);
  $('trk').textContent = T.name; drawRecs(); drawMiniBase();
  $('help').style.opacity = 0.85; setTimeout(() => $('help').style.opacity = 0, 14000);
  $('banner').textContent = ''; show('lights', true);
}
function endRace() { if (!race) return; race = null; scene = new THREE.Scene(); scene.background = new THREE.Color(0x0b0d12); show('hud', false); if (eng) eng.gain.gain.value = 0; }
function drawRecs() {
  const r = race.recs || [];
  $('recs').innerHTML = '<small>TRACK TOP 3</small>' + (r.length ? r.map((x, i) => `<div><b>${i + 1} ${fmt(x.time)}</b> <span></span></div>`).join('') : '<div>No times yet</div>');
  [...$('recs').querySelectorAll('span')].forEach((s, i) => s.textContent = r[i].name);
}
let bannerT = 0;
function flash(txt, ms, size) { $('banner').textContent = txt; $('banner').style.fontSize = (size || 54) + 'px'; bannerT = performance.now() + ms; }

// ───────────────────────── input ─────────────────────────
const keys = {}, touch = {}; let pSteer = 0, manualGears = false, ersLatch = false;
const inp = { thr: 0, brk: 0, steer: 0, ers: false };
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (!race || !race.my) return;
  const c = race.my;
  if (e.code === 'Space') toggleDrs();
  if (e.code === 'KeyC') camMode = (camMode + 1) % 3;
  if (e.code === 'KeyM') setManual(!manualGears);
  if (e.code === 'KeyE') shift(1);
  if (e.code === 'KeyQ') shift(-1);
  if (e.code === 'KeyR') resetCar(c);
});
addEventListener('keyup', e => { keys[e.code] = false; });
function toggleDrs() { const c = race && race.my; if (c && c.drsOK) c.drs = !c.drs; }
function shift(d) { const c = race && race.my; if (!c || !c.manual) return; if (d > 0 && c.gear < 8) c.gear++; if (d < 0 && c.gear > 1 && rpmFor(c.gear - 1, Math.abs(c.v)) < 13300) c.gear--; }
function setManual(on) { manualGears = on; if (race && race.my) race.my.manual = on; $('bgear').textContent = 'Gears: ' + (on ? 'Manual' : 'Auto'); $('gmode').textContent = on ? 'MANUAL' : 'AUTO'; }
function resetCar(c) { const T = race.T, i = c.idx; c.x = T.x[i]; c.z = T.z[i]; c.h = T.th[i]; c.v = 0; c.rev = false; c.gear = 1; locate(T, c.x, c.z, i, c); c.prevS = c.s; }
$('bcam').onclick = () => camMode = (camMode + 1) % 3;
$('bgear').onclick = () => setManual(!manualGears);
$('bsnd').onclick = () => { soundOn = !soundOn; $('bsnd').textContent = 'Sound: ' + (soundOn ? 'On' : 'Off'); };
$('bfs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
if ('ontouchstart' in window) document.body.classList.add('touch');
for (const b of document.querySelectorAll('#touch button')) {
  const k = b.dataset.k;
  b.addEventListener('pointerdown', e => { e.preventDefault(); touch[k] = true; if (k === 'drs') toggleDrs(); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => touch[k] = false);
}
let padPrev = [];
function readInput(dt) {
  let thr = (keys.ArrowUp || keys.KeyW || touch.gas) ? 1 : 0, brk = (keys.ArrowDown || keys.KeyS || touch.brake) ? 1 : 0;
  let st = ((keys.ArrowLeft || keys.KeyA || touch.left) ? 1 : 0) - ((keys.ArrowRight || keys.KeyD || touch.right) ? 1 : 0);
  let ers = !!(keys.ShiftLeft || keys.ShiftRight || touch.ers), analog = false;
  const pad = navigator.getGamepads ? [...navigator.getGamepads()].find(p => p) : null;
  if (pad) {
    const b = pad.buttons, ax = pad.axes[0] || 0;
    if (b[7] && b[7].value > 0.03) thr = Math.max(thr, b[7].value);
    if (b[6] && b[6].value > 0.03) brk = Math.max(brk, b[6].value);
    if (Math.abs(ax) > 0.08) { st = -Math.sign(ax) * Math.pow((Math.abs(ax) - 0.08) / 0.92, 1.5); analog = true; }
    const edge = i => b[i] && b[i].pressed && !padPrev[i];
    if (edge(0)) shift(1); if (edge(2)) shift(-1); if (edge(3)) toggleDrs();
    if (b[1] && b[1].pressed) ers = true;
    padPrev = b.map(x => x.pressed);
  }
  if (analog) pSteer = st;
  else { const rate = st === 0 ? 5.5 : (Math.sign(st) !== Math.sign(pSteer) && pSteer !== 0 ? 9 : 3.4); pSteer += clamp(st - pSteer, -rate * dt, rate * dt); }
  inp.thr = thr; inp.brk = brk; inp.steer = pSteer; inp.ers = ers;
  return inp;
}

// ───────────────────────── audio ─────────────────────────
let actx, eng;
function initAudio() {
  if (actx) return;
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    const o1 = actx.createOscillator(), o2 = actx.createOscillator(), f = actx.createBiquadFilter(), g = actx.createGain(), g2 = actx.createGain();
    o1.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 1400; g.gain.value = 0; g2.gain.value = 0.35;
    o1.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(actx.destination); o1.start(); o2.start();
    eng = { o1, o2, f, gain: g };
  } catch { }
}

// ───────────────────────── simulation ─────────────────────────
const H = 1 / 120; let acc = 0, last = performance.now();
const hold = { thr: 0, brk: 1, steer: 0, ers: false };

function gapAhead(c) { // seconds to the car ahead on track
  const o = race.order, i = o.indexOf(c); if (i <= 0) return 99;
  const a = o[i - 1]; return (a.total - c.total) / Math.max(c.v, 20);
}
function fixedStep() {
  const T = race.T, rt = race.time, list = [...race.cars.values()];
  for (const c of list) {
    if (!c.local) continue;
    c.drsOK = race.go && !c.fin && inDrsZone(T, c.s) && (race.solo ? c.lap >= 1 : (c.lap >= 2 && gapAhead(c) < 1.0));
    let i;
    if (!race.go) { c.thr = 0; c.brk = 1; if (c === race.my) { const p = readInput(H); c.thr = p.thr; c.rpm = F1.rpmIdle + p.thr * 6500; } continue; }
    if (c === race.my && !c.fin) i = readInput(H);
    else i = botInput(c, T, race.prof, list, H);
    stepCar(c, i, H, T, list);
    // car-to-car contact
    for (const o of list) {
      if (o === c) continue;
      const dx = c.x - o.x, dz = c.z - o.z; if (dx * dx + dz * dz > 36) continue;
      const fx = Math.sin(o.h), fz = Math.cos(o.h), lon = dx * fx + dz * fz, lat = dx * fz - dz * fx;
      const pl = 5.3 - Math.abs(lon), pw = 1.95 - Math.abs(lat);
      if (pl <= 0 || pw <= 0) continue;
      if (pw < pl * 0.5) { const s = Math.sign(lat || 1) * pw * 0.6; c.x += fz * s; c.z -= fx * s; }
      else if (lon < 0) { const sd = Math.sign(lat || (c.d > 0 ? -1 : 1)) * 0.03; c.x -= fx * pl * 0.5 - fz * sd; c.z -= fz * pl * 0.5 + fx * sd; if (c.v > o.v) c.v = Math.max(o.v * 0.97, Math.min(c.v, 6)); }
      else { c.x += fx * pl * 0.3; c.z += fz * pl * 0.3; }
    }
    if (race.go && updateLap(c, T, rt) === 'lap') {
      send({ t: 'lap', id: c.id, lap: c.lap - 1, time: +c.last.toFixed(3) });
      if (c === race.my) {
        if (c.last === c.best) race.bestTrace = race.trace;
        race.trace = [];
        const rec = race.recs[0];
        flash(c.lap > race.laps ? 'FINISH' : (!rec || c.last < rec.time ? 'TRACK RECORD ' : c.last === c.best ? 'PERSONAL BEST ' : 'LAP ') + (c.lap > race.laps ? '' : fmt(c.last)), 2600, 34);
      }
      if (c.lap > race.laps && !c.fin) { c.fin = true; c.finTime = rt; c.drs = false; send({ t: 'fin', id: c.id, time: +rt.toFixed(3) }); }
    }
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!race) { renderer.render(scene, camera); return; }
  const T = race.T;
  // start lights
  const lit = clamp(Math.floor((now - race.lightsAt) / 1000) + 1, 0, 5);
  if (!race.go) {
    if (now >= race.goAt) { race.go = true; flash('GO!', 1200); setTimeout(() => show('lights', false), 900); }
    const n = race.go ? 0 : lit;
    race.lamps.forEach((l, i) => l.material.color.setHex(i < n ? 0xff1a1a : 0x330808));
    [...$('lights').children].forEach((l, i) => l.classList.toggle('on', i < n));
  }
  race.time = Math.max(0, (now - race.goAt) / 1000);
  acc += dt; let steps = 0; while (acc >= H && steps++ < 8) { fixedStep(); acc -= H; } if (acc > H) acc = 0;

  // remote cars: smooth towards the latest network state
  for (const c of race.cars.values()) {
    if (!c.local && c.net) {
      const n = c.net, age = Math.min(0.4, (now - n.t) / 1000), k = Math.min(1, dt * 10);
      const ex = n.x + Math.sin(n.h) * n.v * age, ez = n.z + Math.cos(n.h) * n.v * age;
      if (Math.hypot(ex - c.x, ez - c.z) > 40) { c.x = ex; c.z = ez; c.h = n.h; }
      c.x += (ex - c.x) * k; c.z += (ez - c.z) * k; c.h += wrapPi(n.h - c.h) * k; c.v = n.v; c.steer = n.st; c.lap = n.lap;
      c.drs = !!(n.f & 1); c.brk = (n.f & 2) ? 1 : 0; if (n.f & 4) c.fin = true;
      locate(T, c.x, c.z, Math.round(n.s / T.ds) % T.N, c); c.y = T.y[c.idx] - c.d * Math.tan(T.bank[c.idx]);
    }
    c.total = (c.lap - 1) * T.len + c.s + (c.lap === 0 ? -T.len * (c.s < T.len / 2 ? 1 : 0) : 0);
    const m = c.mesh, p = c.parts;
    m.position.set(c.x, c.y, c.z);
    m.rotation.set(-Math.atan(T.slope[c.idx]) * Math.cos(wrapPi(c.h - T.th[c.idx])), c.h, -T.bank[c.idx] * Math.cos(wrapPi(c.h - T.th[c.idx])));
    for (const w of p.wheels) w.rotation.x += c.v / 0.36 * dt;
    for (const pv of p.pivots) pv.rotation.y = c.steer * 0.32;
    p.flap.rotation.x += ((c.drs ? -1.15 : 0) - p.flap.rotation.x) * Math.min(1, dt * 12);
    p.brake.material.color.setHex(c.brk > 0.1 ? 0xff2020 : 0x440000);
    if (c !== race.my) p.tag.visible = camera.position.distanceToSquared(m.position) > 324;
  }
  // standings
  race.order = [...race.cars.values()].sort((a, b) => (a.finPos || 99) - (b.finPos || 99) || (b.fin - a.fin) || (a.fin && b.fin ? a.finTime - b.finTime : b.total - a.total));

  // network
  if (now - race.sendT > 50) {
    race.sendT = now; const out = [];
    for (const c of race.cars.values()) if (c.local) out.push([c.id, +c.x.toFixed(2), +c.z.toFixed(2), +c.h.toFixed(3), +c.v.toFixed(1), +c.steer.toFixed(2), c.lap, +c.s.toFixed(1), (c.drs ? 1 : 0) | (c.brk > 0.1 ? 2 : 0) | (c.fin ? 4 : 0)]);
    if (out.length) send({ t: 's', c: out });
  }

  // camera
  const c = race.my || race.order[0];
  if (c) {
    race.camH += wrapPi(c.h - race.camH) * Math.min(1, dt * (camMode === 1 ? 30 : 6));
    const fx = Math.sin(race.camH), fz = Math.cos(race.camH);
    if (camMode === 0) { camera.position.set(c.x - fx * 8.2, c.y + 3.0, c.z - fz * 8.2); camera.lookAt(c.x + fx * 7, c.y + 1.1, c.z + fz * 7); }
    else if (camMode === 1) { camera.position.set(c.x - fx * 0.35, c.y + 1.18, c.z - fz * 0.35); camera.lookAt(c.x + fx * 30, c.y + 0.6 - Math.atan(T.slope[c.idx]) * -30, c.z + fz * 30); }
    else { camera.position.set(c.x - fx * 20, c.y + 16, c.z - fz * 20); camera.lookAt(c.x + fx * 10, c.y, c.z + fz * 10); }
    const fov = (camMode === 1 ? 72 : 60) + Math.abs(c.v) * 0.13;
    if (Math.abs(fov - camera.fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (eng) {
      const f = c.rpm / 42; eng.o1.frequency.value = f; eng.o2.frequency.value = f * 1.5; eng.f.frequency.value = 500 + c.rpm / 8;
      eng.gain.gain.value = soundOn ? 0.035 + (c.thr || 0) * 0.05 : 0;
    }
    drawHud(c, now);
  }
  renderer.render(scene, camera);
}

// ───────────────────────── HUD ─────────────────────────
for (let i = 0; i < 15; i++) $('leds').append(document.createElement('i'));
const leds = [...$('leds').children];
let miniBase, miniTf;
function drawMiniBase() {
  const T = race.T, cv = document.createElement('canvas'); cv.width = cv.height = 170; const x = cv.getContext('2d');
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (let i = 0; i < T.N; i++) { a = Math.min(a, T.x[i]); b = Math.max(b, T.x[i]); c = Math.min(c, T.z[i]); d = Math.max(d, T.z[i]); }
  const sc = 146 / Math.max(b - a, d - c), ox = 85 - (a + b) / 2 * sc, oz = 85 - (c + d) / 2 * sc; miniTf = { sc, ox, oz };
  const path = (from, to) => { x.beginPath(); for (let i = from; i <= to; i += 3) { const j = i % T.N; x.lineTo(T.x[j] * sc + ox, T.z[j] * sc + oz); } x.stroke(); };
  x.lineJoin = x.lineCap = 'round';
  x.strokeStyle = '#fff'; x.lineWidth = 5; path(0, T.N + 3); x.strokeStyle = '#222'; x.lineWidth = 2.5; path(0, T.N + 3);
  x.strokeStyle = '#2bd16a'; x.lineWidth = 2.5;
  for (const z of T.drs) { const f = Math.round(z[0] / T.ds), t = Math.round(z[1] / T.ds); path(f, t > f ? t : t + T.N); }
  x.fillStyle = '#fff'; x.fillRect(T.x[0] * sc + ox - 1.5, T.z[0] * sc + oz - 5, 3, 10);
  miniBase = cv;
}
function drawHud(c, now) {
  const T = race.T, sp = Math.abs(c.v), kmh = sp * 3.6;
  $('speed').textContent = Math.round(kmh);
  $('gear').textContent = c.rev ? 'R' : (sp < 0.3 && !c.thr ? 'N' : c.gear);
  const lf = clamp((c.rpm - 8000) / 4300, 0, 1) * 15;
  leds.forEach((l, i) => l.className = i < lf ? (i < 5 ? 'g' : i < 10 ? 'r' : 'b') : '');
  $('thr').style.height = (c.thr || 0) * 100 + '%'; $('brk').style.height = (c.brk || 0) * 100 + '%';
  if (now - race.hudT < 90) { drawMini(); return; }
  race.hudT = now;
  const mine = c === race.my, pos = race.order.indexOf(c) + 1;
  $('pos').innerHTML = `<b>${pos}</b><span>/${race.order.length}</span>`;
  $('lapn').textContent = c.fin ? 'Finished' : `Lap ${clamp(c.lap, 1, race.laps)} / ${race.laps}`;
  const cur = c.lap >= 1 && !c.fin ? race.time - c.lapStart : 0;
  $('curT').textContent = c.fin ? fmt(c.finTime) : fmt(cur || 0.0001);
  $('lastT').textContent = fmt(c.last); $('bestT').textContent = fmt(c.best);
  $('bestT').className = race.fl === c.id ? 'fl' : '';
  if (mine && race.go && c.lap >= 1 && !c.fin) {
    const k = Math.floor(c.s / 20); race.trace[k] = cur;
    const bt = race.bestTrace && race.bestTrace[k];
    if (bt) { const d = cur - bt; $('delta').textContent = (d >= 0 ? '+' : '') + d.toFixed(2); $('delta').style.color = d <= 0 ? '#2bd16a' : '#ff5c5c'; }
    else { $('delta').textContent = '–'; $('delta').style.color = ''; }
  }
  for (let i = 0; i < 3; i++) {
    const done = i === 0 ? c.mask >= 1 : i === 1 ? c.mask === 3 : false, el = $('s' + (i + 1));
    if (done) { el.textContent = c.sec[i].toFixed(2); el.className = c.sec[i] <= c.bestSec[i] + 1e-6 ? 'g' : 'y'; }
    else if (i === 2 && c.mask === 0 && c.last && c.lap > 1) { el.textContent = c.sec[2].toFixed(2); el.className = c.sec[2] <= c.bestSec[2] + 1e-6 ? 'g' : 'y'; }
    else { el.textContent = 'S' + (i + 1); el.className = ''; }
  }
  $('drs').className = c.drs ? 'open' : c.drsOK ? 'ok' : '';
  $('ersmode').className = c.ersOn ? 'on' : ''; $('ersmode').textContent = c.ersOn ? 'OVERTAKE' : 'ERS';
  const bp = c.bat / c.batMax; $('ersbar').style.width = bp * 100 + '%'; $('erspct').textContent = Math.round(bp * 100) + '%';
  $('gf').textContent = (Math.hypot(c.ax, c.ay) / 9.81).toFixed(1) + ' g';
  $('top').textContent = Math.round(c.topV * 3.6) + ' km/h';
  $('rpm').textContent = Math.round(c.rpm / 50) * 50;
  $('tow').className = c.tow > 0.1 ? 'on' : '';
  for (let i = 0; i < 4; i++) { const w = c.wear[i], el = $('ty' + i); el.textContent = Math.round(100 - w * 100); el.style.background = w < 0.3 ? '#19a34a' : w < 0.6 ? '#c99a0a' : '#c8202b'; }
  if (mine && Math.abs(wrapPi(c.h - T.th[c.idx])) > 2 && c.v > 5 && !c.fin) flash('WRONG WAY', 300, 40);
  if (bannerT && now > bannerT) { $('banner').textContent = ''; bannerT = 0; }
  // standings board
  const lead = race.order[0]; let html = '';
  race.order.forEach((o, i) => {
    let gap;
    if (o.fin) gap = i === 0 || !lead.fin ? fmt(o.finTime) : '+' + (o.finTime - lead.finTime).toFixed(1);
    else if (i === 0) gap = 'Leader';
    else { const d = lead.total - o.total; gap = !lead.fin && d > T.len ? '+' + Math.floor(d / T.len) + ' lap' : '+' + (d / Math.max(o.v, 25)).toFixed(1); }
    html += `<div class="br${o.id === me ? ' me' : ''}"><span>${i + 1}</span><i style="background:${hex(o.tm.col)}"></i><span data-n="${i}"></span><em class="${race.fl === o.id ? 'fl' : ''}">${gap}</em></div>`;
  });
  $('board').innerHTML = html;
  $('board').querySelectorAll('[data-n]').forEach((s, i) => s.textContent = race.order[i].name);
  drawMini();
}
function drawMini() {
  const x = $('mini').getContext('2d'); x.clearRect(0, 0, 170, 170); x.drawImage(miniBase, 0, 0);
  for (const o of race.order) {
    const mine = o.id === me;
    x.beginPath(); x.arc(o.x * miniTf.sc + miniTf.ox, o.z * miniTf.sc + miniTf.oz, mine ? 5 : 3.5, 0, 7);
    x.fillStyle = hex(o.tm.col); x.fill(); x.lineWidth = mine ? 2 : 1; x.strokeStyle = mine ? '#fff' : '#000'; x.stroke();
  }
}

window.__apx = () => race;
requestAnimationFrame(frame);
