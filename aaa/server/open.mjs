// Open rooms: the rules the two room servers (server/rooms.mjs and worker/index.js) and the game share.
//
// A room is private (only people with its code or link get in) or open (it is on the list of open rooms that anyone
// can join from the Multiplayer screen). The host chooses when making it and may change it in the lobby.
//
// An open room has no AI cars: its grid is the players in it. A private room's host may add AI cars and choose how
// hard they drive.
//
// Chat, in every room: anyone may send one of the QUICK messages (by number) or type a message. A typed message is
// tidied, cut to CHAT_MAX letters, refused if it carries a link, and its rude words are passed on as asterisks.
export const CHAT_GAP = 1200, CHAT_MAX = 120, LIST_BEAT = 5 * 60000, LIST_FOR = 11 * 60000; // an open room reports to the list on every change and every LIST_BEAT; one that has not reported for LIST_FOR is taken off (it ended without saying so)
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
// A race nobody is driving is closed, because every car report that passes through a room costs money. After IDLE.race
// with nothing done in it (IDLE.after once the race is over), the room asks every player 'idle'; a browser whose player
// has touched it lately (or whose car is moving) answers 'here' by itself and the room stays. With no answer in IDLE_WARN
// the room says goodbye and closes. A lobby gets the same after IDLE.lobby: it costs nothing while it sleeps, but a tab
// left open in a lobby kept its room on the open-rooms list for hours, for players who were long gone.
export const IDLE = { race: 10 * 60000, after: 6 * 60000, lobby: 15 * 60000 }, IDLE_WARN = 60000;
export const IDLE_BYE = 'This room was closed because nobody was active in it.';
// a car report: p = the player's own car, l = the AI cars (only from the host whose browser drives them, numbers 101 up to
// 100 + bots). One message may carry both (the game joins them when they go through the room: each room message is billed).
// The cleaned message to pass on, or null when it is not a good report.
const okPose = p => Array.isArray(p) && p.length <= 16 && p.every(Number.isFinite);
export const cleanPose = (m, id, host, bots) => {
  const out = { t: 'pose', id };
  if (m.p !== undefined) { if (!okPose(m.p)) return null; out.p = m.p; }
  if (m.l !== undefined) { if (!host || !Array.isArray(m.l) || m.l.length > 10 || !m.l.every(e => Array.isArray(e) && Number.isInteger(e[0]) && e[0] > 100 && e[0] <= 100 + bots && okPose(e[1]))) return null; out.l = m.l; }
  return out.p || out.l ? out : null;
};
export const QUIET = new Set(['ping', 'pose', 'bots', 'sig', 'ready', 'finish', 'retire', 'best']); // messages that do not show a player is there
export const idleFor = R => (R.state !== 'race' ? (R.sched ? 0 : IDLE.lobby) : R.over ? IDLE.after : IDLE.race); // a scheduled race's lobby waits for its time, however long
export const QUICK = ['Ready', 'Good luck', 'Starting soon', 'Wait for me', 'Good race', 'One more?'];
// How hard a private room's AI cars drive: the host chooses (the levels of the game's "Opponents' level").
export const AI_LEVELS = ['easy', 'normal', 'hard', 'pro'], AI_LEVEL = 'normal';
// What else the host sets in the lobby, for everyone in the room:
//   drive    the driving level every player must use (DRIVES); 'free' = each player's own
//   reset    whether the "back on the road" button is allowed
//   contact  whether cars can touch
//   wait     how the race starts after the warm-up (WAITS)
// A race begins with a warm-up: every player's game loads the circuit and says when it is ready. With wait 'auto' the
// warm-up ends when every player still connected is ready, or after WARM_MS at the latest; with 'host' it ends only
// when the host says go (the host may say go in 'auto' too). The lights go out LEAD_MS after the warm-up ends.
export const DRIVES = ['free', 'beginner', 'standard', 'pro'], WAITS = ['auto', 'host'], WARM_MS = 30000, LEAD_MS = 12000; // 12 s: the starting grid cards (about 6 s), then the grid and the lights (6 s)
// More of the host's rules (setupMore below):
//   contact     'on' | 'lap1' (no contact on the opening lap) | 'off'. Old pages send true / false; they are told
//               contact as true / false (true unless 'off') and new pages read contactMode for the string
//   line        the racing line: 'free' (each driver's own choice) | 'off' (off for everyone)
//   grid        'random' (drawn, AI cars mixed in) | 'best' (players by their best lap on this circuit, fastest first, then
//               players with no lap in a drawn order, then the AI cars) | 'reverse' (the 'best' grid turned round)
//   seats       how many players the room takes, SEATS_MIN..SEATS_MAX; lowering it removes nobody
//   password    a private room only (making it open clears it), up to PW_MAX letters, '' = none. Never sent to anyone:
//               rooms say locked: true / false. Joining a locked room needs ?pw=; a player coming back to a seat does not
//   spectators  whether people may join to watch (those watching already stay)
export const CONTACTS = ['on', 'lap1', 'off'], LINES = ['free', 'off'], GRIDS = ['random', 'reverse', 'best'], SEATS_MIN = 2, SEATS_MAX = 14, PW_MAX = 20, BEST_MIN = 20000, BEST_MAX = 900000;
export const KICK_CODE = 4003, KICK_WHY = 'The host removed you from this room.', PW_CODE = 4006, PW_NEED = 'This room needs a password.', PW_WRONG = 'That password is wrong.', NO_WATCH = 'This room does not take spectators.';
export const cleanContact = v => (v === true ? 'on' : v === false ? 'off' : CONTACTS.includes(v) ? v : null);
// a room as kept, with every rule it may not have had (a room made by an older version of the server)
export function fillRoom(R) {
  R.contact = cleanContact(R.contact) || 'on';
  if (!LINES.includes(R.line)) R.line = 'free';
  if (!GRIDS.includes(R.grid)) R.grid = 'random';
  if (!(Number.isInteger(R.seats) && R.seats >= SEATS_MIN && R.seats <= SEATS_MAX)) R.seats = SEATS_MAX;
  if (typeof R.password !== 'string' || R.open) R.password = '';
  if (typeof R.spectators !== 'boolean') R.spectators = true;
  if (!Array.isArray(R.kicked)) R.kicked = [];
  return R;
}
// the newer rules of a host's 'setup' (after open has been applied): contact, line, grid, seats, password, spectators
export function setupMore(R, m) {
  const c = cleanContact(m.contact); if (c) R.contact = c;
  if (LINES.includes(m.line)) R.line = m.line;
  if (GRIDS.includes(m.grid)) R.grid = m.grid;
  if (Number.isInteger(m.seats) && m.seats >= SEATS_MIN && m.seats <= SEATS_MAX) R.seats = m.seats;
  if (R.open) R.password = '';
  else if (typeof m.password === 'string' && m.password.trim().length <= PW_MAX) R.password = m.password.trim();
  if (typeof m.spectators === 'boolean') R.spectators = m.spectators;
}
// what the room says of its newer rules, in 'room' and 'hello' (never the password)
export const moreInfo = R => ({ contact: R.contact !== 'off', contactMode: R.contact, line: R.line, grid: R.grid, seats: R.seats, locked: !!R.password, spectators: R.spectators });
// one player as the room shows them: best = their best lap on this circuit in ms (0 = none); ready = ready in the lobby
export const playerRow = (R, p) => ({ id: p.id, name: p.name, team: p.team, paint: p.paint || '', best: p.best || 0, ready: R.state === 'lobby' && !!p.lobbyReady });
// a player's best lap as told in { t: 'best', circuit, ms }, or 0 when it is not one to keep
export const cleanBest = (R, m) => (Number.isInteger(m.ms) && m.ms >= BEST_MIN && m.ms <= BEST_MAX && m.circuit === R.circuit ? m.ms : 0);
// A room holds 14 cars in all: AI cars only fill the seats players leave empty. 14 players plus 10 AI cars made the host's
// browser (which drives the AI cars) stutter on slow computers (tools/mp/full-room.mjs, 13 Dec 2026).
export const CARS_MAX = 14;
// the grid for a start: seats = the players in the order they joined, bots = how many AI cars asked for (numbers 101 up)
export function makeGrid(how, seats, bots) {
  bots = Math.max(0, Math.min(bots, CARS_MAX - seats.length));
  const draw = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const ai = []; for (let k = 1; k <= bots; k++) ai.push(100 + k);
  if (how !== 'best' && how !== 'reverse') return draw([...seats.map(p => p.id), ...ai]);
  const g = [...seats.filter(p => p.best > 0).sort((a, b) => a.best - b.best).map(p => p.id), ...draw(seats.filter(p => !(p.best > 0)).map(p => p.id)), ...ai];
  return how === 'reverse' ? g.reverse() : g;
}

