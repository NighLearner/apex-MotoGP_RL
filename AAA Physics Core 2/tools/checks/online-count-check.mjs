// The menu's "Online now" count and the admin's Live page count the same thing (open game tabs), and the menu sees a
// change within one rooms-list poll. Run against `npx wrangler@4 dev --port 8790` (with .dev.vars ADMIN_KEY=local-test-key):
//   BASE=http://localhost:8790 node tools/checks/online-count-check.mjs
const BASE = process.env.BASE || 'http://localhost:8790', KEY = process.env.KEY || 'local-test-key';
if (!/^http:\/\/(localhost|127\.0\.0\.1):/.test(BASE)) throw new Error('Local servers only: this sends made-up check-ins');
let bad = 0; const say = (w, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + w); if (!ok) bad++; };
const id = n => ('t' + n + 'x'.repeat(20)).slice(0, 20);
const hb = (vid, sid, screen, bye) => fetch(BASE + '/hb', { method: 'POST', body: JSON.stringify({ vid, sid, device: 'desktop', screen, ...(bye ? { bye: true } : {}) }) });
const live = async () => (await (await fetch(BASE + '/admin/api/live', { headers: { authorization: 'Bearer ' + KEY } })).json());
const rooms = async () => (await (await fetch(BASE + '/api/rooms?fresh=1')).json());
const wait = ms => new Promise(r => setTimeout(r, ms));
const before = await live();
// two visitors, three tabs: visitor 1 has a tab on the menu and one racing; visitor 2 is racing
await hb(id(1), id(11), 'menu'); await hb(id(1), id(12), 'drive'); await hb(id(2), id(21), 'grid');
let a = await live();
say('admin counts tabs (3 more online)', a.online - before.online === 3);
say('admin counts 2 more on track', a.driving - before.driving === 2);
say('two more visitors on the admin', a.visitors - before.visitors === 2);
let h = await hb(id(3), id(31), 'menu');
say('check-in answer says the same online count as admin', +h.headers.get('x-bgp-on') === a.online + 1 && +h.headers.get('x-bgp-drv') === a.driving);
await wait(16000); // the copy kept for the rooms list lasts 15 s
let r = await rooms(); a = await live();
say('rooms list carries the same counts as admin', r.online && r.online.on === a.online && r.online.drv === a.driving);
await hb(id(1), id(12), 'menu'); await hb(id(2), id(21), 'grid', true); // one tab leaves the track, the other closes
await wait(16000);
r = await rooms(); a = await live();
say('after leaving the track and closing a tab: rooms list matches admin', r.online.on === a.online && r.online.drv === a.driving && a.driving - before.driving === 0);
for (const [v, s] of [[1, 11], [1, 12], [3, 31]]) await hb(id(v), id(s), 'menu', true);
console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
