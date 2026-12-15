import fs from 'node:fs';
import zlib from 'node:zlib';
import { defineConfig } from 'vite';
import { makeBoard } from './server/board.mjs';
import { makeGoogleCheck } from './server/google.mjs';
import { makeRooms } from './server/rooms.mjs';
import { makeReplays } from './server/replays-local.mjs';
import { outline } from './src/boardview.js';

// The game reports its frame times here every few seconds, from whichever machine is playing, and they are appended to
// tools/perf/perf.log (one line of JSON each). This works on `vite` and `vite preview`; on a plain web host the address
// does not exist and the game stops reporting after the first try.
const perfLog = () => ({
  name: 'apex-perf-log',
  configureServer(server) { server.middlewares.use('/__perf', log); server.middlewares.use('/__rec', recLog); },
  configurePreviewServer(server) { server.middlewares.use('/__perf', log); server.middlewares.use('/__rec', recLog); }
});
const log = (req, res) => {
  let body = '';
  req.on('data', c => { if (body.length < 4000) body += c; });
  req.on('end', () => {
    try { fs.mkdirSync('tools/perf', { recursive: true }); fs.appendFileSync('tools/perf/perf.log', JSON.stringify({ at: new Date().toISOString(), from: req.socket.remoteAddress, ...JSON.parse(body) }) + '\n'); } catch { /* a bad report is dropped */ }
    res.statusCode = 204; res.end();
  });
};

// A race driven on this computer's own copy of the game is recorded (src/rec.js): its rows arrive here a couple of
// seconds at a time and are appended to tools/perf/races/<id>.ndjson.
const recLog = (req, res) => {
  const id = (new URL(req.url, 'http://x').searchParams.get('id') || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 60), parts = []; let size = 0;
  req.on('data', c => { size += c.length; if (size < 400000) parts.push(c); });
  req.on('end', () => {
    try { if (id) { fs.mkdirSync('tools/perf/races', { recursive: true }); fs.appendFileSync('tools/perf/races/' + id + '.ndjson', Buffer.concat(parts)); } } catch { /* a bad recording is dropped */ }
    res.statusCode = 204; res.end();
  });
};

// The size of every file the game downloads at its start, written to public/sizes.json whenever the server or a build
// starts. The loading screen uses it to show how much has arrived out of how much there is.
const sizes = () => ({
  name: 'apex-sizes',
  config() {
    const isDir = p => fs.statSync(p).isDirectory(); // follows links: a worktree may link public/assets/sky and tex to the main copy
    const out = {}, walk = dir => { for (const f of fs.readdirSync('public/' + dir, { withFileTypes: true })) { const p = dir + '/' + f.name; if (isDir('public/' + p)) walk(p); else out['/' + p] = fs.statSync('public/' + p).size; } };
    // The sky and the cars also go out gzipped (a third smaller); the loading screen takes that copy where the browser
    // can unpack it. Made here, so that a copy can never be older than its file.
    const pack = dir => { for (const f of fs.readdirSync('public/' + dir, { withFileTypes: true })) { const p = 'public/' + dir + '/' + f.name; if (isDir(p)) pack(dir + '/' + f.name); else if (/\.(hdr|glb)$/.test(f.name) && !(fs.existsSync(p + '.packed') && fs.statSync(p + '.packed').mtimeMs >= fs.statSync(p).mtimeMs)) fs.writeFileSync(p + '.packed', zlib.gzipSync(fs.readFileSync(p), { level: 9 })); } };
    for (const d of ['assets', 'cars']) if (fs.existsSync('public/' + d)) { pack(d); walk(d); }
    if (fs.existsSync('public/driver')) { pack('driver'); walk('driver'); } // the standing driver (Team Select, podium) is needed before the title too
    if (fs.existsSync('public/menu')) walk('menu'); // the menu's garage picture comes with the game too
    fs.writeFileSync('public/sizes.json', JSON.stringify(out));
  }
});

