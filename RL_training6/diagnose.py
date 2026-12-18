"""Pre-flight diagnostic suite for RL_training6.

Run this BEFORE training to verify in ~30 seconds:
  1. Which AAA-physics-core RL bridge version is running (v1 vs v2).
  2. Whether full throttle accelerates cleanly forward and beats sitting still in reward.
  3. Whether braking at standstill stays in 1st gear (no reverse-gear trap on v2).
  4. Whether left/right steering move the car in opposite directions cleanly.
  5. Whether rolling mid-lap spawn works (v2).
  6. Actual steps/sec throughput on your machine/Colab runtime.
"""

from __future__ import annotations

import argparse
import time
from typing import Any

import numpy as np

from browser_env import BrowserGPEnv


def run_probe(
    env: BrowserGPEnv,
    name: str,
    action: list[float],
    steps: int,
    every: int,
    reset_options: dict[str, Any] | None = None,
) -> dict[str, Any]:
    print(f"\n=== {name} | mode={env.action_mode} | action={action} ===")
    reset_opts = {"start_frac": 0.0, "start_speed": 0.0, "start_d": 0.0}
    if reset_options:
        reset_opts.update(reset_options)
    obs, info = env.reset(seed=0, options=reset_opts)
    act = np.asarray(action, dtype=np.float32)
    total, max_speed, end_step = 0.0, 0.0, None
    last: dict[str, Any] = dict(info)
    t0 = time.perf_counter()
    steps_run = 0
    for t in range(1, steps + 1):
        obs, r, term, trunc, last = env.step(act)
        steps_run = t
        total += r
        max_speed = max(max_speed, float(last.get("speed", 0.0)))
        if t == 1:
            print(f"obs_shape={obs.shape} range=[{obs.min():+.3f}, {obs.max():+.3f}] gear={last.get('gear', '?')}")
        if t % every == 0 or term or trunc:
            terms = {k: round(v, 3) for k, v in last.get("reward_terms", {}).items() if abs(v) > 1e-4}
            print(
                f"t={t:4d} spd={float(last.get('speed', 0.0)) * 3.6:6.1f} km/h "
                f"vx={float(last.get('vx', 0.0)):+6.2f} ds={float(last.get('ds', 0.0)):+6.2f} "
                f"d={float(last.get('d', 0.0)):+6.2f} g={last.get('gear', '?')} "
                f"off={int(bool(last.get('off_track', False)))} hit={float(last.get('hit', 0.0)):.2f} "
                f"r={r:+.3f} terms={terms}"
            )
        if term or trunc:
            end_step = t
            reason = "stuck" if last.get("stuck") else ("wrong_way" if last.get("wrong_way") else ("term" if term else "trunc"))
            print(f"-> ended at step {t} ({reason}, ~{t * env.frame_skip * 0.016:.1f}s sim)")
            break
    elapsed = max(time.perf_counter() - t0, 1e-6)
    sps = steps_run / elapsed
    print(
        f"[{name}] total_reward={total:+.2f} max_speed={max_speed * 3.6:.1f} km/h "
        f"dist={float(last.get('total_dist', 0.0)):.1f}m final_d={float(last.get('d', 0.0)):+.2f}m "
        f"steps={steps_run} ({sps:.1f} steps/s)"
    )
    return {
        "total_reward": total,
        "max_speed_ms": max_speed,
        "min_vx_ms": float(last.get("vx", 0.0)),
        "final_d": float(last.get("d", 0.0)),
        "final_s": float(last.get("s", 0.0)),
        "dist": float(last.get("total_dist", 0.0)),
        "gear": last.get("gear"),
        "ended_at": end_step,
        "sps": sps,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Pre-flight diagnostic for RL_training6.")
    parser.add_argument("--url", type=str, default=None, help="Game URL (overrides config.yaml)")
    parser.add_argument("--config", type=str, default=None, help="Path to config.yaml")
    parser.add_argument("--steps", type=int, default=120, help="Steps per probe")
    parser.add_argument("--every", type=int, default=20, help="Print interval")
    parser.add_argument("--abs", dest="use_abs", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--tc", dest="use_tc", action=argparse.BooleanOptionalAction, default=None)
    args = parser.parse_args()

    raw = BrowserGPEnv(
        url=args.url,
        config_path=args.config,
        action_mode="raw3",
        spawn_enabled=False,
        use_abs=args.use_abs,
        use_tc=args.use_tc,
    )
    try:
        raw_idle = run_probe(raw, "1. Both pedals mid-range (old untrained policy)", [0.0, 0.0, 0.0], args.steps, args.every)
        raw_thr = run_probe(raw, "2. Full throttle, no brake", [0.0, 1.0, -1.0], args.steps, args.every)
        raw_brk = run_probe(raw, "3. Full brake from standstill (reverse-trap check)", [0.0, -1.0, 1.0], min(args.steps, 80), args.every)
        raw_r = run_probe(raw, "4. Steer RIGHT (+0.25) + throttle", [0.25, 1.0, -1.0], 50, 10)
        raw_l = run_probe(raw, "5. Steer LEFT (-0.25) + throttle", [-0.25, 1.0, -1.0], 50, 10)
        ver = raw.rl_version
    finally:
        raw.close()

    mapped = BrowserGPEnv(
        url=args.url,
        config_path=args.config,
        action_mode="steer_accel",
        spawn_enabled=False,
        use_abs=args.use_abs,
        use_tc=args.use_tc,
    )
    try:
        sa_thr = run_probe(mapped, "6. steer_accel: full accel [0, 1]", [0.0, 1.0], args.steps, args.every)
        sa_coast = run_probe(mapped, "7. steer_accel: coast [0, 0]", [0.0, 0.0], args.steps, args.every)
        sa_spawn = run_probe(
            mapped,
            "8. Rolling mid-lap spawn (start_frac=0.5, 40 m/s)",
            [0.0, 0.8],
            40,
            10,
            reset_options={"start_frac": 0.5, "start_speed": 40.0, "start_d": 0.0},
        )
    finally:
        mapped.close()

    print("\n" + "=" * 68)
    print("PRE-FLIGHT CHECKLIST")
    print("=" * 68)
    checks = [
        ("JS bridge version", ver >= 2, f"rl_version={ver}" + (" (redeploy AAA-physics-core for spawn/no-reverse/ABS/TC!)" if ver < 2 else " (v2 ready)")),
        ("Full throttle accelerates (>150 km/h)", sa_thr["max_speed_ms"] * 3.6 > 150.0, f"{sa_thr['max_speed_ms'] * 3.6:.1f} km/h"),
        ("Forward reward >> idle reward", sa_thr["total_reward"] > sa_coast["total_reward"] + 10.0, f"thr={sa_thr['total_reward']:+.1f} vs coast={sa_coast['total_reward']:+.1f}"),
        ("No reverse-gear trap on brake", raw_brk["min_vx_ms"] > -1.0, f"final vx={raw_brk['min_vx_ms']:+.2f} m/s, gear={raw_brk['gear']}"),
        ("Steer right/left move opposite ways", (raw_r["final_d"] < -0.5 and raw_l["final_d"] > 0.5), f"right d={raw_r['final_d']:+.2f}m, left d={raw_l['final_d']:+.2f}m"),
        ("Rolling mid-lap spawn supported", sa_spawn["final_s"] > 1000.0 and sa_spawn["final_s"] < 4500.0, f"spawned s={sa_spawn['final_s']:.0f}m, max_spd={sa_spawn['max_speed_ms']*3.6:.1f} km/h"),
    ]
    all_ok = True
    for label, ok, detail in checks:
        mark = "PASS" if ok else "WARN"
        if not ok:
            all_ok = False
        print(f"  [{mark}] {label:38s} -> {detail}")
    print(f"  [INFO] Throughput (single browser)           -> {sa_thr['sps']:.1f} steps/s (~{sa_thr['sps']*3600/1000:.1f}k steps/hr/env)")
    print(f"  [INFO] Old mid-range [0,0,0] reward          -> {raw_idle['total_reward']:+.1f} (ended at {raw_idle['ended_at']})")
    print(f"  [INFO] Raw3 full-throttle max speed          -> {raw_thr['max_speed_ms']*3.6:.1f} km/h")
    print("=" * 68)
    if all_ok:
        print("All checks passed! Ready to train with train.py.")
    else:
        print("Review [WARN] lines above before starting a long Colab run.")


if __name__ == "__main__":
    main()
