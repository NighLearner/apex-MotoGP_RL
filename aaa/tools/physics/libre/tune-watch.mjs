// Claude's side of the tuning chat (worker/tune.js, src/tune.js). Watches one or more sessions (one per tester) and
// prints one short block per new message from a tester: who, what they wrote, the numbers they changed from stock, and
// a summary of their last 30 s of driving. The full message (every driving sample) is saved beside the state files.
// It also keeps a record of every set of numbers each tester drove with, in STATE/tuning-record.md (that needs no
// message: the panel sends the numbers a moment after a slider stops). Only messages are printed.
//   BASE=https://apex-gp-staging.herculeswarrior-in.workers.dev KEYFILE=<admin key file> STATE=<dir> node tune-watch.mjs CODE[=name] [CODE[=name] …]
// The last message and numbers seen are kept in STATE/<code>.last, so a restart does not repeat old messages.
//   ONCE=1: print what is new and stop.  ALL=1: start from the first message.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2), codes = args.map(a => a.split('=')[0]), named = Object.fromEntries(args.filter(a => a.includes('=')).map(a => a.split('='))), base = (process.env.BASE || 'http://localhost:8791').replace(/\/$/, '');
const key = process.env.KEYFILE ? readFileSync(process.env.KEYFILE, 'utf8').trim() : process.env.KEY || 'local-test-key';
const dir = process.env.STATE || '.'; mkdirSync(dir, { recursive: true });
if (!codes.length || !codes.every(c => /^[a-z0-9]{8}$/.test(c))) { console.error('usage: node tune-watch.mjs CODE[=name] [CODE[=name] …]'); process.exit(2); }
const get = async path => { const r = await fetch(base + '/admin/api/' + path, { headers: { Authorization: 'Bearer ' + key } }); if (!r.ok) throw Object.assign(Error(`${r.status} ${(await r.text()).slice(0, 120)}`), { status: r.status }); return r.json(); };

// stock numbers of the car (src/libreCar.js KNOBS; brake balance, ABS and TC as the car reads them when made)
const STOCK = { grip: 100, power: 100, brakes: 100, bias: 56, abs: 5, tc: 5, keysLow: 100, keysHigh: 100, keysBack: 100, steer: 0, wingF: 0, wingR: 0, barF: 0, barR: 0, diff: 0, engBrake: 0, tow: 100 };
// the game's own car (src/torcsTune.js, from public/torcs/apex-f1.xml); a set of numbers with gripR in it is that car's
const STOCK_LIVE = { grip: 100, gripR: 100, slide: 70, power: 100, brakes: 100, bias: 47, keys: 100, lock: 21, steerSpeed: 360, wingF: 13, wingR: 10, barF: 0, barR: 0, diff: 0.03, mass: 600 };
const stockOf = n => 'gripR' in n ? STOCK_LIVE : STOCK;
const NAMES = { gripR: 'rear grip vs front %', slide: 'grip while sliding %', keys: 'key steering speed %', lock: 'steering lock deg', steerSpeed: 'steering speed limit deg/s', mass: 'weight kg', grip: 'tyre grip %', power: 'engine power %', brakes: 'brake strength %', bias: 'brake balance % front', abs: 'ABS', tc: 'traction control', keysLow: 'key steering slow corners %', keysHigh: 'key steering fast corners %', keysBack: 'key steering straightens %',
  steer: 'steering ratio', wingF: 'front wing clicks', wingR: 'rear wing clicks', barF: 'front bar %', barR: 'rear bar %', diff: 'diff preload Nm', engBrake: 'engine braking %', tow: 'slipstream %' };
const ist = at => new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' });
const vsStock = n => { const st = stockOf(n); return Object.entries(n).filter(([k, v]) => k in st && v !== st[k]).map(([k, v]) => `${NAMES[k] || k} ${v} (stock ${st[k]})`); };

const S = {};
const labels = await get('tune').then(j => Object.fromEntries(j.rows.map(r => [r.code, r.note || r.code]))).catch(() => ({}));
for (const c of codes) {
  const f = join(dir, c + '.last'); let last = { msg: 0, num: 0 };
  if (!process.env.ALL && existsSync(f)) { try { last = { ...last, ...JSON.parse(readFileSync(f, 'utf8')) }; } catch { /* an old plain number */ last.msg = +readFileSync(f, 'utf8') || 0; } }
  S[c] = { label: named[c] || labels[c] || c, last, file: f, nums: [], msgs: [] };
  const hist = join(dir, c + '.history.json'); if (existsSync(hist) && !process.env.ALL) { try { Object.assign(S[c], JSON.parse(readFileSync(hist, 'utf8'))); } catch { /* starts afresh */ } }
}
const keepLast = c => writeFileSync(S[c].file, JSON.stringify(S[c].last));
const keepHist = c => writeFileSync(join(dir, c + '.history.json'), JSON.stringify({ nums: S[c].nums, msgs: S[c].msgs }));