// Every circuit's small outline (the leaderboard's circuit list draws them), in one file written whenever the server or
// a build starts: one download with the game in place of one circuit file per row when the leaderboard opens.
// The rows draw them 46 by 30 px, so at most about 60 points of each circuit are used.
const outlines = () => ({
  name: 'apex-outlines',
  config() {
    const out = {};
    for (const f of fs.readdirSync('public/circuits')) if (f.endsWith('.json') && f !== 'index.json' && f !== 'outlines.json') {
      try { const d = JSON.parse(fs.readFileSync('public/circuits/' + f, 'utf8')); if (d.pts && d.pts.length > 2) { const k = Math.ceil(d.pts.length / 60); out[f.slice(0, -5)] = outline(d.pts.filter((_, i) => i % k === 0), 46, 30, 3); } } catch { /* not a circuit file */ }
    }
    fs.writeFileSync('public/circuits/outlines.json', JSON.stringify(out));
  }
});

// Handles and the shared leaderboard (server/board.mjs), kept in tools/server-data/board.json on this machine.
// Sign in with Google is on when a client ID is given: GOOGLE_CLIENT_ID in the environment, or { "googleClientId": "..." }
// in tools/server-data/config.json. The ID is public; there is no secret to keep.
const googleId = () => { if (process.env.GOOGLE_CLIENT_ID) return process.env.GOOGLE_CLIENT_ID; try { return JSON.parse(fs.readFileSync('tools/server-data/config.json', 'utf8')).googleClientId || ''; } catch { return ''; } };
const board = () => { const id = googleId(), api = makeBoard('tools/server-data/board.json', id ? { clientId: id, check: makeGoogleCheck(id) } : null); return { name: 'apex-board', configureServer(s) { s.middlewares.use('/api', api); }, configurePreviewServer(s) { s.middlewares.use('/api', api); } }; };

// Shared race replays (server/replays.mjs), kept in tools/server-data/replays/ on this machine. REPLAY_DAY_CAP and
// REPLAY_SENDER_CAP in the environment lower the day's limits for tests.
const replays = () => { const api = makeReplays('tools/server-data/replays', { day: process.env.REPLAY_DAY_CAP, sender: process.env.REPLAY_SENDER_CAP });
  return { name: 'apex-replays', configureServer(s) { s.middlewares.use('/api/replay', api); }, configurePreviewServer(s) { s.middlewares.use('/api/replay', api); } }; };

// Multiplayer rooms (server/rooms.mjs), on the same server at /mp.
const rooms = () => { const attach = makeRooms(), list = (req, res) => { res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify({ rooms: attach.list(), quick: attach.quick() })); };
  return { name: 'apex-rooms', configureServer(s) { attach(s.httpServer); s.middlewares.use('/api/rooms', list); }, configurePreviewServer(s) { attach(s.httpServer); s.middlewares.use('/api/rooms', list); } }; };

// The version of the game's files: the moment of the build. The page knows its own (__BUILD__) and the server stamps
// its answers with the one it went out with (worker/build.js, written here), so a page that is older than the server
// can ask its player to reload (src/busy.js).
const BUILD = new Date().toISOString().slice(0, 19) + 'Z', building = process.argv.includes('build');
const stamp = () => ({ name: 'apex-build', apply: 'build', buildStart() { fs.writeFileSync('worker/build.js', `// written by every build (vite.config.js): the version of the game's files this server goes out with\nexport const BUILD = '${BUILD}';\n`); } });

// Let the inline startup panel paint before the bundled game CSS arrives.
// Keep the stylesheets parser-blocking for the rest of the game, including its first layout.
const startupPaint = () => ({
  name: 'startup-paint', apply: 'build',
  transformIndexHtml: { order: 'post', handler(html) {
    if (!html.includes('id="startup"')) return html;
    const sheets = [];
    const page = html.replace(/<link rel="stylesheet"[^>]*href="\/assets\/[^"]+\.css"[^>]*>/g, tag => { sheets.push(tag); return ''; });
    return page.replace('<canvas id="gl"', sheets.join('\n') + '\n<canvas id="gl"');
  } }
});

export default defineConfig({ define: { __BUILD__: JSON.stringify(building ? BUILD : 'dev') }, server: { host: true, port: 5391, strictPort: true, allowedHosts: true }, preview: { host: true, port: 5392, strictPort: true, allowedHosts: true }, build: { target: 'es2022', rollupOptions: { input: { main: new URL('./index.html', import.meta.url).pathname, leaderboard: new URL('./leaderboard.html', import.meta.url).pathname } } }, plugins: [startupPaint(), perfLog(), outlines(), sizes(), stamp(), rooms(), replays(), board()] });
