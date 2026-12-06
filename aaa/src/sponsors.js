// The names on the boards round every circuit: the advert walls beside the road, the boards behind the barriers on the
// outside of corners, and the bridges over the straights. This list is the only place they are written.
//
// TO CHANGE A SPONSOR: edit the list, then build and deploy. One line per sponsor:
//   text   the big line. Short reads best at speed: about 12 letters.
//   small  (optional) a second, smaller line under it: what the sponsor does.
//   bg     the board's colour.         fg  the letters' colour. Pick two that are far apart in brightness.
//   share  how many boards it gets next to the others: a 3 gets three times as many as a 1.
// The order matters for the bridges only: the first three in the list get a bridge each.
export const SPONSORS = [
  { text: 'REFFLUX.DEV', small: 'COMPANY DATA API', bg: '#5c3226', fg: '#f7f3ea', share: 3 },
  { text: 'ENGG.SPACE', small: 'SOFTWARE ENGINEER JOBS', bg: '#0e0f12', fg: '#ffffff', share: 3 },
  { text: 'BROWSER GP', bg: '#c1121f', fg: '#ffffff', share: 2 },
  { text: 'HONKPOP', bg: '#0f8a4b', fg: '#ffffff', share: 1 },
  // made-up names that fill the rest of the boards; take them out as real sponsors come in
  { text: 'VORTEX OIL', bg: '#0b3d91', fg: '#ffd21a', share: 1 },
  { text: 'NOVA TYRES', bg: '#15171a', fg: '#f4f1ec', share: 1 },
  { text: 'POLAR AIR', bg: '#e9eef2', fg: '#0d2a66', share: 1 },
];

// The boards in the order they stand along a wall: each sponsor as many times as its share, spread out so that the
// same name does not stand twice in a row (each next board goes to whoever is furthest behind their share).
export function boardOrder(list = SPONSORS) {
  const n = list.reduce((a, s) => a + Math.max(1, s.share | 0), 0), got = list.map(() => 0), out = [];
  for (let k = 1; k <= n; k++) {
    let best = -1, lag = -1e9;
    list.forEach((s, i) => { if (out[out.length - 1] === s && list.length > 1) return; const d = Math.max(1, s.share | 0) * k / n - got[i]; if (d > lag) { lag = d; best = i; } });
    got[best]++; out.push(list[best]);
  }
  return out;
}

// One board's words, centred on (cx, cy): the name, and under it the small line if there is one. size = the height in
// pixels a name alone would be drawn at; maxW = the widest the words may be.
const FONT = 'Helvetica, Arial, sans-serif';
export function boardWords(x, s, cx, cy, size, maxW) {
  x.fillStyle = s.fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (!s.small) { x.font = `italic 800 ${size}px ${FONT}`; x.fillText(s.text, cx, cy + size * 0.05, maxW); return; }
  x.font = `italic 800 ${Math.round(size * 0.8)}px ${FONT}`; x.fillText(s.text, cx, cy - size * 0.14, maxW);
  x.font = `700 ${Math.round(size * 0.27)}px ${FONT}`; x.fillText(s.small, cx, cy + size * 0.42, maxW);
}
