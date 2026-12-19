"""Apex GP RL_Training_6 Evaluator modeled on TrackMania_AI-main_new/RL_Driver.py.

CLI matches Kaggle workflow:
    python eval.py --episodes 3 --max-steps 3750

Automatically loads best_model.zip (or latest checkpoint), runs deterministic evaluation
without mirror flip, prints lap times & driving metrics, and saves videos/eval_final.mp4
using fast 2D TrackVisualizer LiDAR rendering (no WebGL required on CPU Kaggle!).
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
from pathlib import Path
from typing import List, Optional, Tuple

import numpy as np
from stable_baselines3 import A2C, PPO, SAC, TD3

from browser_env import BrowserGPEnv, load_config

ALGOS = {"sac": SAC, "td3": TD3, "ppo": PPO, "a2c": A2C}


def resolve_model_path(ckpt_dir: Path, explicit: Optional[str]) -> Tuple[Path, str]:
    if explicit:
        p = Path(explicit)
        if not p.exists():
            raise FileNotFoundError(f"Model not found: {p}")
        return p, infer_algo(p.name)

    best = ckpt_dir / "best_model.zip"
    if best.exists():
        # Try to infer algo from sibling checkpoints if present
        siblings = sorted(ckpt_dir.glob("*_steps.zip"), key=lambda x: x.stat().st_mtime)
        algo = infer_algo(siblings[-1].name) if siblings else "sac"
        return best, algo

    finals = sorted(ckpt_dir.glob("*_final.zip"), key=lambda x: x.stat().st_mtime)
    if finals:
        return finals[-1], infer_algo(finals[-1].name)

    steps = sorted(ckpt_dir.glob("*_steps.zip"), key=lambda x: x.stat().st_mtime)
    if steps:
        return steps[-1], infer_algo(steps[-1].name)

    raise FileNotFoundError(f"No checkpoints found in {ckpt_dir}. Run train.py first.")


def infer_algo(filename: str) -> str:
    low = filename.lower()
    for name in ("td3", "ppo", "a2c", "sac"):
        if name in low:
            return name
    return "sac"


def write_video(frames_bgr: List[np.ndarray], out_path: Path, fps: int = 15) -> Optional[Path]:
    if not frames_bgr:
        return None
    import cv2  # type: ignore

    out_path.parent.mkdir(parents=True, exist_ok=True)
    h, w = frames_bgr[0].shape[:2]
    tmp_path = out_path.with_suffix(".tmp.mp4")
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(tmp_path), fourcc, float(fps), (w, h))
    for frame in frames_bgr:
        if frame.shape[0] != h or frame.shape[1] != w:
            frame = cv2.resize(frame, (w, h))
        writer.write(frame)
    writer.release()

    # Re-encode to H.264 if ffmpeg is installed so IPython.display.Video plays cleanly in browser
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        cmd = [
            ffmpeg, "-y", "-loglevel", "error",
            "-i", str(tmp_path),
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            str(out_path),
        ]
        res = subprocess.run(cmd, check=False)
        if res.returncode == 0 and out_path.exists():
            tmp_path.unlink(missing_ok=True)
            return out_path

    tmp_path.replace(out_path)
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate trained RL_Training_6 model")
    parser.add_argument("--model", type=str, default=None, help="Explicit path to model .zip")
    parser.add_argument("--algo", choices=sorted(ALGOS.keys()), default=None, help="Override algorithm")
    parser.add_argument("--url", type=str, default=None, help="Override physics core URL")
    parser.add_argument("--config", type=str, default=None, help="Path to config.yaml")
    parser.add_argument("--episodes", type=int, default=3)
    parser.add_argument("--max-steps", type=int, default=3750)
    parser.add_argument("--video-out", type=str, default=None, help="Output MP4 path (default videos/eval_final.mp4)")
    parser.add_argument("--video-mode", choices=["lidar", "canvas"], default="lidar")
    parser.add_argument("--no-video", action="store_true", help="Disable MP4 video recording")
    parser.add_argument("--fps", type=int, default=15)
    parser.add_argument("--seed", type=int, default=123)
    args = parser.parse_args()

    cfg = load_config(args.config)
    tcfg = dict(cfg.get("training", {}) or {})
    ckpt_dir = Path(str(tcfg.get("checkpoint_dir", "./checkpoints")))
    video_dir = Path(str(tcfg.get("video_dir", "./videos")))
    video_out = Path(args.video_out) if args.video_out else (video_dir / "eval_final.mp4")

    model_path, inferred_algo = resolve_model_path(ckpt_dir, args.model)
    algo = args.algo or inferred_algo
    model = ALGOS[algo].load(str(model_path), device="cpu")
    print(f"[eval] Loaded checkpoint={model_path.name} (algo={algo.upper()})", flush=True)

    env = BrowserGPEnv(
        config_path=args.config,
        url=args.url,
        max_steps=args.max_steps,
        flip_augmentation=False,
        spawn_enabled=False,
        use_gl_canvas=(args.video_mode == "canvas" and not args.no_video),
    )

    rewards: List[float] = []
    dists: List[float] = []
    avg_speeds_kmh: List[float] = []
    off_tracks: List[int] = []
    wall_hits: List[int] = []
    lap_times: List[float] = []
    best_frames: List[np.ndarray] = []
    best_ep_rew = -float("inf")

    try:
        for ep in range(1, args.episodes + 1):
            obs, _ = env.reset(seed=args.seed + ep)
            done = False
            ep_rew = 0.0
            ep_frames: List[np.ndarray] = []
            info = {}

            while not done:
                action, _ = model.predict(obs, deterministic=True)
                obs, reward, terminated, truncated, info = env.step(action)
                ep_rew += float(reward)
                done = bool(terminated or truncated)

                if not args.no_video:
                    if args.video_mode == "canvas":
                        rgb = env.render()
                        if rgb is not None:
                            ep_frames.append(rgb[:, :, ::-1].copy())
                    else:
                        ep_frames.append(env.render_lidar_frame())

            dist = float(info.get("episode_dist", 0.0))
            avg_ms = float(info.get("episode_avg_speed", 0.0))
            max_ms = float(info.get("episode_max_speed", 0.0))
            off_c = int(info.get("off_track_count", 0))
            hits = int(info.get("wall_hits", 0))
            lt = info.get("lap_time")
            rewards.append(ep_rew)
            dists.append(dist)
            avg_speeds_kmh.append(avg_ms * 3.6)
            off_tracks.append(off_c)
            wall_hits.append(hits)
            if lt is not None:
                lap_times.append(float(lt))

            lt_str = f" | lap_time={float(lt):.3f}s" if lt is not None else ""
            print(
                f"Episode {ep}/{args.episodes} | steps={env.step_count} | dist={dist:.1f} m | "
                f"total_reward={ep_rew:.2f} | avg_speed={avg_ms * 3.6:.1f} km/h ({avg_ms:.2f} m/s) | "
                f"max_speed={max_ms * 3.6:.1f} km/h | off_tracks={off_c} | wall_hits={hits}{lt_str}",
                flush=True,
            )

            if not args.no_video and ep_rew >= best_ep_rew:
                best_ep_rew = ep_rew
                best_frames = ep_frames

        lt_summary = f" | best_lap={min(lap_times):.3f}s" if lap_times else ""
        print(
            f"[summary] episodes={args.episodes} | mean_reward={np.mean(rewards):.2f} | "
            f"mean_dist={np.mean(dists):.1f} m | mean_speed={np.mean(avg_speeds_kmh):.1f} km/h | "
            f"mean_off_tracks={np.mean(off_tracks):.2f} | mean_wall_hits={np.mean(wall_hits):.2f}{lt_summary}",
            flush=True,
        )

        if not args.no_video and best_frames:
            saved = write_video(best_frames, video_out, fps=args.fps)
            if saved is not None:
                print(f"[video] Saved {saved} ({len(best_frames)} frames @ {args.fps} fps)", flush=True)
    finally:
        env.close()


if __name__ == "__main__":
    main()
