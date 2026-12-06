// The best lap on every circuit's leaderboard, read from the live game and kept in tools/circuits/board-best.json for
// practice.mjs (BEAT=1) and pro-check.mjs. Read-only: it asks the public /api/boards and writes one file here.
//   node tools/circuits/board-best.mjs
import fs from 'node:fs';
const BASE = (process.env.BASE || 'https://f1.honkpop.com').replace(/\/$/, ''), boards = (await (await fetch(BASE + '/api/boards')).json()).boards, best = {};
for (const id of Object.keys(boards).sort()) if (boards[id].best > 20) best[id] = boards[id].best;
fs.writeFileSync(new URL('./board-best.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), from: BASE, best }, null, 1));
console.log(Object.keys(best).length + ' boards read from ' + BASE);
