// The landing page and the menus behind it, as still pictures in place of the 3D garage: a pit garage at night in five
// layers (the track through the door, the garage, the tool chest, the tyre rack, the car), made by Gemini and cut by
// tools/menu/hero.py into public/menu/landing-<name>.webp. Nearer layers move further with the pointer, which reads as
// depth. About 360 KB, against a 3D garage that needed the whole game first.
import PIC from './landing.json';

const [FW, FH] = PIC.frame;
const AT = 0.75; // a window narrower than the picture looks in towards the right, where the car is (the menu sits over the dark left)
const SPARE = 1.05; // drawn a little larger than the window, so the edges never show when it moves
export function makeLanding(el) {
  const frame = el.querySelector('.lFrame');
  const layers = PIC.layers.map(({ name, box: [x, y, w, h], depth }) => {
    const img = new Image(); img.alt = ''; img.decoding = 'async'; img.src = `/menu/landing-${name}.webp`;
    Object.assign(img.style, { left: x / FW * 100 + '%', top: y / FH * 100 + '%', width: w / FW * 100 + '%', height: h / FH * 100 + '%' });
    frame.append(img); return { img, depth };
  });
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
    const W = frame.offsetWidth;
    for (const { img, depth } of layers) img.style.transform = `translate(${(-x * W * depth).toFixed(2)}px, ${(-y * W * depth * 0.6).toFixed(2)}px)`;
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
