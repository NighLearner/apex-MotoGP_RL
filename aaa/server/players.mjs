// The Player hub (src/main.js, openHub): every player with a handle, by level, and one player's profile. Shared by the
// local server (server/board.mjs) and the Worker (worker/index.js). Made-up leaderboard drivers have no handle row, so
// they are never in it. A level is worked out from the record the player's browser keeps (src/level.js).
import { levelOf } from '../src/level.js';
import { addRecord } from './record.mjs';
export const PLAYERS_TOP = 200;
export function playerRow(handle, record, team, since) {
  const r = addRecord(typeof record === 'string' ? JSON.parse(record) : record), L = levelOf(r);
  return { handle, team: team || '', level: L.level, points: L.points, races: r.races, wins: r.wins, podiums: r.podiums, laps: r.laps, km: Math.round(r.m / 1000), since };
}
// rows: playerRow for every handle. q: part of a handle to look for. me: the asking player's handle, whose place is given wherever it is.
export function listPlayers(rows, q, me) {
  const s = String(q || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 16), all = rows.slice().sort((a, b) => b.points - a.points || a.handle.localeCompare(b.handle));
  const shown = s ? all.filter(r => r.handle.toLowerCase().includes(s)) : all, out = { players: shown.slice(0, PLAYERS_TOP).map(r => ({ ...r, place: all.indexOf(r) + 1 })), of: all.length, found: shown.length };
  const k = me ? all.findIndex(r => r.handle.toLowerCase() === String(me).toLowerCase()) : -1; if (k >= 0) out.me = { ...all[k], place: k + 1 };
  return out;
}