// Rude words (English, and Hindi written in English letters): whole words only, any letter case.
const RUDE = new RegExp('\\b(?:' + ('fuck fucks fucked fucker fuckers fucking fuckin fck fuk motherfucker motherfuckers mofo stfu shit shits shitty bullshit bitch bitches asshole assholes arsehole bastard bastards dick dicks dickhead cock cocks cunt cunts pussy slut sluts whore whores wanker twat prick porn boobs tits rape rapist kys ' +
  'nigger niggers nigga niggas faggot faggots fag fags retard retards retarded chink paki tranny kike spic ' +
  'madarchod maderchod madarchot madarjaat bhenchod behenchod behnchod banchod bhnchd bsdk bhosdike bhosdiwale bhosdiwala bhosadike bhosdi bhosda bkl mkc tmkc mkb chutiya chutiye chutia chutiyapa chut choot chod chodu chodna gaand gandu gaandu lund lawda lawde loda lodu lavde lavda randi randwa harami haramzada haramzade haramkhor kutiya jhant jhantu bhadwa bhadwe bhadva').split(' ').join('|') + ')\\b', 'gi');
// a typed chat message as it is passed on (rude words as asterisks), or '' if it is refused (empty, or it carries a link)
export function cleanChat(s) {
  const t = String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
  if (!t || /https?:|www\.|\b[\w-]+\.(com|net|org|io|gg|ru|xyz|ly|me|co|app|dev|tv|cc|link|info)\b/i.test(t)) return '';
  return t.replace(RUDE, w => '*'.repeat(w.length));
}
// one open room as the list shows it. players = [{ name, team }]; seats = their teams
export const listRow = (code, R, players, hostName) => ({ code, circuit: R.circuit, laps: R.laps, state: R.state, host: hostName, players: players.length, seats: players.map(p => p.team), of: R.seats || 8, sched: R.sched || 0 });
// the list in the order it is shown: rooms that are waiting first, the fullest first
export const listOrder = rows => rows.sort((a, b) => (a.state === 'lobby' ? 0 : 1) - (b.state === 'lobby' ? 0 : 1) || b.seats.length - a.seats.length || (a.code < b.code ? -1 : 1));

