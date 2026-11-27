// The player's record: races finished, wins, podiums, races in rooms with other players, laps, clean laps, metres and
// seconds driven. It is counted in this browser and kept in its storage: `all` is the record shown, `due` the part of it
// the handle's copy on the server has not had yet. With a handle, sync() sends `due` and takes back the server's totals,
// so a second device adds to the same record. Without one the record stays in this browser, and goes to the handle when
// one is claimed (everything counted until then is still `due`).
import { account } from './account.js';
const SLOT = 'apex.record', KEYS = ['races', 'wins', 'podiums', 'rooms', 'laps', 'clean', 'm', 's'];
const tidy = o => Object.fromEntries(KEYS.map(k => [k, o && Number.isFinite(o[k]) && o[k] > 0 ? Math.round(o[k]) : 0]));
let all = tidy(), due = tidy(), server = null, busy = false;
try { const r = JSON.parse(localStorage.getItem(SLOT)); all = tidy(r && r.all); due = tidy(r && r.due); } catch { /* nothing kept yet */ }
const save = () => { try { localStorage.setItem(SLOT, JSON.stringify({ all, due })); } catch { /* private window: counted until the tab closes */ } };

export const record = {
  get all() { return all; },
  // what the server said last: { since, laps: [{ circuit, time, place, of }] }, or null before the first answer and when signed out
  get server() { return account.me ? server : null; },
  add(o) { for (const k of KEYS) if (o[k] > 0) { all[k] += Math.round(o[k]); due[k] += Math.round(o[k]); } save(); },
  // Resolves to `server`, or null when signed out or the server cannot be reached (what was due stays due).
  async sync() {
    if (busy || !account.me) return null; busy = true;
    const sent = { ...due }, r = await account.record(KEYS.some(k => sent[k]) ? sent : undefined); busy = false;
    if (!r || !r.record) return null;
    for (const k of KEYS) due[k] -= sent[k]; // what was counted while the answer was on its way is still due
    all = tidy(r.record); for (const k of KEYS) all[k] += due[k]; save();
    return server = { since: r.since, laps: Array.isArray(r.laps) ? r.laps : [] };
  },
  signedOut() { server = null; }
};
