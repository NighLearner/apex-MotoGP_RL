// Open rooms: the rules the two room servers (server/rooms.mjs and worker/index.js) and the game share.
//
// A room is private (only people with its code or link get in) or open (it is on the list of open rooms that anyone
// can join from the Multiplayer screen). The host chooses when making it and may change it in the lobby.
//
// An open room keeps FILL drivers on the grid: AI cars make up what the players leave, and each player who joins takes
// the place of one. The room gives its AI cars names and teams (the "cast"), the same for everyone in the room, and
// they are shown in the lobby and in the race like the players are. They never write in the chat.
//
// Chat: anyone may send one of the QUICK messages (by number). Typed messages are passed on only in a private room.
export const FILL = 6, CHAT_GAP = 1200, CHAT_MAX = 120, LIST_FOR = 70000; // LIST_FOR = ms an open room stays on the list after it last reported
export const TEAMS = ['ferrari', 'mclaren', 'mercedes', 'red-bull-racing', 'aston-martin', 'alpine', 'williams', 'racing-bulls', 'haas', 'audi', 'cadillac'];
// A player's own paint for one car, as one short string: three places for colours (six hex digits, or empty for the car's
// own colour) and whether sponsor logos show: '00a19b.101010.ff2d8d.0'. Anything that does not read as that is no paint.
const PAINT = /^(?:[0-9a-f]{6})?\.(?:[0-9a-f]{6})?\.(?:[0-9a-f]{6})?\.[01]$/;
export const cleanPaint = s => (typeof s === 'string' && PAINT.test(s) && s !== '...1' ? s : ''); // '...1' is a car as it comes
export const readPaint = s => { s = cleanPaint(s); if (!s) return null; const p = s.split('.'); return { colours: p.slice(0, 3).map(c => (c ? '#' + c : null)), logos: p[3] === '1' }; };
// A player's paints for all their cars, as kept with the settings: 'mclaren=00a19b.101010..1;ferrari=1b4fd8.f5c400..0'.
// Returns the string, or null if any part of it cannot be read.
export const cleanPaints = s => {
  if (typeof s !== 'string' || s.length > 480) return null; if (!s) return '';
  const seen = new Set(); for (const part of s.split(';')) { const [team, p, more] = part.split('='); if (more !== undefined || !TEAMS.includes(team) || seen.has(team) || !cleanPaint(p)) return null; seen.add(team); }
  return s;
};
export const QUICK = ['Ready', 'Good luck', 'Starting soon', 'Wait for me', 'Good race', 'One more?'];
// How hard a private room's AI cars drive: the host chooses (the levels of the game's "Opponents' level"). An open room has
// no such choice: its AI cars drive like people.
export const AI_LEVELS = ['easy', 'normal', 'hard', 'pro'], AI_LEVEL = 'normal';

const FIRST = 'liam noah mateo lucas leo arjun rohan kabir ishaan dev yuto haruto ren kaito harry thiago santi tomas rafael pedro joao pablo hugo dani emre kerem louis jules theo nathan ethan mason owen luca marco felix jonas lars erik tariq omar amir kenji min wei ivan dima sam ben tom josh ryan kyle jake eli finn ravi sid yash neil karan sahil enzo bruno caio diego milan filip jan kuba andre marc iker gio teo sara mia zoe ana lena nora maya kira priya ines'.split(' ');
const WORD = 'apex turbo drift brake late kerb slip pole grid lap sector purple chicane tyre boxbox undercut stint flatout redline slick pitlane racer pilot speed quick night storm ghost shadow wolf fox tiger falcon cobra viper rocket comet nova pixel glitch sim wheel pedal throttle gear rev vroom zoom dash blitz flash bolt ace'.split(' ');
// five AI drivers for a room: a name in the styles players use, a team each (all different) and a ping to show beside them
export function makeCast(rnd = Math.random) {
  const pick = a => a[Math.floor(rnd() * a.length)], cap = s => s[0].toUpperCase() + s.slice(1), int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const digits = () => { const k = rnd(); return k < 0.45 ? String(int(1, 99)).padStart(2, '0') : k < 0.8 ? String(int(1994, 2011)) : String(int(1, 9)); };
  const styles = [() => cap(pick(FIRST)) + digits(), () => pick(FIRST) + digits(), () => cap(pick(FIRST)) + '_' + cap(pick(WORD)), () => pick(WORD) + '_' + pick(FIRST), () => pick(FIRST).toUpperCase(), () => pick(WORD) + cap(pick(WORD)), () => pick(WORD) + digits(), () => pick(WORD) + pick(WORD), () => pick(FIRST)];
  const teams = TEAMS.slice(), cast = [], used = new Set();
  while (cast.length < FILL - 1) {
    const name = pick(styles)(); if (name.length < 3 || name.length > 16 || used.has(name.toLowerCase())) continue; used.add(name.toLowerCase());
    cast.push({ name, team: teams.splice(Math.floor(rnd() * teams.length), 1)[0], ping: int(24, 150) });
  }
  return cast;
}
// how many AI cars an open room has with that many players in it
export const fillFor = players => Math.max(0, FILL - players);
// The AI cars as the room shows them: numbers 101 and up, as on the grid. None drives the car of the player whose
// browser runs them (hostTeam): that one takes a team nobody in the cast has.
export function aiSeats(cast, n, hostTeam) {
  const spare = TEAMS.find(t => t !== hostTeam && !cast.some(c => c.team === t));
  return cast.slice(0, n).map((c, k) => ({ id: 101 + k, name: c.name, team: c.team === hostTeam ? spare : c.team, ping: c.ping }));
}
// a typed chat message as it is passed on, or '' if it is refused (empty, or it carries a link)
export function cleanChat(s) {
  const t = String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
  if (!t || /https?:|www\.|\b[\w-]+\.(com|net|org|io|gg|ru|xyz|ly|me|co|app|dev|tv|cc|link|info)\b/i.test(t)) return '';
  return t;
}
// one open room as the list shows it. players = [{ name, team }], ai = aiSeats(...)
export const listRow = (code, R, players, ai, hostName) => ({ code, circuit: R.circuit, laps: R.laps, state: R.state, host: hostName, players: players.length, seats: [...players.map(p => p.team), ...ai.map(a => a.team)], of: 8 });
// the list in the order it is shown: rooms that are waiting first, the fullest first
export const listOrder = rows => rows.sort((a, b) => (a.state === 'lobby' ? 0 : 1) - (b.state === 'lobby' ? 0 : 1) || b.seats.length - a.seats.length || (a.code < b.code ? -1 : 1));
