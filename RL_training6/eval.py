"""Deterministic evaluation script for RL_training6 SAC/PPO checkpoints."""

from __future__ import annotations

import argparse
from pathlib import Path
import re

import cv2
import numpy as np
from stable_baselines3 import PPO, SAC
from stable_baselines3.common.vec_env import DummyVecEnv, VecNormalize

from browser_env import BrowserGPEnv, load_config

TRAINER_DIR = Path(__file__).resolve().parent


def _resolve_dir(raw_path: str) -> Path:
    p = Path(raw_path)
    return p if p.is_absolute() else (TRAINER_DIR / p).resolve()


def _infer_vecnormalize(ckpt_path: Path, prefix: str) -> Path | None:
    m = re.match(rf"^{re.escape(prefix)}_(\d+)_steps\.zip$", ckpt_path.name)
    if m:
        cand = ckpt_path.parent / f"{prefix}_vecnormalize_{m.group(1)}_steps.pkl"
        if cand.exists():
            return cand
    for tag in ("interrupted", "final"):
        if ckpt_path.name.endswith(f"_{tag}.zip"):
            cand = ckpt_path.parent / f"{prefix}_{tag}_vecnormalize.pkl"
            if cand.exists():
                return cand
    fallback = ckpt_path.parent / "vecnormalize.pkl"
    return fallback if fallback.exists() else None


