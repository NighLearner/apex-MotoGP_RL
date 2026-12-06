// The names on the boards round every circuit: the advert walls beside the road, the boards behind the barriers on the
// outside of corners, and the bridges over the straights. This list is the only place they are written.
//
// TO CHANGE A SPONSOR: edit the list, then build and deploy. One line per sponsor:
//   text   the big line. Short reads best at speed: about 12 letters.
//   small  (optional) a second, smaller line under it: what the sponsor does.
//   bg     the board's colour.         fg  the letters' colour. Pick two that are far apart in brightness.
//   logo   (optional) a picture in public/sponsors/, drawn left of the name: an .svg with a width and height, or a .png
//          with a see-through background. tint: true draws it in the letters' colour (for a one-colour mark on a dark board).
//   share  how many boards it gets next to the others: a 3 gets three times as many as a 1.
// The order matters for the bridges only: the first three in the list get a bridge each.
export const SPONSORS = [
  { text: 'REFFLUX.DEV', small: 'COMPANY DATA API', bg: '#201a1a', fg: '#faf9f5', logo: 'refflux.svg', tint: true, share: 3 },
  { text: 'ENGG.SPACE', small: 'SOFTWARE ENGINEER JOBS', bg: '#005d53', fg: '#ffffff', logo: 'engg-space.svg', tint: true, share: 3 },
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

// The logos, fetched once before the first circuit is built (boards are drawn in one go and cannot wait for a picture).
// A logo that does not arrive is left out: the board then has its words only.
let art = null;
export const loadSponsorArt = () => art || (art = Promise.all(SPONSORS.filter(s => s.logo).map(s => new Promise(done => {
  const im = new Image(); im.onload = () => { s.img = s.tint ? tinted(im, s.fg) : im; s.ratio = im.naturalWidth / im.naturalHeight || 1; done(); }; im.onerror = () => done(); im.src = '/sponsors/' + s.logo;
}))));
function tinted(im, colour) { // the picture's shape, filled with one colour
  const c = document.createElement('canvas'), k = 512 / Math.max(im.naturalWidth, im.naturalHeight, 1); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
  const x = c.getContext('2d'); x.drawImage(im, 0, 0, c.width, c.height); x.globalCompositeOperation = 'source-in'; x.fillStyle = colour; x.fillRect(0, 0, c.width, c.height); return c;
}

// One board's logo and words, centred together on (cx, cy): the logo if there is one, then the name, and under the name
// the small line if there is one. size = the height in pixels a name alone would be drawn at; maxW = the widest the lot may be.
const FONT = 'Helvetica, Arial, sans-serif';
export function boardWords(x, s, cx, cy, size, maxW) {
  const big = `italic 800 ${Math.round(size * (s.small ? 0.8 : 1))}px ${FONT}`, little = `700 ${Math.round(size * 0.27)}px ${FONT}`;
  const lh = s.img ? size * (s.small ? 1.18 : 1.0) : 0, lw = lh * (s.ratio || 1), gap = s.img ? size * 0.3 : 0, room = maxW - lw - gap;
  x.font = big; let tw = x.measureText(s.text).width; if (s.small) { x.font = little; tw = Math.max(tw, x.measureText(s.small).width); } tw = Math.min(tw, room);
  const x0 = cx - (lw + gap + tw) / 2, tx = x0 + lw + gap + tw / 2;
  if (s.img) x.drawImage(s.img, x0, cy - lh / 2 + (s.small ? size * 0.06 : 0), lw, lh);
  x.fillStyle = s.fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (!s.small) { x.font = big; x.fillText(s.text, tx, cy + size * 0.05, room); return; }
  x.font = big; x.fillText(s.text, tx, cy - size * 0.14, room); x.font = little; x.fillText(s.small, tx, cy + size * 0.42, room);
}
