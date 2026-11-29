// A read-only look at the boards after the made-up drivers went on (tools/board/seed.mjs): every circuit's size, who
// leads it, and whether that leader is the real player who led before. Needs the admin key only for the two counts.
//   node tools/board/seed-look.mjs                 the live site
//   BASE=http://localhost:8788 node ...            the Cloudflare version run locally
import fs from 'node:fs';
const BASE = (process.env.BASE || 'https://f1.honkpop.com').replace(/\/$/, ''), local = /^http:\/\/(localhost|127\.0\.0\.1):/.test(BASE);
const key = process.env.KEY || (local ? 'local-test-key' : fs.readFileSync(new URL('../../ADMIN_KEY.txt', import.meta.url), 'utf8').trim());
const get = async (path, auth) => (await fetch(BASE + path, auth ? { headers: { Authorization: 'Bearer ' + key } } : undefined)).json();
// the real leaders as they stood on 29 Nov 2026, before any made-up driver was added
const WAS = { eight: 29.394, harbor: 47.284, monaco: 84.348, monza: 86.974, oval: 34.25, paperclip: 45.16, silverstone: 105.868, spa: 116.624, suzuka: 111.054, trioval: 32.38 };
const boards = (await get('/api/boards')).boards, list = Object.keys(boards).sort();
let bad = 0;
for (const c of list) {
  const b = await get('/api/board?circuit=' + c), top = b.laps[0], kept = !(c in WAS) || top.time <= WAS[c];
  if (!kept) bad++;
  console.log(c.padEnd(13), String(b.of).padStart(4), 'drivers | first:', top.handle.padEnd(16), top.time.toFixed(3).padStart(8), c in WAS ? (kept ? '(the real leader, as before)' : '(NOT the real leader: ' + WAS[c] + ')') : '(no real lap here yet)');
}
const sum = (await get('/admin/api/summary?since=all', true)).board, day = await get('/api/daily');
console.log(`${list.length} boards. The admin page counts ${sum.laps} real laps and ${sum.made_up} made-up ones. Today's track has ${day.of} laps.`);
console.log(bad ? bad + ' boards lost their real leader' : 'every real leader is still first');
process.exit(bad ? 1 : 0);
