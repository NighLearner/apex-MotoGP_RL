"""Deterministic evaluation script for saved SAC/PPO racing checkpoints.

The applied pedal/steer commands shown in the video HUD come from info['steer_cmd'/'throttle_cmd'/'brake_cmd'],
so it works with both action modes (steer_accel and raw3).
"""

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
    if ckpt_path.name.endswith("_interrupted.zip"):
        cand = ckpt_path.parent / f"{prefix}_interrupted_vecnormalize.pkl"
        if cand.exists():
            return cand
    if ckpt_path.name.endswith("_final.zip"):
        cand = ckpt_path.parent / f"{prefix}_final_vecnormalize.pkl"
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
    parser = argparse.ArgumentParser(description="Evaluate a trained BrowserGP RL checkpoint.")
    parser.add_argument("--checkpoint", type=str, default=None, help="Path to .zip checkpoint (defaults to latest)")
    parser.add_argument("--vecnormalize", type=str, default=None, help="Path to matching vecnormalize.pkl")
    parser.add_argument("--algo", choices=["sac", "ppo"], default="sac", help="RL algorithm (default: sac)")
    parser.add_argument("--episodes", type=int, default=3, help="Number of deterministic evaluation episodes")
    parser.add_argument("--max-steps", type=int, default=None, help="Override max episode steps")
    parser.add_argument("--url", type=str, default=None, help="Game URL (overrides config.yaml)")
    parser.add_argument("--config", type=str, default=None, help="Path to config.yaml")
    parser.add_argument("--easy-grass", dest="easy_grass", action=argparse.BooleanOptionalAction, default=None, help="Enable/disable easy grass")
    parser.add_argument("--racing-line", dest="racing_line", action=argparse.BooleanOptionalAction, default=None, help="Enable/disable racing line")
    parser.add_argument("--video", type=str, default=None, help="Optional .mp4 path to render deterministic rollout video")
    parser.add_argument("--video-fps", type=int, default=16, help="Output video FPS (default: 16)")
    args = parser.parse_args()

    cfg = load_config(args.config)
    ckpt_cfg = cfg["checkpointing"]
    save_dir = _resolve_dir(ckpt_cfg.get("save_path", "./checkpoints/"))
    prefix = str(ckpt_cfg.get("name_prefix", "browsergp_rl"))

    ckpt_path = Path(args.checkpoint).resolve() if args.checkpoint else _latest_checkpoint(save_dir, prefix)
    vec_path = Path(args.vecnormalize).resolve() if args.vecnormalize else _infer_vecnormalize(ckpt_path, prefix)

    raw_env = BrowserGPEnv(
        url=args.url,
        config_path=args.config,
        max_episode_steps=args.max_steps,
        easy_grass=args.easy_grass,
        racing_line=args.racing_line,
        render_webgl=bool(args.video),
    )

    def make_env():
        return raw_env

    base_vec_env = DummyVecEnv([make_env])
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

    all_rewards, all_speeds, all_off_tracks, all_laps = [], [], [], []
    video_frames: list[np.ndarray] = []
    try:
        for ep in range(1, args.episodes + 1):
            obs = vec_env.reset()
            done = False
            ep_reward = 0.0
            ep_steps = 0
            last_info: dict = {}

            while not done:
                action, _ = model.predict(obs, deterministic=True)
                obs, reward, dones, infos = vec_env.step(action)
                ep_reward += float(reward[0])
                ep_steps += 1
                done = bool(dones[0])
                last_info = infos[0] if infos else {}
                if args.video:
                    spd_kmh = float(last_info.get("speed", 0.0)) * 3.6
                    video_frames.append(
                        raw_env.render_frame([
                            f"Checkpoint: {ckpt_path.name} | Ep {ep} Step {ep_steps} | R: {ep_reward:+.1f}",
                            f"Speed: {spd_kmh:5.1f} km/h | d: {float(last_info.get('d', 0.0)):+5.2f}m | Off: {int(last_info.get('off_track_count', 0))}",
                            f"Steer: {float(last_info.get('steer_cmd', 0.0)):+5.2f} | Thr: {float(last_info.get('throttle_cmd', 0.0))*100:4.0f}% | Brk: {float(last_info.get('brake_cmd', 0.0))*100:4.0f}%",
                        ])
                    )

            avg_speed_ms = float(last_info.get("avg_speed", 0.0))
            avg_speed_kmh = avg_speed_ms * 3.6
            off_track_count = int(last_info.get("off_track_count", 0))
            best_lap = float(last_info.get("best_lap_time", 0.0))
            laps = int(last_info.get("lap", 0))
            dist = float(last_info.get("total_dist", 0.0))

            all_rewards.append(ep_reward)
            all_speeds.append(avg_speed_kmh)
            all_off_tracks.append(off_track_count)
            if best_lap > 0:
                all_laps.append(best_lap)

            lap_str = f"{best_lap:.3f}s" if best_lap > 0 else f"incomplete ({dist:.1f}m, {laps} laps)"
            print(
                f"Episode {ep}/{args.episodes} | steps={ep_steps} | total_reward={ep_reward:.2f} | "
                f"avg_speed={avg_speed_kmh:.1f} km/h ({avg_speed_ms:.2f} m/s) | "
                f"off_track_count={off_track_count} | lap_time={lap_str}"
            )

        mean_lap = f"{np.mean(all_laps):.3f}s" if all_laps else "N/A"
        print(
            f"[summary] episodes={args.episodes} | mean_reward={np.mean(all_rewards):.2f} | "
            f"mean_speed={np.mean(all_speeds):.1f} km/h | mean_off_tracks={np.mean(all_off_tracks):.2f} | "
            f"best_lap_mean={mean_lap}"
        )
        if args.video and video_frames:
            out_video = Path(args.video).resolve()
            out_video.parent.mkdir(parents=True, exist_ok=True)
            h, w, _ = video_frames[0].shape
            writer = cv2.VideoWriter(str(out_video), cv2.VideoWriter_fourcc(*"mp4v"), args.video_fps, (w, h))
            for f in video_frames:
                writer.write(f)
            writer.release()
            print(f"[eval] Saved rendered video ({len(video_frames)} frames) -> {out_video}")
    finally:
        vec_env.close()


if __name__ == "__main__":
    main()
