// The player's handle and the shared leaderboard (server/board.mjs). The browser keeps the handle and the key that
// proves it is this player's; nothing else about the player is stored anywhere.
const SLOT = 'apex.account';
const call = async (path, data) => {
  let r; try { r = await fetch('/api/' + path, data ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : undefined); } catch { throw new Error('The leaderboard cannot be reached right now.'); }
  let out = null; try { out = await r.json(); } catch { /* not the leaderboard: a plain web host with no /api */ }
  if (!r.ok || !out) throw new Error((out && out.error) || 'The leaderboard cannot be reached right now.');
  return out;
};
const keep = a => { try { localStorage.setItem(SLOT, JSON.stringify(a)); } catch { /* private window: the handle lasts until the tab closes */ } held = a; return a; };
let held = null; try { held = JSON.parse(localStorage.getItem(SLOT)); } catch { held = null; }

export const account = {
  get me() { return held && held.handle && held.key ? held : null; },
  // claim a new handle: resolves to { handle, code }; the code is shown to the player once
  async claim(handle) { const r = await call('claim', { handle }); keep({ handle: r.handle, key: r.key }); return r; },
  // use a handle claimed earlier, with the code it came with
  async signIn(handle, code) { const r = await call('login', { handle, code }); return keep({ handle: r.handle, key: r.key }); },
  signOut() { try { localStorage.removeItem(SLOT); } catch { /* nothing kept */ } held = null; },
  // send a lap; resolves to { place, of, best } or null when not signed in or the board cannot be reached
  async lap(circuit, team, time) { const a = this.me; if (!a) return null; try { return await call('lap', { handle: a.handle, key: a.key, circuit, team, time }); } catch { return null; } },
  // the fastest laps on a circuit: { laps: [{ handle, team, time, at }], of }
  board: circuit => call('board?circuit=' + encodeURIComponent(circuit))
};
