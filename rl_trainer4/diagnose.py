"""Pre-flight probe for RL_Trainer4: validates 62.5 Hz control, linear curriculum interpolation,
full-throttle acceleration, coasting, and the Phase 2 anti-wobble steering penalty.
"""

from __future__ import annotations

import argparse
from typing import Callable

import numpy as np

from browser_env import BrowserGPEnv, compute_curriculum_schedule, load_config


def run_probe(
    env: BrowserGPEnv,
    name: str,
    action_fn: Callable[[int], list[float]],
    steps: int,
    every: int,
    phase: int = 1,
) -> None:
    env.set_phase(phase)
    print(f"\n=== {name} | phase={phase} | mode={env.action_mode} | ~{62.5 / env.frame_skip:.1f} Hz ===")
    env.reset(seed=0)
    total, max_speed, end_step = 0.0, 0.0, None
    last: dict = {}
    for t in range(1, steps + 1):
        act = np.asarray(action_fn(t), dtype=np.float32)
        _, r, term, trunc, last = env.step(act)
        total += r
        max_speed = max(max_speed, float(last.get("speed", 0.0)))
        if t % every == 0 or term or trunc:
            terms = {k: round(v, 3) for k, v in last.get("reward_terms", {}).items() if abs(v) > 1e-9}
            print(
                f"t={t:4d} ({t * env.frame_skip * 0.016:5.2f}s) "
                f"spd={float(last.get('speed', 0.0)) * 3.6:6.1f} km/h "
                f"ds={float(last.get('ds', 0.0)):6.3f} d={float(last.get('d', 0.0)):+6.2f} "
                f"r={r:+.3f} terms={terms}"
            )
        if term or trunc:
            end_step = t
            print(f"-> ended at step {t} ({'terminated' if term else 'truncated'})")
            break
    print(
        f"[{name}] total_reward={total:.2f} max_speed={max_speed * 3.6:.1f} km/h "
        f"total_dist={float(last.get('total_dist', 0.0)):.1f} m ended_at={end_step}"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Pre-flight diagnostic probes for RL_Trainer4.")
    parser.add_argument("--url", type=str, default=None)
    parser.add_argument("--config", type=str, default=None)
    parser.add_argument("--steps", type=int, default=160)
    parser.add_argument("--every", type=int, default=40)
    args = parser.parse_args()

    cfg = load_config(args.config)
    print("=== Linear Curriculum Schedule Check (250,000 steps) ===")
    for s in (0, 67_500, 75_000, 82_500, 155_000, 162_500, 170_000, 250_000):
        ph, w = compute_curriculum_schedule(cfg, s)
        print(
            f"step={s:6d} -> phase={ph:.2f} | speed={w['speed_weight']:.3f} prog={w['progress_weight']:.3f} "
            f"smooth={w['steer_smooth_penalty']:.3f} osc={w['steer_oscillation_penalty']:.3f} "
            f"off={w['off_track_penalty']:.3f} lap={w['lap_bonus']:.1f}"
        )

    env = BrowserGPEnv(url=args.url, config_path=args.config)
    try:
        run_probe(env, "1. Phase 1: full throttle straight", lambda _t: [0.0, 1.0], args.steps, args.every, phase=1)
        run_probe(env, "2. Phase 1: policy mean (0,0) = coast", lambda _t: [0.0, 0.0], args.steps, args.every, phase=1)
        run_probe(
            env,
            "3. Phase 2: smooth slight right + gas",
            lambda _t: [0.15, 0.9],
            args.steps,
            args.every,
            phase=2,
        )
        run_probe(
            env,
            "4. Phase 2: alternating left-right wobble + gas",
            lambda t: [0.7 if t % 2 == 0 else -0.7, 0.9],
            args.steps,
            args.every,
            phase=2,
        )
    finally:
        env.close()


if __name__ == "__main__":
    main()
