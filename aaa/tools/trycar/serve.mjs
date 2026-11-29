// Try a car file in the game without putting it in the game: a second local address that shows the dev server's game
// with one team's car swapped for the file given. Nothing in the game's folder changes and nothing is built or deployed.
//   node tools/trycar/serve.mjs <car.glb> [team = haas] [port = 5393]        needs the dev server on port 5391
//   then open http://localhost:5393/?notutor&car=<team> and drive: that team's car is the file, every other car is the game's own
// RAW=1 renames the file's materials (a number is added to each name), so the game's paint and tyre finish, which
// goes by material name, leaves them as they were made.
// The file must follow the game cars' layout (src/carview.js): nodes body, wheel_FL, wheel_FR, wheel_RL, wheel_RR,
// +z forward, origin on the ground between the axles.
import http from 'node:http';
import net from 'node:net';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const [file, team = 'haas', portArg = '5393'] = process.argv.slice(2), PORT = +portArg, DEV = 5391;
if (!file) { console.log('usage: node tools/trycar/serve.mjs <car.glb> [team] [port]'); process.exit(2); }
function renamed(buf) { // the .glb's JSON part rewritten with other material names, padded to four bytes as the format asks
  const n = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + n).toString('utf8')), rest = buf.subarray(20 + n);
  (json.materials || []).forEach((m, i) => { m.name = 'tried_' + i; });
  let s = Buffer.from(JSON.stringify(json), 'utf8'); if (s.length % 4) s = Buffer.concat([s, Buffer.alloc(4 - s.length % 4, 0x20)]);
  const head = Buffer.alloc(20); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + s.length + rest.length, 8); head.writeUInt32LE(s.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, s, rest]);
}
const glb = process.env.RAW === '1' ? renamed(readFileSync(file)) : readFileSync(file), packed = gzipSync(glb), swap = new RegExp('^/cars/' + team + '\\.glb(\\.packed)?(\\?|$)');
const server = http.createServer((req, res) => {
  const m = swap.exec(req.url);
  if (m) { const body = m[1] ? packed : glb; res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': body.length, 'cache-control': 'no-store' }); return void res.end(req.method === 'HEAD' ? undefined : body); }
  const up = http.request({ host: '127.0.0.1', port: DEV, path: req.url, method: req.method, headers: { ...req.headers, host: 'localhost:' + DEV } }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { res.writeHead(502); res.end('The dev server on port ' + DEV + ' is not answering.'); }); req.pipe(up);
});
// the game's live sockets (the dev server's own reload socket, and multiplayer rooms) are passed straight through
server.on('upgrade', (req, socket, head) => {
  const up = net.connect(DEV, '127.0.0.1', () => { up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries({ ...req.headers, host: 'localhost:' + DEV }).map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n'); if (head.length) up.write(head); socket.pipe(up); up.pipe(socket); });
  up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy());
});
server.listen(PORT, () => console.log(`Trying ${file} as the ${team} car: open http://localhost:${PORT}/?notutor&car=${team}  (Ctrl-C stops it; the game on port ${DEV} is untouched)`));
