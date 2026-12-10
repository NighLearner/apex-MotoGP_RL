// Friends and invites (server/friends.mjs) on a local copy of the leaderboard server: requests, accepting, online state,
// the room shown only for a public room, invites between friends only, the gap between invites, answering one, unfriending.
// It claims three made-up t_ handles, so it refuses any address but this computer's.
//   node tools/account/friends-check.mjs                     the dev server (localhost:5391/api)
//   BASE=http://localhost:8788/api node tools/account/friends-check.mjs     npx wrangler@4 dev --port 8788
const BASE = (process.env.BASE || 'http://localhost:5391/api').replace(/\/$/, '');
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) { console.log('local servers only: this check claims handles'); process.exit(1); }
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const post = async (path, body) => { const r = await fetch(BASE + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, d: await r.json().catch(() => ({})) }; };
const tag = Math.random().toString(36).slice(2, 7), make = async n => { const r = await post('claim', { handle: `t_${n}${tag}` }); return { handle: r.d.handle, key: r.d.key }; };
const A = await make('a'), B = await make('b'), C = await make('c');
check('three handles claimed', A.key && B.key && C.key, [A, B, C].map(x => x.handle));
const F = (who, more = {}) => post('friends', { handle: who.handle, key: who.key, where: { s: 'menu' }, ...more });
let r = await F(A); check('no friends at first', r.status === 200 && !r.d.friends.length && !r.d.requests.length && r.d.poll > 0, r.d);
r = await F(A, { add: B.handle }); check('A adds B: a sent request', r.d.sent.includes(B.handle) && !r.d.friends.length, r.d);
r = await F(B); check('B sees the request from A', r.d.requests.includes(A.handle), r.d);
r = await F(B, { add: A.handle }); check('B adds A back: friends', r.d.friends.some(f => f.handle === A.handle) && !r.d.requests.length, r.d);
r = await F(A); const fb = r.d.friends.find(f => f.handle === B.handle);
check('A sees B online, on the menus', fb && fb.online && fb.s === 'menu' && fb.room === '', fb);
await post('friends', { handle: B.handle, key: B.key, where: { s: 'room', room: 'QWER', open: false } });
r = await F(A); check('B in a private room: shown in a room, without its code', r.d.friends[0].s === 'room' && r.d.friends[0].room === '', r.d.friends[0]);
await post('friends', { handle: B.handle, key: B.key, where: { s: 'room', room: 'QWER', open: true } });
r = await F(A); check('B in a public room: its code shown', r.d.friends[0].room === 'QWER', r.d.friends[0]);
r = await post('invite', { handle: C.handle, key: C.key, to: A.handle, room: 'ZZZZ' }); check('C (not a friend) cannot invite A', r.status === 403, r);
r = await post('invite', { handle: A.handle, key: A.key, to: B.handle, room: 'WXYZ', circuit: 'monza' }); check('A invites B to room WXYZ', r.status === 200, r);
r = await post('invite', { handle: A.handle, key: A.key, to: B.handle, room: 'WXYZ', circuit: 'monza' }); check('the same invite again at once is refused', r.status === 429, r);
r = await F(B); const inv = r.d.invites[0]; check('B has the invite: from A, room WXYZ, Monza', inv && inv.from === A.handle && inv.room === 'WXYZ' && inv.circuit === 'monza', r.d.invites);
r = await F(B, { drop: A.handle }); check('B answers it: the invite is gone', !r.d.invites.length, r.d.invites);
r = await F(A, { add: A.handle }); check('adding yourself is refused', r.status === 400, r);
r = await F(A, { add: 'nobody_' + tag }); check('adding a handle nobody has is refused', r.status === 404, r);
r = await post('friends', { handle: A.handle, key: 'wrong' }); check('a wrong key is refused', r.status === 403, r);
r = await F(C, { add: A.handle }); r = await F(A); check('C adds A: a request for A', r.d.requests.includes(C.handle), r.d);
r = await F(A, { remove: C.handle }); check('A turns C down: the request is gone', !r.d.requests.includes(C.handle), r.d);
r = await F(A, { remove: B.handle }); check('A unfriends B: gone for A', !r.d.friends.length && !r.d.sent.length, r.d);
r = await F(B); check('and gone for B, with no request left behind', !r.d.friends.length && !r.d.requests.length, r.d);
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