// How a board lap was driven, sent with the lap (POST /api/lap info) and shown on the leaderboard: input (keys, pad, touch),
// the driving level's preset, rear- or all-wheel drive, and the three sector times. Anything not understood is left out;
// sectors are kept only when they add up to the lap. Returns null when nothing is left.
export function cleanLapInfo(x, time) {
  if (!x || typeof x !== 'object') return null;
  const o = {};
  if (['keys', 'pad', 'touch'].includes(x.ctl)) o.ctl = x.ctl;
  if (['beginner', 'standard', 'pro', 'custom'].includes(x.lvl)) o.lvl = x.lvl;
  if (x.drv === 'awd' || x.drv === 'rwd') o.drv = x.drv;
  if (Array.isArray(x.s) && x.s.length === 3 && x.s.every(v => typeof v === 'number' && v > 1 && v < 3600)) {
    const s = x.s.map(v => Math.round(v * 1000) / 1000); if (Math.abs(s[0] + s[1] + s[2] - time) < 0.05) o.s = s;
  }
  return Object.keys(o).length ? o : null;
}

// Scheduled open races: one every SCHED_MS, at the same moment for everyone in the world (whole multiples of SCHED_MS
// since 1 Jan 1970 UTC), on a circuit that changes each time, SCHED_LAPS laps. Nobody hosts one: the room for a race is
// made by the first player who asks for it (?sched=<start, ms>&k=<which room of that race>), nobody can change its
// circuit, laps or rules, and it starts by itself at its time, with the usual warm-up. Open rooms have no AI cars, so a
// race with fewer than SCHED_MIN players at its time does not start: its players are told { t: 'moved', at: the next
// race } and the room closes with MOVED_CODE, and their game takes them to the next one. A room holds 14 players; when
// it is full the game asks for the next room of the same race (k + 1), up to SCHED_ROOMS. A race that has started takes
// nobody new (LATE_CODE): the game asks for the next race instead.
// The code of a scheduled race's room starts with O, a letter the codes drawn for other rooms never use.
export const SCHED_MS = 10 * 60000, SCHED_LAPS = 3, SCHED_MIN = 2, SCHED_ROOMS = 8, MOVED_CODE = 4008, FULL_CODE = 4009, LATE_CODE = 4010;
export const SCHED_CIRCUITS = ['monza', 'oval', 'spa', 'trioval', 'silverstone', 'paperclip', 'suzuka', 'eight', 'interlagos', 'monaco'];
// ms: the time between races; only the checks give another (SCHED_TEST_MS on a server of this computer, ?schedms= in the game)
export const schedNext = (now, ms = SCHED_MS) => Math.floor(now / ms) * ms + ms;
export const schedCircuit = (at, ms = SCHED_MS) => SCHED_CIRCUITS[Math.round(at / ms) % SCHED_CIRCUITS.length];
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const schedCode = (at, k, ms = SCHED_MS) => { let n = (Math.round(at / ms) * SCHED_ROOMS + k) % 13824, c = 'O'; for (let i = 0; i < 3; i++) { c += CODE_LETTERS[n % 24]; n = Math.floor(n / 24); } return c; };
// a race a player may ask for: one that has not started yet and is at most one race ahead (with a minute for a clock that is off)
export const schedOk = (at, k, now, ms = SCHED_MS) => Number.isInteger(at) && at % ms === 0 && at > now && at <= now + ms + 60000 && Number.isInteger(k) && k >= 0 && k < SCHED_ROOMS;
export const SCHED_GONE = 'That race has started. Join the next one.', SCHED_FULL = 'That race is full.', SCHED_ALONE = 'Nobody else joined that race, so you have been moved to the next one.';
