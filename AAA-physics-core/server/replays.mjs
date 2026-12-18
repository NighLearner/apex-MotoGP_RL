// Shared race replays: the rules the game's own server (vite.config.js) and the Cloudflare Worker
// (worker/index.js) both follow (the local server itself is server/replays-local.mjs).
//
//   POST /api/replay          body = a replay file (src/replay.js), as application/octet-stream
//                             -> 201 { code }    400 not a replay, 413 too big, 429 over a day's limit
//   GET  /api/replay/<code>   -> the file's bytes exactly as sent (they never change, so they may be kept for good); 404 JSON if none
//
// No Node-only modules here: the Worker imports this file too. The local server's part is server/replays-local.mjs.
//
// A file is checked before it is kept: gzip of 'BGPR' + version 1 + a JSON header that says what is in it. The game
// cleans every name and number in the header again when it opens a replay, so this check only keeps out things that are
// not replays at all. Uploads are limited per UTC day: DAY_CAP in all, SENDER_CAP from one address.
import { MAX_BYTES, VERSION } from '../src/replay.js';

export { MAX_BYTES };
export const DAY_CAP = 2000, SENDER_CAP = 30, CODE_RE = /^[a-z0-9]{10}$/, MAX_OPEN = 8 << 20;
const CIRCUIT = /^[a-z0-9-]{1,32}$/, ABC = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const utcDay = (ms = Date.now()) => Math.floor(ms / 86400000);

// 10 random letters and digits. 256 is not a multiple of 36, so bytes past the last whole multiple are drawn again.
export function newCode() {
  let s = '';
  while (s.length < 10) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 252 && s.length < 10) s += ABC[b % 36];
  return s;
}

// A cap given as a setting (a Worker variable or an environment variable, for tests), or the usual one.
export const capOf = (v, usual) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : usual; };

// A body read up to max bytes; null if it is longer.
export async function readCapped(stream, max) {
  const parts = [], reader = stream.getReader(); let size = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.length; if (size > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(size); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// { ok: true } or { ok: false, error }. bytes = the file as sent (Uint8Array).
export async function checkReplay(bytes) {
  const no = error => ({ ok: false, error });
  if (!(bytes instanceof Uint8Array) || bytes.length < 18) return no('That is not a replay.');
  if (bytes.length > MAX_BYTES) return no('That replay is too big.');
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return no('That is not a replay.');
  // unpacked only as far as MAX_OPEN, so a small file that unpacks to something huge is refused without filling memory
  let all;
  try { all = await readCapped(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')), MAX_OPEN); } catch { return no('That is not a replay.'); }
  if (!all) return no('That replay is too big.');
  if (all.length < 8 || all[0] !== 66 || all[1] !== 71 || all[2] !== 80 || all[3] !== 82 || all[4] !== VERSION || all[7] !== 0) return no('That is not a replay.');
  const hl = (all[5] << 8) | all[6]; if (8 + hl > all.length) return no('That is not a replay.');
  let head; try { head = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(all.subarray(8, 8 + hl))); } catch { return no('That is not a replay.'); }
  if (!head || typeof head !== 'object' || Array.isArray(head)) return no('That is not a replay.');
  if (!Array.isArray(head.cars) || head.cars.length < 1 || head.cars.length > 24) return no('That is not a replay.');
  if (!Number.isInteger(head.n) || head.n < 1 || head.n > 144000) return no('That is not a replay.');
  if (typeof head.circuit !== 'string' || !CIRCUIT.test(head.circuit)) return no('That is not a replay.');
  return { ok: true };
}
