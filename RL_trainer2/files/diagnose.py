"""Pre-flight probe: run BEFORE training to confirm the car responds to commands.

It drives the real game with a few scripted actions and prints speed, progress, reward terms and
the step at which the episode ends. This answers three questions in about a minute:
  1. Does the car move at all with full throttle?            (probe 2 / probe 4)
  2. What does an untrained policy's mean action do?          (probe 1: both pedals at mid-range)
  3. Why do episodes end after ~76 steps?                    (printed termination step + last info)
"""

from __future__ import annotations

import argparse

import numpy as np

from browser_env import BrowserGPEnv


def run_probe(env: BrowserGPEnv, name: str, action: list[float], steps: int, every: int) -> None:
    print(f"\n=== {name} | mode={env.action_mode} | action={action} ===")
    obs, info = env.reset(seed=0)
    act = np.asarray(action, dtype=np.float32)
    total, max_speed, end_step = 0.0, 0.0, None
    last: dict = {}
    for t in range(1, steps + 1):
        obs, r, term, trunc, last = env.step(act)
        total += r
        max_speed = max(max_speed, float(last.get("speed", 0.0)))
        if t == 1:
            print(f"info keys: {sorted(k for k in last.keys() if k != 'reward_terms')}")
        if t % every == 0 or term or trunc:
            terms = {k: round(v, 3) for k, v in last.get("reward_terms", {}).items() if abs(v) > 1e-9}
            print(
                f"t={t:4d} speed={float(last.get('speed', 0.0)) * 3.6:6.1f} km/h vx={float(last.get('vx', 0.0)):6.2f} "
                f"ds={float(last.get('ds', 0.0)):6.3f} d={float(last.get('d', 0.0)):+6.2f} "
                f"off={bool(last.get('off_track', False))} hit={float(last.get('hit', 0.0)):.2f} "
                f"r={r:+.3f} terms={terms}"
            )
        if term or trunc:
            end_step = t
            print(f"-> episode ended at step {t} ({'terminated' if term else 'truncated'}), "
                  f"~{t * env.frame_skip * 0.016:.1f} s of sim time")
            break
    print(f"[{name}] total_reward={total:.2f} max_speed={max_speed * 3.6:.1f} km/h "
          f"total_dist={float(last.get('total_dist', 0.0)):.1f} m ended_at={end_step}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Probe the game with scripted actions before training.")
    parser.add_argument("--url", type=str, default=None)
    parser.add_argument("--config", type=str, default=None)
    parser.add_argument("--steps", type=int, default=300)
    parser.add_argument("--every", type=int, default=20)
    args = parser.parse_args()

    # Raw 3-dim probes talk to window.step() directly, whatever action_mode the config says.
    raw = BrowserGPEnv(url=args.url, config_path=args.config, action_mode="raw3")
    try:
        # Mean of an untrained tanh policy ~ 0 -> both pedals ~50%. This is what the old setup did.
        run_probe(raw, "1. both pedals mid-range (old untrained-policy behaviour)", [0.0, 0.0, 0.0], args.steps, args.every)
        # Throttle fully on (signed encoding: +1 = 100%), brake fully off (-1 = 0%).
        run_probe(raw, "2. full throttle, no brake (signed encoding)", [0.0, 1.0, -1.0], args.steps, args.every)
        run_probe(raw, "3. throttle + gentle right steer", [0.3, 1.0, -1.0], args.steps, args.every)
    finally:
        raw.close()

    mapped = BrowserGPEnv(url=args.url, config_path=args.config, action_mode="steer_accel")
    try:
        run_probe(mapped, "4. steer_accel: full accel", [0.0, 1.0], args.steps, args.every)
        run_probe(mapped, "5. steer_accel: policy mean (0,0) = coast", [0.0, 0.0], args.steps, args.every)
    finally:
        mapped.close()

    print(
        "\nHow to read this:\n"
        " * Probe 2 moves, probe 1 does not  -> pedal mapping was the blocker; the new default fixes it.\n"
        " * Probe 2 does NOT move            -> check pedal_encoding ('unit' vs 'signed') in config.yaml; if it still\n"
        "                                       does not move, the issue is inside window.step() (gearbox/ignition/assists).\n"
        " * 'ds' and 'vx' magnitudes         -> sanity-check reward_weights.progress_weight / speed_norm against them.\n"
        " * Episodes end at the same early step with the car stopped -> a stuck/no-progress timeout in the JS side."
    )


if __name__ == "__main__":
    main()
