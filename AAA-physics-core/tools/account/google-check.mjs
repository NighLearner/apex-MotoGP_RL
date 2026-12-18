// Checks the Google sign-in code without Google: a made-up signing key stands in for Google's.
//   node tools/account/google-check.mjs
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import { makeGoogleCheck } from '../../server/google.mjs';
import { makeBoard } from '../../server/board.mjs';

const ID = 'test-client.apps.googleusercontent.com', { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (claims, key = privateKey, head = { alg: 'RS256', kid: 'k1', typ: 'JWT' }) => { const body = b64(head) + '.' + b64({ iss: 'https://accounts.google.com', aud: ID, sub: '1234567890', exp: Math.floor(Date.now() / 1000) + 3600, ...claims }); return body + '.' + crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url'); };
const check = makeGoogleCheck(ID, async () => [jwk]);
let bad = 0; const say = (what, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) bad++; };
const refuses = async t => { try { await check(t); return false; } catch { return true; } };

say('a good token gives the account number', await check(token({})) === '1234567890');
say('made for another app: refused', await refuses(token({ aud: 'someone-else' })));
say('not from Google: refused', await refuses(token({ iss: 'https://evil.example' })));
say('out of date: refused', await refuses(token({ exp: Math.floor(Date.now() / 1000) - 600 })));
say('signed with another key: refused', await refuses(token({}, other.privateKey)));
{ const t = token({}).split('.'); t[1] = b64({ iss: 'https://accounts.google.com', aud: ID, sub: '999', exp: Math.floor(Date.now() / 1000) + 3600 }); say('changed after signing: refused', await refuses(t.join('.'))); }
say('unsigned ("alg none"): refused', await refuses(b64({ alg: 'none', kid: 'k1' }) + '.' + b64({ iss: 'accounts.google.com', aud: ID, sub: '1', exp: 9e9 }) + '.'));
say('rubbish: refused', await refuses('hello'));

// the calls, on a throwaway leaderboard file
// BASE=http://localhost:8788/api checks a server that is already running instead (the Cloudflare version under
// `wrangler dev`, started with GOOGLE_CLIENT_ID=test-client.apps.googleusercontent.com and
// GOOGLE_KEYS_URL=http://127.0.0.1:8799/keys): this program then serves the stand-in for Google's keys on port 8799.
const REMOTE = process.env.BASE, tag = REMOTE ? String(Date.now() % 1e6) : '', N = n => n + tag; // a running server keeps its handles: use fresh ones each time
const file = os.tmpdir() + '/apex-google-check-' + process.pid + '.json', api = makeBoard(file, { clientId: ID, check });
const srv = http.createServer(REMOTE ? (req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ keys: [jwk] })); } : api);
await new Promise(r => srv.listen(REMOTE ? 8799 : 0, '127.0.0.1', r)); const base = REMOTE || 'http://127.0.0.1:' + srv.address().port, sub = '1234567890' + tag;
const post = async (p, d) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) }); return { status: r.status, ...(await r.json()) }; };
say('config gives the client ID', (await (await fetch(base + '/config')).json()).google === ID);
let r = await post('/google', { credential: token({ sub }) }); say('new Google account: asked for a handle', r.status === 200 && r.needHandle === true);
r = await post('/google', { credential: token({ sub }), handle: N('Speedy') }); const key1 = r.key; say('claims a handle with Google', r.status === 200 && r.handle === N('Speedy') && !!r.key);
r = await post('/google', { credential: token({ sub }) }); say('same Google account later: signed in to the same handle, new key', r.status === 200 && r.handle === N('Speedy') && r.key && r.key !== key1);
r = await post('/lap', { handle: N('Speedy'), key: r.key, circuit: 'monza', team: 'ferrari', time: 81.5 }); say('that key can post a lap', r.status === 200 && r.place >= 1);
r = await post('/google', { credential: token({ sub: '222' + tag }), handle: N('speedy') }); say('another Google account cannot take the handle', r.status === 409);
r = await post('/google', { credential: token({}, other.privateKey), handle: N('Thief') }); say('a forged token gets nothing', r.status === 403);
r = await post('/login', { handle: N('Speedy'), code: '' }); say('a Google handle has no code to guess', r.status === 403);
const c = await post('/claim', { handle: N('OldHand') }); r = await post('/google', { credential: token({ sub: '333' + tag }), handle: N('OldHand'), key: c.key }); say('a handle claimed the old way can add Google', r.status === 200 && r.linked === true);
r = await post('/google', { credential: token({ sub: '333' + tag }) }); say('and is then found by Google sign-in', r.handle === N('OldHand'));
r = await post('/google', { credential: token({ sub: '444' + tag }), handle: N('OldHand'), key: 'wrong' }); say('adding Google needs the handle\'s own key', r.status === 403);
r = await post('/google', { credential: token({ sub }), handle: N('OldHand'), key: c.key }); say('one Google account, one handle', r.status === 409);
// the calls that were there before Google
r = await post('/claim', { handle: N('Plain') }); const plain = r; say('claim without Google gives a key and a code', r.status === 200 && !!r.key && /^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(r.code));
r = await post('/claim', { handle: N('plain') }); say('the same handle in other capitals is taken', r.status === 409);
r = await post('/login', { handle: N('Plain'), code: plain.code }); say('the code signs in on another device', r.status === 200 && !!r.key && r.key !== plain.key);
r = await post('/login', { handle: N('Plain'), code: 'AAAAA-AAAAA' }); say('a wrong code is refused', r.status === 403);
r = await post('/lap', { handle: N('Plain'), key: plain.key, circuit: 'spa', team: 'mclaren', time: 105.123 }); say('a lap goes on the board', r.status === 200 && r.best === 105.123);
r = await post('/lap', { handle: N('Plain'), key: plain.key, circuit: 'spa', team: 'mclaren', time: 109 }); say('a slower lap does not replace it', r.best === 105.123);
r = await post('/lap', { handle: N('Plain'), key: 'nope', circuit: 'spa', team: 'mclaren', time: 60 }); say('a lap with the wrong key is refused', r.status === 403);
r = await (await fetch(base + '/board?circuit=spa')).json(); say('the board lists it', r.laps.some(l => l.handle === N('Plain') && l.time === 105.123) && r.of >= 1);
if (!REMOTE) {
  const none = makeBoard(file + '.none', null), srv2 = http.createServer(none); await new Promise(r => srv2.listen(0, '127.0.0.1', r));
  say('with no client ID the button stays off', (await (await fetch('http://127.0.0.1:' + srv2.address().port + '/config')).json()).google === '');
  await new Promise(r => setTimeout(r, 500)); const saved = fs.readFileSync(file, 'utf8'); say('the saved file holds no Google account number', !saved.includes('1234567890') && !saved.includes('"333"'));
  srv2.close();
}
srv.close(); fs.rmSync(file, { force: true }); fs.rmSync(file + '.none', { force: true });
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
