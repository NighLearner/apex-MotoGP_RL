// Tell every open page that an update is coming, before deploying: a countdown goes up on each page within one check-in
// (5 minutes), in a race too, so announce at least 7 minutes ahead. Deploy when it reaches zero. Putting a new version on the server ends every room in progress.
//   node tools/deploy/announce.mjs 5            five minutes from now, on the live site
//   node tools/deploy/announce.mjs 0            take the announcement back
//   BASE=http://localhost:8788/ node tools/deploy/announce.mjs 1      the Cloudflare version under wrangler dev (key from .dev.vars)
import { readFileSync } from 'node:fs';
const BASE = process.env.BASE || 'https://f1.honkpop.com/', minutes = +process.argv[2];
if (!(minutes >= 0 && minutes <= 60)) { console.log('minutes from 0 to 60'); process.exit(1); }
const local = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE);
const key = local ? (/ADMIN_KEY=(.+)/.exec(readFileSync(new URL('../../.dev.vars', import.meta.url), 'utf8')) || [])[1].trim() : readFileSync(new URL('../../ADMIN_KEY.txt', import.meta.url), 'utf8').trim();
const r = await fetch(`${BASE}admin/api/soon?minutes=${minutes}`, { method: 'POST', headers: { Authorization: 'Bearer ' + key } }), b = await r.json().catch(() => ({}));
if (!r.ok) { console.log('refused:', r.status, b.error || ''); process.exit(1); }
console.log(minutes ? `announced on ${BASE}: update at ${new Date(b.soon).toLocaleTimeString()} (${minutes} min from now)` : `announcement taken back on ${BASE}`);
