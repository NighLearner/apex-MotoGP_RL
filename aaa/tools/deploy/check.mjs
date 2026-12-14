// The things players rely on, checked before and after every deploy:
//   node tools/deploy/check.mjs                         a local copy: npx wrangler@4 dev --port 8788 (after npm run build)
//   BASE=https://browsergp.com/ LIVE=1 node ...         the live site, read-only apart from one check-in from a made-up tab
// It fails on: pages or files missing, the version stamp gone, a check-in not counted as "online now", events not saved,
// leaderboards / today's track / rooms list / ticker / players list not answering, a place that does not match the board,
// the admin summary failing or taking over 15 s. Local mode also claims a handle and saves laps; LIVE never writes laps.
// Admin key: ADMIN_KEY in the environment, else .dev.vars (local) or ADMIN_KEY.txt (live). Exit code 1 = do not deploy.
import fs from 'node:fs';
const LIVE = !!process.env.LIVE, BASE = (process.env.BASE || 'http://localhost:8788/').replace(/\/?$/, '/');
const dev = fs.existsSync('.dev.vars') ? (fs.readFileSync('.dev.vars', 'utf8').match(/^ADMIN_KEY=(.*)$/m) || [])[1] : null;
const KEY = process.env.ADMIN_KEY || (LIVE ? (fs.existsSync('ADMIN_KEY.txt') ? fs.readFileSync('ADMIN_KEY.txt', 'utf8').trim() : null) : dev);
if (!LIVE && !/localhost|127\.0\.0\.1/.test(BASE)) { console.log('Not a local address: add LIVE=1 for the read-only live check'); process.exit(1); }
let bad = 0; const check = (name, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  -> ' + JSON.stringify(got).slice(0, 300))); if (!ok) bad++; };
const get = async (p, h = {}) => { const t = Date.now(); try { const r = await fetch(BASE + p, { headers: h }); const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not json */ } return { status: r.status, headers: r.headers, text, json, ms: Date.now() - t }; } catch (e) { return { status: 0, error: e.message, ms: Date.now() - t }; } };
const post = (p, body, h = {}) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, headers: r.headers, json: await r.json().catch(() => null) }), e => ({ status: 0, error: e.message }));
const admin = p => get('admin/api/' + p, { Authorization: 'Bearer ' + KEY });
const rid = () => Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');

// pages and files
const home = await get('');
check('the game page loads', home.status === 200 && /<script/.test(home.text || ''), home.status);
const ver = (await get('api/daily')).headers?.get('x-bgp-v');
check('the server says which version it is', !!ver, ver);
const js = (home.text || '').match(/assets\/main-[^"]+\.js/);
check('the game code is there', js && (await get(js[0])).status === 200, js && js[0]);
for (const f of ['sizes.json', 'leaderboard', 'privacy']) { const r = await get(f); check(`${f} loads`, r.status === 200, r.status); }

// online now: one check-in from a made-up tab must be counted, then it says goodbye
const vid = 'chk' + rid(), sid = 'chk' + rid();
const hb = await post('hb', { vid, sid, screen: 'drive', circuit: 'monza', mode: 'solo', device: 'desktop', ev: LIVE ? [] : [{ type: 'visit', n: 1, ago: 0 }, { type: 'drive', circuit: 'monza', team: 'ferrari', mode: 'solo', ago: 0 }] });
check('a check-in is accepted', hb.status === 204, hb.status);
check('and counted as online now and on track (the menu counter)', +(hb.headers?.get('x-bgp-on') || 0) >= 1 && +(hb.headers?.get('x-bgp-drv') || 0) >= 1, [hb.headers?.get('x-bgp-on'), hb.headers?.get('x-bgp-drv')]);
if (KEY) {
  const live = await admin('live');
  check('the admin Live page counts it', live.status === 200 && live.json && live.json.online >= 1 && live.json.driving >= 1, live.json && { online: live.json.online, driving: live.json.driving });
  if (!LIVE) { const ev = await admin('events?limit=20'); check('its events were saved', ev.status === 200 && ev.json.rows.some(e => e.type === 'drive' && String(e.who) === vid.slice(0, 4)), ev.json?.rows?.slice(0, 3)); }
  const mid = (() => { const n = Date.now(), D = 86400000, I = 19800000; return Math.floor((n + I) / D) * D - I; })();
  const sum = await admin(`summary?since=${mid}&tz=330&top=12`);
  check('the admin summary for Today answers within 15 s', sum.status === 200 && sum.json && typeof sum.json.visitors === 'number' && sum.ms < 15000, { status: sum.status, ms: sum.ms });
  if (LIVE) check('and comes from the running totals', sum.json && sum.json.rolled === true, sum.json && sum.json.rolled);
} else console.log('skip admin checks: no admin key');
await post('hb', { vid, sid, bye: true });

// boards, today's track, rooms, ticker, players
for (const p of ['api/board?circuit=monza', 'api/boards', 'api/daily', 'api/standings', 'api/rooms', 'api/feed', 'api/players']) { const r = await get(p); check(`${p} answers`, r.status === 200 && !!r.json, r.status); }
const board = (await get('api/board?circuit=monza')).json;
if (board && board.laps && board.laps.length) {
  const top = board.laps[0], me = (await get(`api/board?circuit=monza&handle=${encodeURIComponent(top.handle.toLowerCase())}`)).json;
  check('the leader of a board is told place 1 of the board size', me && me.me && me.me.place === 1 && Math.abs(me.of - board.of) <= (LIVE ? 20 : 0), me && { me: me.me, of: me.of, board: board.of }); // live boards grow between the two reads
}
if (!LIVE) { // a new handle saves two laps; places must follow
  const ip = () => ({ 'cf-connecting-ip': '10.9.' + Math.floor(Math.random() * 250) + '.' + Math.floor(Math.random() * 250) });
  const h = 'c' + rid().slice(0, 8), a = await post('api/claim', { handle: h }, ip());
  check('a handle can be claimed', a.status === 200 && a.json?.key, a.status);
  if (a.json?.key) {
    const before = (await get('api/board?circuit=harbor&fresh=1')).json?.of || 0;
    const l1 = await post('api/lap', { handle: h, key: a.json.key, circuit: 'harbor', team: 'ferrari', time: 3599.4 }, ip());
    check('a lap is saved with its place', l1.status === 200 && l1.json.of === before + 1 && l1.json.place >= 1, l1.json);
    const best = (await get('api/board?circuit=harbor&fresh=1')).json?.laps?.[0]?.time ?? 60, quick = Math.max(20.001, Math.round((best - 0.01) * 1000) / 1000); // faster than any lap already there
    const l2 = await post('api/lap', { handle: h, key: a.json.key, circuit: 'harbor', team: 'ferrari', time: quick }, ip());
    check('a faster lap moves to the front', l2.status === 200 && (l2.json.place === 1 || quick === 20.001) && l2.json.of === before + 1, l2.json);
    const rec = await post('api/record', { handle: h, key: a.json.key }, ip());
    check('the record lists the lap with the same place', rec.status === 200 && rec.json.laps.some(l => l.circuit === 'harbor' && l.place === 1), rec.json?.laps);
  }
}
console.log(bad ? `FAILED: ${bad}. Do not deploy.` : `all passed (${LIVE ? 'live' : 'local'}, version ${ver})`); process.exit(bad ? 1 : 0);
