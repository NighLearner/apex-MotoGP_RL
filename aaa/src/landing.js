// The landing page and the menus behind it, as still pictures in place of the 3D garage: the garage taken from the game
// (public/menu/landing.webp) and the player's car on its own over it (public/menu/cars/<team>.webp), both made by
// tools/menu/stills.mjs + layers.py from the game's own frame. The two move a little apart with the pointer (the car
// more than the garage), which reads as depth. About 115 KB, against a 3D garage that needed the whole game first.
import BOX from './landing.json';

const [FW, FH] = BOX.frame, AT = 0.08; // the picture's shape (2.4 : 1) and where a narrower window looks into it, as the 3D garage did (studio.js GARAGE_AT)
const SPARE = 1.04; // drawn a little larger than the window, so the edges never show when it moves
export function makeLanding(el) {
  const frame = el.querySelector('.lFrame'), bg = el.querySelector('.lBg'), car = el.querySelector('.lCar');
  let on = false, team = '', tx = 0, ty = 0, x = 0, y = 0, raf = 0, last = 0, idle = 0;
  const fit = () => {
    const iw = innerWidth, ih = innerHeight, W = Math.max(iw, ih * FW / FH) * SPARE, H = W * FH / FW;
    const wide = iw >= ih * FW / FH; // a window as wide as the picture shows all of it; a narrower one looks in near the left, as the 3D garage did
    Object.assign(frame.style, { width: W + 'px', height: H + 'px', left: -(W - iw) * (wide ? 0.5 : AT) + 'px', top: (ih - H) / 2 + 'px' });
  };
  const step = now => {
    raf = on ? requestAnimationFrame(step) : 0; const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (now - idle > 4000) { tx = Math.sin(now / 5200) * 0.5; ty = Math.sin(now / 7100) * 0.3; } // no pointer lately (a phone, a pad): a slow drift
    x += (tx - x) * Math.min(1, dt * 3); y += (ty - y) * Math.min(1, dt * 3);
    const W = frame.offsetWidth, H = frame.offsetHeight;
    bg.style.transform = `translate(${(-x * W * 0.012).toFixed(2)}px, ${(-y * H * 0.012).toFixed(2)}px)`;
    car.style.transform = `translate(${(-x * W * 0.017).toFixed(2)}px, ${(-y * H * 0.015).toFixed(2)}px)`; // the car a few pixels further: it stands in front of the garage, its shadow is in the garage picture
  };
  addEventListener('pointermove', e => { if (!on || e.pointerType === 'touch') return; idle = performance.now(); tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1; });
  addEventListener('resize', () => { if (on) fit(); });
  return {
    get on() { return on; },
    // show it with the given team's car, or hide it
    set(show, teamId) {
      if (show && teamId !== team && BOX[teamId]) { team = teamId; const [bx, by, bw, bh] = BOX[teamId]; car.src = `/menu/cars/${teamId}.webp`; Object.assign(car.style, { left: bx / FW * 100 + '%', top: by / FH * 100 + '%', width: bw / FW * 100 + '%', height: bh / FH * 100 + '%' }); }
      if (show === on) return; on = show; el.classList.toggle('hidden', !on);
      if (on) { fit(); last = 0; if (!raf) raf = requestAnimationFrame(step); }
    },
  };
}
