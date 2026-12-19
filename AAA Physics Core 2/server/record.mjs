// A player's record, kept with the handle (server/board.mjs on a computer, worker/index.js on Cloudflare): races
// finished, wins, podiums, races in rooms with other players, laps, clean laps, metres and
// seconds driven. Like the lap times it is counted by the player's browser and taken on trust. REC = the most one
// report may add to each; the record only ever grows.
export const REC = { races: 200, wins: 200, podiums: 200, rooms: 200, laps: 2000, clean: 2000, m: 2e7, s: 1e6 };
export const addRecord = (had, add) => { const out = {}; for (const k in REC) { const v = add && typeof add === 'object' && Number.isFinite(add[k]) ? Math.min(REC[k], Math.max(0, Math.round(add[k]))) : 0; out[k] = ((had && +had[k]) || 0) + v; } return out; };
