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
const file = os.tmpdir() + '/apex-google-check-' + process.pid + '.json', api = makeBoard(file, { clientId: ID, check });
const srv = http.createServer(api); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + srv.address().port;
const post = async (p, d) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) }); return { status: r.status, ...(await r.json()) }; };
say('config gives the client ID', (await (await fetch(base + '/config')).json()).google === ID);
let r = await post('/google', { credential: token({}) }); say('new Google account: asked for a handle', r.status === 200 && r.needHandle === true);
r = await post('/google', { credential: token({}), handle: 'Speedy' }); const key1 = r.key; say('claims a handle with Google', r.status === 200 && r.handle === 'Speedy' && !!r.key);
r = await post('/google', { credential: token({}) }); say('same Google account later: signed in to the same handle, new key', r.status === 200 && r.handle === 'Speedy' && r.key && r.key !== key1);
r = await post('/lap', { handle: 'Speedy', key: r.key, circuit: 'monza', team: 'ferrari', time: 81.5 }); say('that key can post a lap', r.status === 200 && r.place === 1);
r = await post('/google', { credential: token({ sub: '222' }), handle: 'speedy' }); say('another Google account cannot take the handle', r.status === 409);
r = await post('/google', { credential: token({}, other.privateKey), handle: 'Thief' }); say('a forged token gets nothing', r.status === 403);
r = await post('/login', { handle: 'Speedy', code: '' }); say('a Google handle has no code to guess', r.status === 403);
const c = await post('/claim', { handle: 'OldHand' }); r = await post('/google', { credential: token({ sub: '333' }), handle: 'OldHand', key: c.key }); say('a handle claimed the old way can add Google', r.status === 200 && r.linked === true);
r = await post('/google', { credential: token({ sub: '333' }) }); say('and is then found by Google sign-in', r.handle === 'OldHand');
r = await post('/google', { credential: token({ sub: '444' }), handle: 'OldHand', key: 'wrong' }); say('adding Google needs the handle\'s own key', r.status === 403);
r = await post('/google', { credential: token({}), handle: 'OldHand', key: c.key }); say('one Google account, one handle', r.status === 409);
const none = makeBoard(file + '.none', null), srv2 = http.createServer(none); await new Promise(r => srv2.listen(0, '127.0.0.1', r));
say('with no client ID the button stays off', (await (await fetch('http://127.0.0.1:' + srv2.address().port + '/config')).json()).google === '');
await new Promise(r => setTimeout(r, 500)); const saved = fs.readFileSync(file, 'utf8'); say('the saved file holds no Google account number', !saved.includes('1234567890') && !saved.includes('"333"'));
srv.close(); srv2.close(); fs.rmSync(file, { force: true }); fs.rmSync(file + '.none', { force: true });
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