const f1 = v => Math.round(v * 10) / 10;
export function summary(d) {
  const out = [];
  if (d.where) out.push(`where: ${d.where.circuit}, lap ${d.where.lap}, ${Math.round(d.where.s)} m round, ${d.where.room ? 'room race' : d.where.cars ? d.where.cars + ' AI cars' : 'alone'}${d.where.input ? ', on ' + d.where.input : ''}${d.where.phys ? ', ' + d.where.phys + ' physics' : ''}`);
  const changed = d.setup ? Object.entries(d.setup).filter(([, v]) => v && v.v !== v.d).map(([k, v]) => `${NAMES[k] || k} ${v.v} (stock ${v.d})`) : [];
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

// the record: per tester, the numbers now, every change, and what they wrote
function writeRecord() {
  const out = [`# Tuning record (LibreCorsa trial, test copy)\n\nWritten ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' })} IST by tune-watch.mjs. Stock numbers, LibreCorsa car: ${Object.entries(STOCK).map(([k, v]) => `${NAMES[k]} ${v}`).join(', ')}. Game's own car: ${Object.entries(STOCK_LIVE).map(([k, v]) => `${NAMES[k] || k} ${v}`).join(', ')}.\n`];
  for (const c of codes) {
    const T = S[c], now = T.nums.length ? T.nums[T.nums.length - 1].numbers : null;
    out.push(`## ${T.label} (session ${c})\n`);
    out.push(`Numbers now: ${now ? (vsStock(now).join(', ') || 'all stock') : 'none sent yet'}\n`);
    if (T.nums.length) {
      out.push('| time (IST) | changed |\n|---|---|');
      let prev = stockOf(T.nums[0].numbers);
      for (const r of T.nums) { const d = Object.entries(r.numbers).filter(([k, v]) => prev[k] !== v).map(([k, v]) => `${NAMES[k] || k} ${prev[k]} → ${v}`); if (d.length) out.push(`| ${ist(r.at)} | ${d.join(', ')} |`); prev = r.numbers; }
      out.push('');
    }
    if (T.msgs.length) { out.push('What they wrote:\n'); for (const m of T.msgs) out.push(`- ${ist(m.at)} ${m.who === 'friend' ? T.label : 'Claude'}: ${m.text.replace(/\n/g, ' ')}${m.numbers ? ' [numbers sent: ' + JSON.stringify(m.numbers) + ']' : ''}`); out.push(''); }
  }
  writeFileSync(join(dir, 'tuning-record.md'), out.join('\n'));
}

let round = 0;
async function once(c, withNumbers) {
  const T = S[c]; let changed = false;
  const j = await get(`tune?code=${c}&after=${T.last.msg}`);
  for (const m of j.msgs) {
    T.last.msg = m.id; changed = true;
    T.msgs.push({ at: m.at, who: m.who, text: m.text, numbers: m.data && m.data.numbers });
    if (m.who !== 'friend') continue;
    writeFileSync(join(dir, `${c}-${m.id}.json`), JSON.stringify(m));
    console.log(`--- ${T.label} (${c}) message ${m.id} at ${ist(m.at)} IST: ${JSON.stringify(m.text)}\n${summary(m.data || {})}`);
  }
  if (withNumbers) { // the record of numbers is kept quietly: a failure here goes to stderr, never wakes anyone
    try { const n = await get(`tune?code=${c}&numbers=1&after=${T.last.num}`); for (const r of n.rows) { T.last.num = r.id; T.nums.push({ at: r.at, numbers: r.numbers }); changed = true; } }
    catch (e) { console.error(`numbers (${T.label}): ${e.message}`); }
  }
  if (changed) { keepLast(c); keepHist(c); }
  return changed;
}
async function all() {
  const nums = round++ % 5 === 0; let changed = false;
  for (const c of codes) {
    try { if (await once(c, nums)) changed = true; }
    catch (e) { if (!S[c].failing) console.log(`watch error (${S[c].label}): ${e.message}`); S[c].failing = true; if (e.status === 401) process.exit(1); continue; } // said once, not every 3 s
    if (S[c].failing) { S[c].failing = false; console.log(`watch: ${S[c].label} reachable again`); }
  }
  if (changed || round === 1) writeRecord();
}

if (process.env.ONCE) { round = 0; await all(); }
else for (;;) { await all(); await new Promise(res => setTimeout(res, +process.env.EVERY_MS || 3000)); }
