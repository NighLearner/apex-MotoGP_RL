// Sign in with Google, the server's half. The browser gets a signed note from Google (an "ID token") saying which
// Google account pressed the button; this checks the note really is Google's and was made for this game.
// Nothing about the Google account is kept except a hash of its account number, to find the same player's handle again.
import crypto from 'node:crypto';

const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs', ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const part = s => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

// clientId = the game's Google client ID (public, not a secret). getKeys = for tests: returns Google's public keys.
export function makeGoogleCheck(clientId, getKeys) {
  let keys = null, until = 0;
  const load = getKeys || (async () => { const r = await fetch(KEYS_URL); if (!r.ok) throw new Error('Google keys'); return (await r.json()).keys; });
  // resolves to the Google account number (a string of digits); throws if the note is not a good one
  return async function check(token) {
    const bits = String(token || '').split('.'); if (bits.length !== 3) throw new Error('not a token');
    const head = part(bits[0]), body = part(bits[1]);
    if (head.alg !== 'RS256') throw new Error('wrong kind of signature');
    if (!keys || Date.now() > until || !keys.some(k => k.kid === head.kid)) { keys = await load(); until = Date.now() + 3600e3; } // Google changes its keys every few days
    const jwk = keys.find(k => k.kid === head.kid); if (!jwk) throw new Error('unknown key');
    const good = crypto.verify('RSA-SHA256', Buffer.from(bits[0] + '.' + bits[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(bits[2], 'base64url'));
    if (!good) throw new Error('bad signature');
    if (!ISSUERS.includes(body.iss) || body.aud !== clientId) throw new Error('made for someone else');
    if (!(body.exp * 1000 > Date.now() - 60e3)) throw new Error('too old');
    if (!body.sub) throw new Error('no account');
    return String(body.sub);
  };
}