def _latest_checkpoint(save_dir: Path, prefix: str) -> Path:
    pattern = re.compile(rf"^{re.escape(prefix)}_(\d+)_steps\.zip$")
    best_steps, best_path = -1, None
    for p in save_dir.glob(f"{prefix}_*_steps.zip"):
        m = pattern.match(p.name)
        if m and int(m.group(1)) > best_steps:
            best_steps = int(m.group(1))
            best_path = p
    if best_path is not None:
        return best_path
    final = save_dir / f"{prefix}_final.zip"
    if final.exists():
        return final
    raise FileNotFoundError(f"No checkpoints found in {save_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate a trained RL_training6 checkpoint.")
    parser.add_argument("--checkpoint", type=str, default=None, help="Path to .zip checkpoint (defaults to latest)")
    parser.add_argument("--vecnormalize", type=str, default=None, help="Path to matching vecnormalize.pkl")
    parser.add_argument("--algo", choices=["sac", "ppo"], default="sac")
    parser.add_argument("--episodes", type=int, default=3)
    parser.add_argument("--max-steps", type=int, default=None)
    parser.add_argument("--url", type=str, default=None)
    parser.add_argument("--config", type=str, default=None)
    parser.add_argument("--abs", dest="use_abs", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--tc", dest="use_tc", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--easy-grass", dest="easy_grass", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--racing-line", dest="racing_line", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--video", type=str, default=None, help="Optional .mp4 path for rollout video")
    parser.add_argument("--video-fps", type=int, default=16)
    args = parser.parse_args()

    cfg = load_config(args.config)
    ckpt_cfg = cfg["checkpointing"]
    save_dir = _resolve_dir(ckpt_cfg.get("save_path", "./checkpoints/"))
    prefix = str(ckpt_cfg.get("name_prefix", "browsergp_v6"))

    ckpt_path = Path(args.checkpoint).resolve() if args.checkpoint else _latest_checkpoint(save_dir, prefix)
    vec_path = Path(args.vecnormalize).resolve() if args.vecnormalize else _infer_vecnormalize(ckpt_path, prefix)

    raw_env = BrowserGPEnv(
        url=args.url,
        config_path=args.config,
        max_episode_steps=args.max_steps,
        easy_grass=args.easy_grass,
        racing_line=args.racing_line,
        use_abs=args.use_abs,
        use_tc=args.use_tc,
        spawn_enabled=False,
        render_webgl=bool(args.video),
    )

    base_vec_env = DummyVecEnv([lambda: raw_env])
    if vec_path is not None and vec_path.exists():
        vec_env = VecNormalize.load(str(vec_path), base_vec_env)
        vec_env.training = False
        vec_env.norm_reward = False
        print(f"[eval] Loaded checkpoint={ckpt_path.name}, vecnormalize={vec_path.name}")
    else:
        vec_env = base_vec_env
        print(f"[eval] Loaded checkpoint={ckpt_path.name} (no vecnormalize.pkl found)")

    cls = SAC if args.algo == "sac" else PPO
    model = cls.load(str(ckpt_path), env=vec_env)

    all_rewards, all_dists, all_avg_spd, all_max_spd, all_offs, all_laps = [], [], [], [], [], []
    video_frames: list[np.ndarray] = []
    try:
        for ep in range(1, args.episodes + 1):
            obs = vec_env.reset()
            done = False
            ep_reward = 0.0
            ep_steps = 0
            max_spd_ms = 0.0
            wall_hits = 0
            last_info: dict = {}

            while not done:
                action, _ = model.predict(obs, deterministic=True)
                obs, reward, dones, infos = vec_env.step(action)
                ep_reward += float(reward[0])
                ep_steps += 1
                done = bool(dones[0])
                last_info = infos[0] if infos else {}
                spd = float(last_info.get("speed", 0.0))
                if spd > max_spd_ms:
                    max_spd_ms = spd
                if float(last_info.get("hit", 0.0)) > 0.05:
                    wall_hits += 1
                if args.video:
                    video_frames.append(
                        raw_env.render_frame([
                            f"{ckpt_path.name} | Ep {ep} Step {ep_steps} | R: {ep_reward:+.1f}",
                            f"Spd: {spd * 3.6:5.1f} km/h | G{last_info.get('gear', '?')} | d: {float(last_info.get('d', 0.0)):+5.2f}m | Off: {int(last_info.get('off_track_count', 0))}",
                            f"Steer: {float(last_info.get('steer_cmd', 0.0)):+5.2f} | Thr: {float(last_info.get('throttle_cmd', 0.0)) * 100:4.0f}% | Brk: {float(last_info.get('brake_cmd', 0.0)) * 100:4.0f}%",
                        ])
                    )

            avg_spd_kmh = float(last_info.get("avg_speed", 0.0)) * 3.6
            max_spd_kmh = max_spd_ms * 3.6
            off_count = int(last_info.get("off_track_count", 0))
            best_lap = float(last_info.get("best_lap_time", 0.0))
            dist = float(last_info.get("total_dist", 0.0))
            track_len = max(float(last_info.get("track_len", 5791.0)), 1.0)
            pct = 100.0 * dist / track_len
            reason = (
                "stuck" if last_info.get("stuck")
                else ("wrong_way" if last_info.get("wrong_way")
                else ("lap" if last_info.get("lap_completed") else "max_steps"))
            )

            all_rewards.append(ep_reward)
            all_dists.append(dist)
            all_avg_spd.append(avg_spd_kmh)
            all_max_spd.append(max_spd_kmh)
            all_offs.append(off_count)
            if best_lap > 0:
                all_laps.append(best_lap)

            lap_str = f"{best_lap:.3f}s" if best_lap > 0 else f"incomplete ({pct:.1f}% lap)"
            print(
                f"Episode {ep}/{args.episodes} | end={reason:9s} | steps={ep_steps:4d} | "
                f"reward={ep_reward:+7.2f} | dist={dist:6.1f}m | avg={avg_spd_kmh:5.1f} km/h | "
                f"max={max_spd_kmh:5.1f} km/h | off={off_count} | hits={wall_hits} | lap={lap_str}"
            )

        mean_lap = f"{np.mean(all_laps):.3f}s" if all_laps else "N/A"
        print(
            f"[summary] mean_reward={np.mean(all_rewards):+.2f} | mean_dist={np.mean(all_dists):.1f}m | "
            f"mean_avg_speed={np.mean(all_avg_spd):.1f} km/h | mean_max_speed={np.mean(all_max_spd):.1f} km/h | "
            f"mean_off_tracks={np.mean(all_offs):.2f} | best_lap_mean={mean_lap}"
        )
        if args.video and video_frames:
            out_video = Path(args.video).resolve()
            out_video.parent.mkdir(parents=True, exist_ok=True)
            h, w, _ = video_frames[0].shape
            writer = cv2.VideoWriter(str(out_video), cv2.VideoWriter_fourcc(*"mp4v"), args.video_fps, (w, h))
            for f in video_frames:
                writer.write(f)
            writer.release()
            print(f"[eval] Saved video ({len(video_frames)} frames) -> {out_video}")
    finally:
        vec_env.close()


if __name__ == "__main__":
    main()
