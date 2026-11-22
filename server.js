// Apex GP – room server. Serves the game and relays multiplayer state.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 5390;
const PUB = path.join(__dirname, 'public');
const THREE_DIR = path.join(__dirname, 'node_modules', 'three', 'build');
const JSM_DIR = path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm');
const REC_FILE = path.join(__dirname, 'records.json');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

let records = {};
try { records = JSON.parse(fs.readFileSync(REC_FILE, 'utf8')); } catch { records = {}; }

const server = http.createServer((req, res) => {
  let u;
  try { u = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (u === '/') u = '/index.html';
  let file;
  if (u.startsWith('/vendor/three/')) file = path.join(THREE_DIR, path.basename(u));
  else if (u.startsWith('/vendor/jsm/')) file = path.join(JSM_DIR, path.normalize(u.slice(12)));
  else file = path.join(PUB, path.normalize(u));
  if (!file.startsWith(PUB) && !file.startsWith(THREE_DIR) && !file.startsWith(JSM_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();
const BOT_NAMES = ['Nova', 'Blitz', 'Echo', 'Rook', 'Vega', 'Dash', 'Onyx'];
const BOT_NUMS = [7, 12, 21, 33, 46, 58, 88];
const cleanTeam = t => Math.max(0, Math.min(7, t | 0));
const cleanNum = n => Math.max(1, Math.min(99, (n | 0) || 1));
const POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
const TRACKS = ['harbor', 'bowl'];
let nextId = 1;

const cleanName = n => String(n || 'Driver').replace(/[<>&"']/g, '').trim().slice(0, 14) || 'Driver';
function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
function cast(room, m, except) {
  const s = JSON.stringify(m);
  for (const p of room.players.values()) if (p.ws !== except && p.ws.readyState === 1) p.ws.send(s);
}
function roomState(room) {
  return {
    t: 'room', code: room.code, hostId: room.hostId, phase: room.phase, cfg: room.cfg,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, ci: p.ci, num: p.num })),
    points: room.points, names: room.names, records
  };
}
function pushRoom(room) { for (const p of room.players.values()) send(p.ws, { ...roomState(room), you: p.id }); }

function startRace(room) {
  const humans = [...room.players.values()];
  // reverse championship order on the grid so the leader starts at the back
  humans.sort((a, b) => (room.points[a.id] || 0) - (room.points[b.id] || 0) || Math.random() - 0.5);
  const grid = humans.map(p => ({ id: p.id, name: p.name, ci: p.ci, num: p.num, bot: false }));
  const used = new Set(grid.map(g => g.ci)), usedNum = new Set(grid.map(g => g.num));
  const nb = Math.max(0, Math.min(8 - grid.length, room.cfg.bots | 0));
  for (let i = 0; i < nb; i++) {
    let ci = 0; while (used.has(ci) && ci < 7) ci++; used.add(ci);
    let num = BOT_NUMS[i]; while (usedNum.has(num)) num++; usedNum.add(num);
    grid.push({ id: 'b' + (i + 1), name: BOT_NAMES[i], ci, num, bot: true, skill: 0.9 + 0.012 * ((i * 5) % 7) });
  }
  // mix bots and humans a little
  for (let i = grid.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [grid[i], grid[j]] = [grid[j], grid[i]]; }
  for (const g of grid) room.names[g.id] = g.name;
  room.phase = 'race';
  room.race = { grid, finished: [], best: null, bestLaps: {}, timer: null };
  cast(room, { t: 'start', grid, cfg: room.cfg, hold: 400 + Math.floor(Math.random() * 1500), hostId: room.hostId });
}

function checkEnd(room, force) {
  const r = room.race; if (!r || room.phase !== 'race') return;
  const need = r.grid.filter(g => g.bot || room.players.has(g.id));
  const done = need.every(g => r.finished.some(f => f.id === g.id));
  if (!done && !force) return;
  clearTimeout(r.timer);
  const order = [];
  r.finished.forEach((f, i) => {
    let pts = POINTS[i] || 0;
    const fl = r.best && r.best.id === f.id;
    if (fl) pts += 1;
    room.points[f.id] = (room.points[f.id] || 0) + pts;
    order.push({ id: f.id, name: room.names[f.id], time: f.time, best: r.bestLaps[f.id] || null, pts, fl, total: room.points[f.id] });
  });
  for (const g of need) if (!r.finished.some(f => f.id === g.id))
    order.push({ id: g.id, name: g.name, time: null, best: r.bestLaps[g.id] || null, pts: 0, fl: false, total: room.points[g.id] || 0 });
  room.phase = 'results';
  cast(room, { t: 'results', order, track: room.cfg.track });
  pushRoom(room);
}

function leave(ws) {
  const room = ws.room; if (!room) return;
  room.players.delete(ws.pid);
  ws.room = null;
  if (!room.players.size) { if (room.race) clearTimeout(room.race.timer); rooms.delete(room.code); return; }
  if (room.hostId === ws.pid) room.hostId = room.players.keys().next().value;
  cast(room, { t: 'gone', id: ws.pid });
  pushRoom(room);
  checkEnd(room);
}

wss.on('connection', ws => {
  ws.pid = 'p' + (nextId++);
  ws.on('close', () => leave(ws));
  ws.on('error', () => {});
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const room = ws.room;
    switch (m.t) {
      case 'create': {
        if (room) leave(ws);
        const code = newCode();
        const r = { code, players: new Map(), hostId: ws.pid, phase: 'lobby', cfg: { track: 'harbor', laps: 3, bots: m.solo ? 7 : 3 }, points: {}, names: {}, race: null };
        const name = cleanName(m.name);
        r.players.set(ws.pid, { id: ws.pid, name, ci: cleanTeam(m.team), num: cleanNum(m.num), ws });
        r.names[ws.pid] = name;
        rooms.set(code, r); ws.room = r;
        pushRoom(r);
        if (m.solo) startRace(r);
        break;
      }
      case 'join': {
        const r = rooms.get(String(m.code || '').toUpperCase());
        if (!r) return send(ws, { t: 'err', msg: 'No room with that code.' });
        if (r.players.size >= 8) return send(ws, { t: 'err', msg: 'That room is full (8 players).' });
        if (room) leave(ws);
        const name = cleanName(m.name);
        r.players.set(ws.pid, { id: ws.pid, name, ci: cleanTeam(m.team), num: cleanNum(m.num), ws });
        r.names[ws.pid] = name;
        ws.room = r;
        pushRoom(r);
        break;
      }
      case 'cfg': {
        if (!room || room.hostId !== ws.pid || room.phase === 'race') return;
        const c = m.cfg || {};
        if (TRACKS.includes(c.track)) room.cfg.track = c.track;
        if (c.laps >= 1 && c.laps <= 20) room.cfg.laps = c.laps | 0;
        if (c.bots >= 0 && c.bots <= 7) room.cfg.bots = c.bots | 0;
        pushRoom(room);
        break;
      }
      case 'me': {
        if (!room || room.phase === 'race') return;
        const p = room.players.get(ws.pid); if (!p) return;
        p.ci = cleanTeam(m.team); p.num = cleanNum(m.num);
        pushRoom(room);
        break;
      }
      case 'start': if (room && room.hostId === ws.pid && room.phase !== 'race') startRace(room); break;
      case 'lobby': if (room && room.hostId === ws.pid && room.phase === 'results') { room.phase = 'lobby'; pushRoom(room); } break;
      case 'end': if (room && room.hostId === ws.pid) checkEnd(room, true); break;
      case 's': if (room && room.phase === 'race') cast(room, m, ws); break;
      case 'lap': {
        if (!room || !room.race || !(m.time > 5)) return;
        const r = room.race, tr = room.cfg.track;
        if (!r.bestLaps[m.id] || m.time < r.bestLaps[m.id]) r.bestLaps[m.id] = m.time;
        if (!r.best || m.time < r.best.time) r.best = { id: m.id, time: m.time };
        const list = records[tr] || (records[tr] = []);
        list.push({ name: room.names[m.id] || '?', time: m.time });
        list.sort((a, b) => a.time - b.time); list.length = Math.min(list.length, 3);
        fs.writeFile(REC_FILE, JSON.stringify(records), () => {});
        cast(room, { t: 'lap', id: m.id, lap: m.lap, time: m.time, fl: r.best.id === m.id && r.best.time === m.time, records: records[tr] });
        break;
      }
      case 'fin': {
        if (!room || !room.race || room.phase !== 'race') return;
        const r = room.race;
        if (r.finished.some(f => f.id === m.id)) return;
        r.finished.push({ id: m.id, time: m.time });
        cast(room, { t: 'fin', id: m.id, time: m.time, pos: r.finished.length });
        if (!r.timer) r.timer = setTimeout(() => checkEnd(room, true), 60000);
        checkEnd(room);
        break;
      }
      case 'leave': leave(ws); break;
    }
  });
});

server.listen(PORT, () => {
  console.log('\n  APEX GP is running.\n');
  console.log('  On this computer:   http://localhost:' + PORT);
  for (const list of Object.values(os.networkInterfaces()))
    for (const n of list) if (n.family === 'IPv4' && !n.internal) console.log('  Friends on your Wi-Fi: http://' + n.address + ':' + PORT);
  console.log('\n  Keep this window open while you play. Close it to stop the game.\n');
});
