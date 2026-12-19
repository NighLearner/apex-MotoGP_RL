"""Pre-training diagnostic suite for RL_Training_6 + AAA Physics Core 2.

Verifies:
  1. AAA Physics Core 2 bridge (rl_version, tm_version, getTrackData()).
  2. 13-ray analytical LiDAR range, ordering (left -> center -> right), and bounds.
  3. Left/right mirror flip augmentation symmetry.
  4. Brake-from-rest never engages reverse trap ([0, -1]).
  5. Full throttle ([0, 1]) strongly outperforms idle ([0, 0]).
  6. Rolling spawn ({start_frac: 0.5, start_speed: 40}) works.
  7. End-to-end steps/sec throughput.
"""

from __future__ import annotations

import argparse
import time
import numpy as np

from browser_env import BrowserGPEnv


def run_diagnostics(url: str | None = None, config_path: str | None = None, steps: int = 120) -> int:
    env = BrowserGPEnv(config_path=config_path, url=url, flip_augmentation=False)
    env.spawn_cfg = {}
    ok = True
    try:
        print("=== RL_Training_6 / AAA Physics Core 2 Diagnostics ===")
        page = env._ensure_browser()
        td = env.get_track_data()
        mode_label = "LEGACY ADAPTER (Python 13-ray LiDAR + 3-dim pedals)" if env._legacy_mode else "NATIVE AAA Physics Core 2"
        print(
            f"[1] Bridge OK | mode={mode_label}\n"
            f"    url={env.url}\n"
            f"    tm_version={env.tm_version} | circuit={td.get('circuit')} | "
            f"len={td.get('length', 0):.1f} m | halfW={td.get('halfW', 0):.2f} m | "
            f"edge_samples={td.get('N', 0)} | angles={td.get('lidar_angles_deg')}"
        )

        # [2] Observation & LiDAR check at start (car centered on road)
        obs0, info0 = env.reset(seed=0)
        rays_m = np.asarray(info0.get("lidar_edge_m", []), dtype=np.float32)
        rays_n = np.asarray(info0.get("lidar_edge", []), dtype=np.float32)
        print(
            f"[2] Initial obs shape={obs0.shape} (expected ({env.obs_dim},)) | "
            f"bounds_ok={bool(env.observation_space.contains(obs0))}"
        )
        print(f"    LiDAR edge (m):   {np.round(rays_m, 1).tolist()}")
        print(f"    LiDAR edge (norm): {np.round(rays_n, 3).tolist()}")
        if len(rays_m) != 13 or not np.isfinite(rays_m).all():
            print("    FAIL: Expected 13 finite LiDAR rays!")
            ok = False
        elif rays_m[6] < max(rays_m[0], rays_m[12]):
            print("    WARN: Center ray shorter than side rays at spawn — check ray angle sign!")
        else:
            print("    PASS: Center ray looks down the straight, left/right rays hit edges.")

        # [3] Left/right offset sign check (spawn near left edge d > 0 -> left ray 0 should be < right ray 12)
        if env._legacy_mode:
            from TrackVisualizer import compute_lidar13_from_spline
            fake_l = compute_lidar13_from_spline(env._spline, s_pos=0.0, d_lat=2.5, heading_err=0.0, max_dist=env.lidar_max_dist, scale=env.lidar_scale)
            rm_l = np.asarray(fake_l["lidar_edge_m"], dtype=np.float32)
            sign_ok = bool(rm_l[0] < rm_l[12])
            print(
                f"[3] LiDAR left/right sign check (synthetic d=+2.5 m left): "
                f"ray[0](+90L)={rm_l[0]:.2f} m vs ray[12](-90R)={rm_l[12]:.2f} m -> "
                f"{'PASS' if sign_ok else 'FAIL'}"
            )
            if not sign_ok:
                ok = False
            _, info_a = env.reset(seed=0)
            info_a = dict(info_a)
            info_a["lidar_edge"] = fake_l["lidar_edge"]
        else:
            _, info_left = env.reset(seed=0, options={"start_d": 2.5})
            rm_l = np.asarray(info_left.get("lidar_edge_m", []), dtype=np.float32)
            sign_ok = bool(rm_l[0] < rm_l[12])
            print(
                f"[3] LiDAR left/right sign check (d=+2.5 m left): "
                f"ray[0](+90L)={rm_l[0]:.2f} m vs ray[12](-90R)={rm_l[12]:.2f} m -> "
                f"{'PASS' if sign_ok else 'FAIL'}"
            )
            if not sign_ok:
                ok = False
            _, info_a = env.reset(seed=0, options={"start_d": 2.5})

        # [4] Flip augmentation symmetry check
        env.flip_augmentation = True
        env.flip = False
        obs_a = env._push_obs(info_a)
        env.flip = True
        obs_b = env._push_obs(info_a)
        lidar_a = obs_a[-13:]
        lidar_b = obs_b[-13:]
        mirror_err = float(np.max(np.abs(lidar_a - np.flip(lidar_b))))
        print(f"[4] Mirror flip symmetry max_err={mirror_err:.6f} -> {'PASS' if mirror_err < 1e-5 else 'FAIL'}")
        if mirror_err >= 1e-5:
            ok = False
        env.flip_augmentation = False
        env.flip = False

        # [5] Brake-from-rest reverse-trap check
        env.reset(seed=0)
        min_vx = 0.0
        for _ in range(30):
            _, _, term, _, info = env.step(np.array([0.0, -1.0], dtype=np.float32))
            min_vx = min(min_vx, float(info.get("vx", 0.0)))
            if term:
                break
        no_rev_ok = min_vx > -0.5
        print(f"[5] Brake-from-rest [0, -1] min_vx={min_vx:.2f} m/s -> {'PASS' if no_rev_ok else 'FAIL'}")
        if not no_rev_ok:
            ok = False

        # [6] Full throttle vs idle comparison + throughput
        env.reset(seed=0)
        idle_rew, idle_dist = 0.0, 0.0
        for _ in range(steps):
            _, r, term, _, info = env.step(np.array([0.0, 0.0], dtype=np.float32))
            idle_rew += r
            idle_dist += float(info.get("ds", 0.0))
            if term:
                break

        env.reset(seed=0)
        gas_rew, gas_dist, peak_v = 0.0, 0.0, 0.0
        t0 = time.perf_counter()
        n_gas = 0
        for _ in range(steps):
            _, r, term, _, info = env.step(np.array([0.0, 1.0], dtype=np.float32))
            gas_rew += r
            gas_dist += float(info.get("ds", 0.0))
            peak_v = max(peak_v, float(info.get("speed", 0.0)))
            n_gas += 1
            if term:
                break
        dt = max(1e-6, time.perf_counter() - t0)
        sps = n_gas / dt
        gas_ok = gas_rew > idle_rew and gas_dist > 50.0
        print(
            f"[6] Idle ({steps} steps):     dist={idle_dist:.1f} m | reward={idle_rew:.2f}\n"
            f"    Throttle ({n_gas} steps): dist={gas_dist:.1f} m | reward={gas_rew:.2f} | "
            f"peak={peak_v * 3.6:.1f} km/h | speed={sps:.1f} steps/s -> {'PASS' if gas_ok else 'FAIL'}"
        )
        if not gas_ok:
            ok = False

        # [7] Rolling spawn check
        if env._legacy_mode:
            print("[7] Rolling spawn: SKIP (legacy physics core does not support start_frac/start_speed options)")
        else:
            res_sp = page.evaluate("([o]) => window.reset(0, o)", [{"start_frac": 0.5, "start_speed": 40.0}])
            sp_info = res_sp.get("info", {})
            sp_ok = float(sp_info.get("speed", 0.0)) > 30.0
            print(
                f"[7] Rolling spawn (frac=0.5, speed=40): s={sp_info.get('s', 0):.1f} m | "
                f"speed={sp_info.get('speed', 0):.1f} m/s -> {'PASS' if sp_ok else 'FAIL'}"
            )
            if not sp_ok:
                ok = False

        print(f"\nOverall status: {'ALL CHECKS PASSED' if ok else 'SOME CHECKS FAILED'}")
        return 0 if ok else 1
    finally:
        env.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Diagnose RL_Training_6 + AAA Physics Core 2")
    parser.add_argument("--url", type=str, default=None, help="Override physics core URL")
    parser.add_argument("--config", type=str, default=None, help="Path to config.yaml")
    parser.add_argument("--steps", type=int, default=120, help="Steps for throttle vs idle test")
    args = parser.parse_args()
    raise SystemExit(run_diagnostics(url=args.url, config_path=args.config, steps=args.steps))


if __name__ == "__main__":
    main()
