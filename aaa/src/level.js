// The player's level and points, worked out from the record the game already keeps (src/record.js): nothing new is
// stored, so every player's level counts what they have driven so far.
const WORTH = { laps: 10, clean: 15, races: 100, podiums: 150, wins: 300, rooms: 120 }; // points for each; a kilometre driven is worth 2
const STEP = n => 400 + 150 * (n - 1); // points to go from level n to the next

export function levelOf(rec) {
  let points = Math.round(((rec && rec.m) || 0) / 1000) * 2;
  for (const k in WORTH) points += ((rec && rec[k]) || 0) * WORTH[k];
  let level = 1, left = points;
  while (left >= STEP(level) && level < 999) { left -= STEP(level); level++; }
  return { points, level, into: left, need: STEP(level) };
}
