"""Record 4 ~6-second simulations in AAA-physics-core for key/action inputs.

Cases:
  1. 01_forward_only.mp4       -> action [ 0.0,  1.0, -1.0] (W / ArrowUp)
  2. 02_right_and_forward.mp4  -> action [ 1.0,  1.0, -1.0] (D + W / ArrowRight + ArrowUp)
  3. 03_left_and_forward.mp4   -> action [-1.0,  1.0, -1.0] (A + W / ArrowLeft + ArrowUp)
  4. 04_reverse.mp4            -> action [ 0.0, -1.0,  1.0] (S / ArrowDown -> Reverse)
"""

from __future__ import annotations

import argparse
from pathlib import Path

import cv2
import numpy as np
from playwright.sync_api import sync_playwright

OUT_DIR = Path(__file__).resolve().parent
WIDTH, HEIGHT = 960, 540
TICKS_PER_FRAME = 2
DT_PER_FRAME = TICKS_PER_FRAME * 8 * 0.002  # 0.032 s/frame
FPS = 1.0 / DT_PER_FRAME  # 31.25 fps
NUM_FRAMES = 188  # 188 * 0.032 s = 6.016 s

SCENARIOS = [
    ("01_forward_only", "Forward only (W / Up) | action=[0, 1, -1]", [0.0, 1.0, -1.0]),
    ("02_right_and_forward", "Right + Forward (D + W) | action=[1, 1, -1]", [1.0, 1.0, -1.0]),
    ("03_left_and_forward", "Left + Forward (A + W) | action=[-1, 1, -1]", [-1.0, 1.0, -1.0]),
    ("04_reverse", "Reverse key (S / Down) | action=[0, -1, 1]", [0.0, -1.0, 1.0]),
]

STEP_AND_HUD_JS = """([action, ticks]) => {
  const res = window.step(action, ticks);
  const a = window.__apx;
  const car = a.car;
  const T = a.S.T;
  const sp = Math.hypot(car.vx, car.vy);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const fmtLap = (t) => {
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3);
  };
  document.getElementById('speed').firstElementChild.textContent = Math.round(sp * 3.6);
  document.getElementById('rpmT').textContent = Math.round((car.rpmReal || 0) / 10) * 10;
  const f = clamp((car.rpm - 4000) / 8500, 0, 1);
  document.getElementById('revs').firstElementChild.style.width = (f * 100) + '%';
  document.getElementById('revs').classList.toggle('hot', car.rpm > 11300);
  document.getElementById('gear').textContent = String(car.gear < 0 ? 'R' : car.gear === 0 ? 'N' : car.gear);
  document.getElementById('brkBar').style.width = (clamp(car.brk || 0, 0, 1) * 100).toFixed(0) + '%';
  document.getElementById('thrBar').style.width = (clamp(car.thr || 0, 0, 1) * 100).toFixed(0) + '%';
  document.getElementById('simCoords').textContent = `s=${car.s.toFixed(1)}m  d=${car.d.toFixed(2)}m  off=${car.grassWheels}`;
  document.getElementById('lapT').textContent = fmtLap(res.info.race_t || 0);
  const m = a.S.map.at(car.x, car.z);
  const deg = car.h * 180 / Math.PI;
  document.getElementById('miniCar').setAttribute(
    'transform',
    `translate(${m[0].toFixed(2)} ${m[1].toFixed(2)}) rotate(${(180 - deg).toFixed(1)})`
  );
  res.info.gear = car.gear;
  return res;
}"""


def run_all(url: str) -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--enable-webgl",
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
            ],
        )
        context = browser.new_context(viewport={"width": WIDTH, "height": HEIGHT})
        page = context.new_page()
        page.goto(url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function("() => typeof window.reset === 'function' && typeof window.step === 'function'")

        fourcc = cv2.VideoWriter_fourcc(*"mp4v")

        for slug, label, action in SCENARIOS:
            out_path = OUT_DIR / f"{slug}.mp4"
            writer = cv2.VideoWriter(str(out_path), fourcc, FPS, (WIDTH, HEIGHT))
            if not writer.isOpened():
                raise RuntimeError(f"Failed to open VideoWriter for {out_path}")

            page.evaluate("() => window.reset(0, { easy_grass: false, racing_line: true })")
            last_info = {}
            for frame_idx in range(NUM_FRAMES):
                res = page.evaluate(STEP_AND_HUD_JS, [action, TICKS_PER_FRAME])
                last_info = res["info"]

                png_bytes = page.screenshot(type="png")
                img_arr = np.frombuffer(png_bytes, dtype=np.uint8)
                frame = cv2.imdecode(img_arr, cv2.IMREAD_COLOR)

                # Clean corner label showing scenario + live RL telemetry
                cv2.rectangle(frame, (12, 12), (485, 64), (13, 17, 23), -1)
                cv2.rectangle(frame, (12, 12), (485, 64), (48, 54, 61), 1)
                cv2.putText(frame, label, (20, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (248, 250, 252), 1, cv2.LINE_AA)
                tele = (
                    f"t={last_info['race_t']:.2f}s  vx={last_info['vx']:.1f}m/s ({last_info['vx']*3.6:.0f} km/h)"
                    f"  gear={last_info['gear']}  s={last_info['s']:.1f}m  d={last_info['d']:.2f}m"
                )
                cv2.putText(frame, tele, (20, 54), cv2.FONT_HERSHEY_SIMPLEX, 0.44, (56, 189, 248), 1, cv2.LINE_AA)
                writer.write(frame)

            writer.release()
            print(
                f"{slug}.mp4: frames={NUM_FRAMES}, sim_t={last_info['race_t']:.2f}s, "
                f"gear={last_info['gear']}, vx={last_info['vx']:.2f} m/s, "
                f"s={last_info['s']:.2f} m, d={last_info['d']:.2f} m"
            )

        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:5392/?circuit=monza")
    args = parser.parse_args()
    run_all(args.url)
