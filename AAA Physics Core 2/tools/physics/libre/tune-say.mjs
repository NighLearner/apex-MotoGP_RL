// Claude's reply in the tuning chat (worker/tune.js). Numbers, if given, show in the tester's panel with an Apply button.
//   BASE=… KEYFILE=… node tune-say.mjs CODE "text" ['{"bias":54,"grip":104}']
//   BASE=… KEYFILE=… node tune-say.mjs new "note"      → makes a session and prints its code
import { readFileSync } from 'node:fs';

const [code, text, numbers] = process.argv.slice(2), base = (process.env.BASE || 'http://localhost:8791').replace(/\/$/, '');
const key = process.env.KEYFILE ? readFileSync(process.env.KEYFILE, 'utf8').trim() : process.env.KEY || 'local-test-key';
const headers = { Authorization: 'Bearer ' + key, 'content-type': 'application/json' };
const r = code === 'new'
  ? await fetch(`${base}/admin/api/tune/new`, { method: 'POST', headers, body: JSON.stringify({ note: text || '' }) })
  : await fetch(`${base}/admin/api/tune?code=${code}`, { method: 'POST', headers, body: JSON.stringify({ text, numbers: numbers ? JSON.parse(numbers) : undefined }) });
console.log(r.status, await r.text());
if (!r.ok) process.exit(1);
