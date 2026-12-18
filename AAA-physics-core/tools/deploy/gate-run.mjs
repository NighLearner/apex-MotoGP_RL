// Runs the gate's checks side by side (tools/deploy/gate.sh calls this once the build is served).
//   node tools/deploy/gate-run.mjs <log folder>      BASE = the served build; GATE_JOBS = how many at once (default 3)
// Each check gets its own hidden Chrome (own port and profile), its own log and a 15-minute limit. The slowest checks
// start first, using the times the last run took (durations.json in the log folder's parent). A new check waits while
// less than 25% of memory is free. Every check runs to the end, so one run lists every failure.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { dirname, join } from 'node:path';

const LOG = process.argv[2], BASE = process.env.BASE;
if (!LOG || !BASE) { console.log('usage: BASE=<served build> node tools/deploy/gate-run.mjs <log folder>'); process.exit(2); }
const JOBS = Math.max(1, +(process.env.GATE_JOBS || 3)), LIMIT = 15 * 60e3;

// [name, command, ...args, { env }]: the list only grows (Gourav, 12 Dec 2026)
const CHECKS = [
  ['daily-art', 'node', 'tools/checks/daily-art-check.mjs'],
  ['daily-recording', 'node', 'tools/checks/daily-recording-check.mjs'],
  ['screens-desktop', 'node', 'tools/checks/cut-check.mjs', `${LOG}/desktop`],
  ['screens-phone', 'node', 'tools/checks/cut-check.mjs', `${LOG}/phone`, { PHONE: '1' }],
  ['camera-shape', 'node', 'tools/checks/camera-shape-check.mjs'],
  ['drive-default', 'node', 'tools/checks/drive-default-check.mjs'],
  ['menu', 'node', 'tools/checks/menu-check.mjs'],
  ['news', 'node', 'tools/checks/news-check.mjs'],
  ['install', 'node', 'tools/checks/install-check.mjs'],
  ['leaderboard', 'node', 'tools/checks/board-view-check.mjs'],
  ['lap-details', 'node', 'tools/account/lap-info-check.mjs', { BASE: BASE + 'api' }],
  ['phone-play', 'node', 'tools/phone/phone-check.mjs', `${LOG}/phone-play`],
];

const TIMES = join(dirname(LOG), 'browser-gp-gate-durations.json');
let last = {}; try { last = JSON.parse(readFileSync(TIMES, 'utf8')); } catch { /* first run: list order */ }
const queue = CHECKS.map((c, i) => ({ i, c })).sort((a, b) => (last[b.c[0]] || 0) - (last[a.c[0]] || 0) || a.i - b.i);
const free = () => { try { return +execFileSync('sysctl', ['-n', 'kern.memorystatus_level']).toString(); } catch { return 100; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [], took = { ...last }, t0 = Date.now();

function run({ c }) {
  const [name, cmd, ...rest] = c, env = typeof rest.at(-1) === 'object' ? rest.pop() : {};
  const log = `${LOG}/${name}.log`, fd = openSync(log, 'w'), start = Date.now();
  console.log(`gate: ${name} started`);
  return new Promise(done => {
    const p = spawn(cmd, rest, { env: { ...process.env, BASE, ...env }, stdio: ['ignore', fd, fd], detached: true });
    const timer = setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* already gone */ } }, LIMIT);
    p.on('close', (code, sig) => {
      clearTimeout(timer); closeSync(fd);
      const s = Math.round((Date.now() - start) / 1000), ok = code === 0;
      took[name] = s; results.push({ name, ok, s, log, sig });
      if (ok) console.log(`gate: ${name} passed (${s} s)`);
      else {
        console.log(`gate: ${name} FAILED (${s} s${sig ? ', stopped after 15 minutes' : ''}, see ${log}):`);
        const lines = readFileSync(log, 'utf8').split('\n').filter(l => /^(FAIL|  )|cut$|could not/.test(l)).slice(0, 15);
        for (const l of lines) console.log('      ' + l);
      }
      done();
    });
  });
}

const running = new Set();
for (const job of queue) {
  while (running.size >= JOBS) await Promise.race(running);
  while (running.size && free() < 25) await sleep(2000);
  const p = run(job).then(() => running.delete(p)); running.add(p);
  await sleep(1500);
}
await Promise.all(running);
writeFileSync(TIMES, JSON.stringify(took));
const bad = results.filter(r => !r.ok), total = Math.round((Date.now() - t0) / 1000);
console.log(`gate: ${results.length - bad.length} of ${results.length} checks passed in ${Math.floor(total / 60)} min ${total % 60} s (${JOBS} at once)`);
process.exit(bad.length ? 1 : 0);
