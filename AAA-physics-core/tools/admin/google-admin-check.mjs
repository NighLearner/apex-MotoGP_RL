// Checks the admin's Google sign-in and access list against a running `wrangler dev` (a made-up signing key stands in for Google's):
//   npx wrangler@4 dev --port 8790 --var GOOGLE_CLIENT_ID:test-client.apps.googleusercontent.com --var GOOGLE_KEYS_URL:http://127.0.0.1:8799/keys
//   BASE=http://localhost:8790 KEY=local-test-key node tools/admin/google-admin-check.mjs
import crypto from 'node:crypto';
import http from 'node:http';

const BASE = process.env.BASE || 'http://localhost:8790', KEY = process.env.KEY || 'local-test-key', ID = 'test-client.apps.googleusercontent.com';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (c = {}) => { const body = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }) + '.' + b64({ iss: 'https://accounts.google.com', aud: ID, sub: '1', exp: Math.floor(Date.now() / 1000) + 3600, email_verified: true, ...c }); return body + '.' + crypto.sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url'); };
const keys = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ keys: [jwk] })); });
await new Promise(r => keys.listen(8799, '127.0.0.1', r));
let bad = 0; const say = (w, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + w); if (!ok) bad++; };
const call = async (method, path, { bearer, body } = {}) => { const r = await fetch(BASE + '/admin/api/' + path, { method, headers: { ...(bearer ? { authorization: 'Bearer ' + bearer } : {}), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, d: await r.json().catch(() => ({})) }; };
const signin = async c => call('POST', 'google', { body: { credential: token(c) } });
const tag = String(Date.now() % 1e6), OWNER = `owner${tag}@example.com`, VIEWER = `viewer${tag}@example.com`;

say('sign-in page is served with Google allowed', (await fetch(BASE + '/admin/signin')).headers.get('content-security-policy').includes('accounts.google.com/gsi/client'));
say('the page with the numbers does not allow Google scripts', !(await fetch(BASE + '/admin')).headers.get('content-security-policy').includes('google'));
say('nobody is on the list: sign-in refused', (await signin({ email: OWNER })).status === 403);
let r = await call('POST', 'people', { bearer: KEY, body: { email: OWNER, role: 'owner' } }); say('key adds an owner', r.status === 200 && r.d.rows.some(p => p.email === OWNER && p.role === 'owner'));
r = await call('POST', 'people', { bearer: KEY, body: { email: 'not an email' } }); say('bad email refused', r.status === 400);
r = await signin({ email: OWNER }); const ownerTok = r.d.token; say('listed owner gets a session', r.status === 200 && r.d.role === 'owner' && ownerTok.length === 44);
say('unverified email refused', (await signin({ email: OWNER, email_verified: false })).status === 403);
say('made for another app refused', (await signin({ email: OWNER, aud: 'other' })).status === 403);
say('capital letters in the email still match', (await signin({ email: OWNER.toUpperCase() })).status === 200);
say('session token reads data', (await call('GET', 'live', { bearer: ownerTok })).status === 200);
say('who am I', (await call('GET', 'me', { bearer: ownerTok })).d.who === OWNER);
say('a made-up token is refused', (await call('GET', 'live', { bearer: 'A'.repeat(44) })).status === 401);
say('no token is refused', (await call('GET', 'live')).status === 401);
r = await call('POST', 'people', { bearer: ownerTok, body: { email: VIEWER } }); say('owner (by Google) adds a viewer from the page', r.status === 200 && r.d.rows.some(p => p.email === VIEWER && p.role === 'viewer'));
r = await signin({ email: VIEWER }); const viewTok = r.d.token; say('viewer signs in', r.status === 200 && r.d.role === 'viewer');
say('viewer can read', (await call('GET', 'summary?since=all', { bearer: viewTok })).status === 200);
say('viewer cannot change a lap', (await call('POST', 'lap?circuit=monza&handle=x&time=90', { bearer: viewTok })).status === 403);
say('viewer cannot announce', (await call('POST', 'soon?minutes=0', { bearer: viewTok })).status === 403);
say('viewer cannot add people', (await call('POST', 'people', { bearer: viewTok, body: { email: `x${tag}@example.com` } })).status === 403);
say('viewer cannot see the list', (await call('GET', 'people', { bearer: viewTok })).status === 403);
say('owner by session can announce', (await call('POST', 'soon?minutes=0', { bearer: ownerTok })).status === 200);
say('the key still does everything', (await call('GET', 'people', { bearer: KEY })).d.rows.length >= 2);
r = await call('DELETE', `people?email=${encodeURIComponent(VIEWER)}`, { bearer: ownerTok }); say('owner removes the viewer', r.status === 200 && !r.d.rows.some(p => p.email === VIEWER));
say('removed viewer: old session refused at once', (await call('GET', 'live', { bearer: viewTok })).status === 401);
say('removed viewer cannot sign in again', (await signin({ email: VIEWER })).status === 403);
await call('POST', 'signout', { bearer: ownerTok }); say('sign out ends the session', (await call('GET', 'live', { bearer: ownerTok })).status === 401);
await call('DELETE', `people?email=${encodeURIComponent(OWNER)}`, { bearer: KEY });
keys.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
