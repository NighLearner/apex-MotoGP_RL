// The landing page and the menus behind it, as still pictures in place of the 3D garage: a pit garage at night (Gemini,
// public/menu/landing.webp) and its car cut out on its own (public/menu/landing-car.webp), both made by tools/menu/hero.py.
// The two move a little apart with the pointer (the car more than the garage), which reads as depth. About 210 KB,
// against a 3D garage that needed the whole game first.
import BOX from './landing.json';

const [FW, FH] = BOX.frame, [CX, CY, CW, CH] = BOX.car;
const AT = 0.75; // a window narrower than the picture looks in towards the right, where the car is (the menu sits over the dark left)
const SPARE = 1.04; // drawn a little larger than the window, so the edges never show when it moves
export function makeLanding(el) {
  const frame = el.querySelector('.lFrame'), bg = el.querySelector('.lBg'), car = el.querySelector('.lCar');
  Object.assign(car.style, { left: CX / FW * 100 + '%', top: CY / FH * 100 + '%', width: CW / FW * 100 + '%', height: CH / FH * 100 + '%' });
  let on = false, tx = 0, ty = 0, x = 0, y = 0, raf = 0, last = 0, idle = 0;
  const fit = () => {
    const iw = innerWidth, ih = innerHeight, W = Math.max(iw, ih * FW / FH) * SPARE, H = W * FH / FW;
    const wide = iw >= ih * FW / FH; // a window as wide as the picture shows all of it across
    Object.assign(frame.style, { width: W + 'px', height: H + 'px', left: -(W - iw) * (wide ? 0.5 : AT) + 'px', top: (ih - H) / 2 + 'px' });
  };
  const step = now => {
    raf = on ? requestAnimationFrame(step) : 0; const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (now - idle > 4000) { tx = Math.sin(now / 5200) * 0.5; ty = Math.sin(now / 7100) * 0.3; } // no pointer lately (a phone, a pad): a slow drift
    x += (tx - x) * Math.min(1, dt * 3); y += (ty - y) * Math.min(1, dt * 3);
    const W = frame.offsetWidth, H = frame.offsetHeight;
    bg.style.transform = `translate(${(-x * W * 0.012).toFixed(2)}px, ${(-y * H * 0.012).toFixed(2)}px)`;
    car.style.transform = `translate(${(-x * W * 0.016).toFixed(2)}px, ${(-y * H * 0.015).toFixed(2)}px)`; // a few pixels further than the garage: more would show the cut's edges
  };
  addEventListener('pointermove', e => { if (!on || e.pointerType === 'touch') return; idle = performance.now(); tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1; });
  addEventListener('resize', () => { if (on) fit(); });
  return {
    get on() { return on; },
    set(show) {
      if (show === on) return; on = show; el.classList.toggle('hidden', !on);
      if (on) { fit(); last = 0; if (!raf) raf = requestAnimationFrame(step); }
    },
  };
}
