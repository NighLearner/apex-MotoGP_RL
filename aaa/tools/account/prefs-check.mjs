// Are a player's settings kept with the handle, and only for its owner?
//   node tools/account/prefs-check.mjs            against the dev server (http://localhost:5391/api)
//   BASE=http://localhost:8788/api node ...       against the Cloudflare version run locally (npx wrangler@4 dev --port 8788)
const BASE = process.env.BASE || 'http://localhost:5391/api';
const post = async (path, data) => { const r = await fetch(BASE + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const handle = 'p' + Math.random().toString(36).slice(2, 10), a = await post('claim', { handle });
check('a new handle can be claimed', a.status === 200 && !!a.key, a);
let r = await post('prefs', { handle, key: a.key });
check('nothing is saved at first', r.status === 200 && r.prefs === null, r);
r = await post('prefs', { handle, key: a.key, prefs: { keySens: 4, stickSens: 1, at: 1234 } });
check('settings can be saved', r.status === 200 && r.prefs.keySens === 4, r);
r = await post('prefs', { handle, key: a.key });
check('and read back as they were', r.status === 200 && r.prefs && r.prefs.keySens === 4 && r.prefs.stickSens === 1 && r.prefs.at === 1234, r);
r = await post('login', { handle, code: a.code });
check('a second device signs in with the code', r.status === 200 && !!r.key && r.key !== a.key, r);
const r2 = await post('prefs', { handle, key: r.key });
check('the second device gets the same settings', r2.status === 200 && r2.prefs && r2.prefs.keySens === 4, r2);
r = await post('prefs', { handle, key: 'not-the-key', prefs: { keySens: 0 } });
check('someone without the key cannot change them', r.status === 403, r);
r = await post('prefs', { handle, key: 'not-the-key' });
check('or read them', r.status === 403, r);
r = await post('prefs', { handle, key: a.key, prefs: { keySens: { nested: 1 } } });
check('a setting that is not a number, yes/no or short word is refused', r.status === 400, r);
r = await post('prefs', { handle, key: a.key, prefs: Object.fromEntries(Array.from({ length: 17 }, (_, i) => ['k' + 'abcdefghijklmnopq'[i], i])) });
check('more than 16 settings are refused', r.status === 400, r);
r = await post('prefs', { handle, key: a.key, prefs: { 'bad name!': 1 } });
check('an odd setting name is refused', r.status === 400, r);
r = await post('prefs', { handle, key: a.key });
check('the refused tries changed nothing', r.status === 200 && r.prefs && r.prefs.keySens === 4 && Object.keys(r.prefs).length === 3, r);
// a player's own car paints travel with the same settings (one string, checked by the server; see server/open.mjs)
const PAINTS = 'mclaren=00a19b.101010.ff2d8d.0;ferrari=1b4fd8.f5c400..1';
r = await post('prefs', { handle, key: a.key, prefs: { keySens: 4, stickSens: 1, paint: PAINTS, at: 2000 } });
check('paints can be saved with the settings', r.status === 200 && r.prefs.paint === PAINTS, r);
r = await post('prefs', { handle, key: a.key });
check('and read back as they were', r.status === 200 && r.prefs && r.prefs.paint === PAINTS && r.prefs.keySens === 4, r);
for (const [what, bad_] of [['a paint for a team that does not exist', 'nope=00a19b...1'], ['a colour that is not six hex digits', 'mclaren=00a19b.red..1'], ['markup in place of a paint', 'mclaren=<img src=x>'], ['the same team twice', 'mclaren=00a19b...1;mclaren=101010...1'], ['a paint string of 500 letters', 'mclaren=00a19b...1;' + 'x'.repeat(500)]]) {
  r = await post('prefs', { handle, key: a.key, prefs: { keySens: 4, stickSens: 1, paint: bad_, at: 3000 } });
  check(what + ' is refused', r.status === 400, r);
}
r = await post('prefs', { handle, key: a.key, prefs: { keySens: 4, stickSens: 1, paint: '', at: 4000 } });
check('no paints at all is fine', r.status === 200 && r.prefs.paint === '', r);
console.log(bad ? `FAILED: ${bad}` : 'all 12 passed'); process.exit(bad ? 1 : 0);
