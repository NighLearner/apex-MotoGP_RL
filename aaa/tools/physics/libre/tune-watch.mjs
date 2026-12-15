// Claude's side of the tuning chat (worker/tune.js, src/tune.js). Watches one session and prints one short block per
// new message from the tester: what they wrote, the numbers they changed from stock, and a summary of their last
// 30 s of driving. The full message (with every driving sample) is saved beside the state file.
//   BASE=https://apex-gp-staging.herculeswarrior-in.workers.dev KEYFILE=<admin key file> STATE=<dir> node tune-watch.mjs CODE
// Runs until stopped; the last message seen is kept in STATE/<code>.last, so a restart does not repeat old messages.
//   ONCE=1: print what is new and stop.  ALL=1: start from the first message.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const code = process.argv[2], base = (process.env.BASE || 'http://localhost:8791').replace(/\/$/, '');
const key = process.env.KEYFILE ? readFileSync(process.env.KEYFILE, 'utf8').trim() : process.env.KEY || 'local-test-key';
const dir = process.env.STATE || '.'; mkdirSync(dir, { recursive: true });
if (!/^[a-z0-9]{8}$/.test(code || '')) { console.error('usage: node tune-watch.mjs CODE'); process.exit(2); }
const lastFile = join(dir, code + '.last');
let last = !process.env.ALL && existsSync(lastFile) ? +readFileSync(lastFile, 'utf8') || 0 : 0;

const f1 = v => Math.round(v * 10) / 10;
export function summary(d) {
  const out = [];
  if (d.where) out.push(`where: ${d.where.circuit}, lap ${d.where.lap}, ${Math.round(d.where.s)} m round, ${d.where.room ? 'room race' : d.where.cars ? d.where.cars + ' AI cars' : 'alone'}`);
  const changed = d.setup ? Object.entries(d.setup).filter(([, v]) => v && v.v !== v.d).map(([k, v]) => `${k} ${v.v} (stock ${v.d})`) : [];
  out.push('numbers: ' + (changed.length ? changed.join(', ') : 'all stock'));
  const D = d.drive; if (!D || !D.rows || !D.rows.length) { out.push('driving: none sent'); return out.join('\n'); }
  const c = Object.fromEntries(D.cols.map((n, i) => [n, i])), R = D.rows, col = n => R.map(r => r[c[n]]);
  const kmh = col('kmh'), slipF = col('slipF'), slipR = col('slipR'), brk = col('brk'), thr = col('thr'), yaw = col('yaw'), off = col('off'), hit = col('hit'), s = col('s');
  const at = i => `${Math.round(s[i])} m`;
  const imax = a => a.reduce((b, v, i) => v > a[b] ? i : b, 0);
  out.push(`driving: ${f1(R.length / D.hz)} s, ${Math.round(Math.min(...kmh))}-${Math.round(Math.max(...kmh))} km/h, off road ${f1(off.filter(Boolean).length / D.hz)} s, wall hits ${hit.filter((v, i) => v && !hit[i - 1]).length}`);
  const iF = imax(slipF), iR = imax(slipR);
  out.push(`peak slide: front ${f1(slipF[iF])} at ${at(iF)} (${Math.round(kmh[iF])} km/h, brake ${f1(brk[iF])}), rear ${f1(slipR[iR])} at ${at(iR)} (${Math.round(kmh[iR])} km/h, throttle ${f1(thr[iR])})`);
  const spins = []; for (let i = 0; i < R.length; i++) if (Math.abs(yaw[i]) > 60 && kmh[i] > 15 && !(spins.length && i - spins[spins.length - 1] < D.hz * 2)) spins.push(i);
  if (spins.length) out.push('spun / turned past 60 deg: ' + spins.map(i => `${at(i)} at ${Math.round(kmh[i])} km/h (brake ${f1(brk[i])}, throttle ${f1(thr[i])})`).join('; '));
  const locks = []; for (let i = 0; i < R.length; i++) if (brk[i] > 0.4 && slipF[i] > 1.5 && !(locks.length && i - locks[locks.length - 1] < D.hz)) locks.push(i);
  if (locks.length) out.push('front sliding under braking: ' + locks.map(i => `${at(i)} ${Math.round(kmh[i])} km/h`).join(', '));
  return out.join('\n');
}

async function once() {
  const r = await fetch(`${base}/admin/api/tune?code=${code}&after=${last}`, { headers: { Authorization: 'Bearer ' + key } });
  if (!r.ok) { console.log(`watch error: ${r.status} ${(await r.text()).slice(0, 120)}`); return r.status === 404 ? 'gone' : 'err'; }
  for (const m of (await r.json()).msgs) {
    last = m.id; writeFileSync(lastFile, String(last));
    if (m.who !== 'friend') continue;
    writeFileSync(join(dir, `${code}-${m.id}.json`), JSON.stringify(m));
    console.log(`--- tester message ${m.id} (${new Date(m.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' })} IST): ${JSON.stringify(m.text)}\n${summary(m.data || {})}`);
  }
}

if (process.env.ONCE) await once();
else {
  let errs = 0;
  for (;;) {
    const r = await once().catch(e => { console.log('watch error: ' + e.message); return 'err'; });
    if (r === 'gone') process.exit(1);
    errs = r === 'err' ? errs + 1 : 0; if (errs === 20) { console.log('watch error: 20 failures in a row, stopping'); process.exit(1); }
    await new Promise(res => setTimeout(res, 3000));
  }
}
