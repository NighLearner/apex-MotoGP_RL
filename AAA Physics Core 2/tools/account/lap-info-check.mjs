// A lap sent with how it was driven (input, driving level, drive, sectors) comes back with those details on the board, and
// anything not understood is left out (server/open.mjs cleanLapInfo). Local servers only: it claims a t_ handle and sends a lap.
// BASE=http://localhost:5391/api (default) or http://localhost:8788/api under `npx wrangler@4 dev --port 8788`.
import { cleanLapInfo } from '../../server/open.mjs';
const BASE = process.env.BASE || 'http://localhost:5391/api';
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.error('local servers only: this check claims a handle and puts a lap on the board'); process.exit(1); }
let bad = 0; const check = (what, ok, got) => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok ? '' : '  -> ' + JSON.stringify(got))); if (!ok) bad++; };
const call = async (path, body) => { const r = await fetch(BASE + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); return r.json(); };
check('clean: keeps input, level, drive and sectors that add up to the lap', JSON.stringify(cleanLapInfo({ ctl: 'pad', lvl: 'pro', drv: 'awd', s: [26.1, 28.2, 27.4] }, 81.7)) === '{"ctl":"pad","lvl":"pro","drv":"awd","s":[26.1,28.2,27.4]}');
check('clean: sectors that do not add up to the lap are left out', !('s' in (cleanLapInfo({ ctl: 'keys', s: [20, 20, 20] }, 81.7) || {})));
check('clean: unknown values are left out, nothing left = null', cleanLapInfo({ ctl: 'wheel<script>', lvl: 'god', drv: 'fwd', s: 'x' }, 81.7) === null && cleanLapInfo('x', 81.7) === null);
const handle = 't_' + Math.random().toString(36).slice(2, 8), me = await call('/claim', { handle });
check('a handle is claimed', !!me.key, me);
const info = { ctl: 'touch', lvl: 'standard', drv: 'rwd', s: [30.001, 31.002, 32.003] }, time = 93.006;
const sent = await call('/lap', { handle, key: me.key, circuit: 'monaco', team: 'ferrari', time, info: { ...info, extra: 'dropped' } });
check('the lap is taken', sent.place >= 1, sent);
const board = await call(`/board?circuit=monaco&handle=${handle}&fresh=1`), mine = board.laps.find(l => l.handle === handle) || board.me;
check('the board gives the lap back with exactly the details sent, the unknown one left out', !!mine && JSON.stringify(mine.info) === JSON.stringify(info), mine);
const old = await call('/lap', { handle, key: me.key, circuit: 'monaco', team: 'ferrari', time: time + 1, info: { ctl: 'pad' } }), again = (await call(`/board?circuit=monaco&handle=${handle}&fresh=1`)).me;
check('a slower lap later changes nothing (time or details)', old.best === time && again && again.time === time && again.info && again.info.ctl === 'touch', again);
console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
