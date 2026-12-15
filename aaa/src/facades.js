// The wall pictures of the real buildings (realscene.js): one small tile each, repeated over every wall, one tile = one bay
// wide (BAY metres) and one floor high (FLOOR metres). They are drawn here, so nothing is downloaded. The tiles are light
// and nearly grey: each building's own colour is multiplied over them, so one tile serves every colour of house.
import * as THREE from 'three';

export const BAY = 3.6, FLOOR = 3.2;
const N = 256;

const noise = (g, s, a) => { // a little grain on the plaster, so a big wall is not one flat colour
  const im = g.getImageData(0, 0, N, N), d = im.data; let seed = s;
  for (let i = 0; i < d.length; i += 4) { seed = (seed * 16807) % 2147483647; const v = ((seed / 2147483647) - 0.5) * a; d[i] += v; d[i + 1] += v; d[i + 2] += v; }
  g.putImageData(im, 0, 0);
};
const tile = draw => {
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); draw(g);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
};
const glass = (g, x, y, w, h) => { const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#5d7486'); gr.addColorStop(0.55, '#2e3b46'); gr.addColorStop(1, '#222c35'); g.fillStyle = gr; g.fillRect(x, y, w, h); };

let cache = null;
export function facadeMaps() {
  if (cache) return cache;
  cache = {
    // plaster, a window with a sill and shutters, a darker line at the floor
    med: tile(g => {
      g.fillStyle = '#efebe3'; g.fillRect(0, 0, N, N); noise(g, 11, 10);
      g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, N - 6, N, 6);
      g.fillStyle = '#9aa391'; g.fillRect(34, 62, 30, 112); g.fillRect(192, 62, 30, 112);            // shutters
      g.fillStyle = 'rgba(0,0,0,0.18)'; for (let y = 70; y < 170; y += 9) { g.fillRect(34, y, 30, 2); g.fillRect(192, y, 30, 2); }
      g.fillStyle = '#f7f5f0'; g.fillRect(68, 54, 120, 128);                                         // frame
      glass(g, 76, 62, 104, 112);
      g.fillStyle = '#f7f5f0'; g.fillRect(126, 62, 4, 112); g.fillRect(76, 112, 104, 4);             // mullions
      g.fillStyle = '#cfc9bd'; g.fillRect(62, 182, 132, 8); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(62, 190, 132, 3); // sill
    }),
    // a curtain wall: bands of glass between the floors
    modern: tile(g => {
      g.fillStyle = '#c9ced2'; g.fillRect(0, 0, N, N); noise(g, 23, 6);
      glass(g, 10, 34, N - 20, 150);
      g.fillStyle = '#c9ced2'; g.fillRect(N / 2 - 3, 34, 6, 150);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.moveTo(10, 184); g.lineTo(90, 34); g.lineTo(120, 34); g.lineTo(40, 184); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, N - 8, N, 8);
    }),
    // sheds and workshops: ribbed sheet walls with a band of windows high up
    ind: tile(g => {
      g.fillStyle = '#d8d8d3'; g.fillRect(0, 0, N, N); noise(g, 37, 8);
      g.fillStyle = 'rgba(0,0,0,0.09)'; for (let x = 0; x < N; x += 16) g.fillRect(x, 0, 6, N);
      g.fillStyle = '#4c565e'; g.fillRect(0, 40, N, 44); g.fillStyle = '#d8d8d3'; for (let x = 0; x < N; x += 64) g.fillRect(x, 40, 4, 44);
      g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(0, N - 8, N, 8);
    }),
  };
  return cache;
}
