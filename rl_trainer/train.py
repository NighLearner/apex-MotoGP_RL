"""Main SB3 SAC/PPO training script with 500-step checkpointing and --resume support."""

from __future__ import annotations

import argparse
from pathlib import Path
import re
from typing import Any

import cv2
import numpy as np
from stable_baselines3 import PPO, SAC
from stable_baselines3.common.callbacks import BaseCallback, CallbackList, CheckpointCallback
from stable_baselines3.common.monitor import Monitor
from stable_baselines3.common.vec_env import DummyVecEnv, VecNormalize

from browser_env import BrowserGPEnv, load_config

TRAINER_DIR = Path(__file__).resolve().parent


def _resolve_dir(raw_path: str) -> Path:
    p = Path(raw_path)
    return p if p.is_absolute() else (TRAINER_DIR / p).resolve()


def _find_latest_checkpoint(save_dir: Path, prefix: str) -> tuple[Path, int | None]:
    pattern = re.compile(rf"^{re.escape(prefix)}_(\d+)_steps\.zip$")
    best_steps = -1
    best_path: Path | None = None
    for candidate in save_dir.glob(f"{prefix}_*_steps.zip"):
        m = pattern.match(candidate.name)
        if m:
            steps = int(m.group(1))
            if steps > best_steps:
                best_steps = steps
                best_path = candidate

    if best_path is not None:
        return best_path, best_steps

    interrupted = save_dir / f"{prefix}_interrupted.zip"
    if interrupted.exists():
        return interrupted, None

    raise FileNotFoundError(f"No checkpoints matching '{prefix}_*_steps.zip' or '{prefix}_interrupted.zip' in {save_dir}")


def _matching_sidecars(save_dir: Path, prefix: str, steps: int | None) -> tuple[Path | None, Path | None]:
    if steps is not None:
        vec_p = save_dir / f"{prefix}_vecnormalize_{steps}_steps.pkl"
        buf_p = save_dir / f"{prefix}_replay_buffer_{steps}_steps.pkl"
    else:
        vec_p = save_dir / f"{prefix}_interrupted_vecnormalize.pkl"
        buf_p = save_dir / f"{prefix}_interrupted_replay_buffer.pkl"
    return (vec_p if vec_p.exists() else None), (buf_p if buf_p.exists() else None)


def _save_emergency_checkpoint(model: Any, vec_env: VecNormalize, save_dir: Path, prefix: str, algo: str) -> None:
    save_dir.mkdir(parents=True, exist_ok=True)
    model_path = save_dir / f"{prefix}_interrupted.zip"
    vec_path = save_dir / f"{prefix}_interrupted_vecnormalize.pkl"
    model.save(model_path)
    vec_env.save(str(vec_path))
    if algo == "sac" and hasattr(model, "save_replay_buffer"):
        buf_path = save_dir / f"{prefix}_interrupted_replay_buffer.pkl"
        model.save_replay_buffer(buf_path)
    print(f"[emergency] Saved interrupted checkpoint to {model_path}")


class VideoEvalCallback(BaseCallback):
    """Records a deterministic WebGL rollout video every `video_freq` training steps."""

    def __init__(
        self,
        video_freq: int,
        video_dir: Path,
        train_vec_env: VecNormalize,
        url: str | None,
        config_path: str | None,
        easy_grass: bool | None,
        racing_line: bool | None,
        max_video_steps: int = 150,
        fps: int = 16,
    ) -> None:
        super().__init__(verbose=1)
        self.video_freq = int(video_freq)
        self.video_dir = video_dir
        self.train_vec_env = train_vec_env
        self.url = url
        self.config_path = config_path
        self.easy_grass = easy_grass
        self.racing_line = racing_line
        self.max_video_steps = int(max_video_steps)
        self.fps = int(fps)
        self._raw_env: BrowserGPEnv | None = None
        self._last_recorded_step = -1
        self._clip_paths: list[Path] = []

    def _record_clip(self, step_num: int) -> None:
        if self._raw_env is None:
            self._raw_env = BrowserGPEnv(
                url=self.url,
                config_path=self.config_path,
                easy_grass=self.easy_grass,
                racing_line=self.racing_line,
                render_webgl=True,
            )
        self.video_dir.mkdir(parents=True, exist_ok=True)
        out_path = self.video_dir / f"step_{step_num:06d}.mp4"

        obs_raw, info = self._raw_env.reset(seed=42)
        frames: list[np.ndarray] = []
        ep_reward = 0.0
        for ep_step in range(self.max_video_steps):
            obs_batch = self.train_vec_env.normalize_obs(obs_raw[np.newaxis, :])
            action, _ = self.model.predict(obs_batch, deterministic=True)
            act = action[0]
            obs_raw, r, term, trunc, info = self._raw_env.step(act)
            ep_reward += float(r)
            spd_kmh = float(info.get("speed", 0.0)) * 3.6
            thr_pct = (float(act[1]) + 1.0) * 50.0
            brk_pct = (float(act[2]) + 1.0) * 50.0
            hud = [
                f"Train Step: {step_num} | Rollout: {ep_step + 1}/{self.max_video_steps} | R: {ep_reward:+.1f}",
                f"Speed: {spd_kmh:5.1f} km/h | d: {float(info.get('d', 0.0)):+5.2f}m | Off: {int(info.get('off_track_count', 0))}",
                f"Steer: {float(act[0]):+5.2f} | Thr: {thr_pct:4.0f}% | Brk: {brk_pct:4.0f}%",
            ]
            frames.append(self._raw_env.render_frame(hud))
            if term or trunc:
                break

        if frames:
            h, w, _ = frames[0].shape
            writer = cv2.VideoWriter(str(out_path), cv2.VideoWriter_fourcc(*"mp4v"), self.fps, (w, h))
            for f in frames:
                writer.write(f)
            writer.release()
            self._clip_paths.append(out_path)
            print(
                f"[video] Saved {out_path.name} ({len(frames)} frames, "
                f"reward={ep_reward:.2f}, avg_speed={float(info.get('avg_speed', 0.0))*3.6:.1f} km/h)"
            )
        self._last_recorded_step = step_num

    def _on_training_start(self) -> None:
        if self.video_freq > 0 and self.num_timesteps == 0:
            self._record_clip(0)

    def _on_step(self) -> bool:
        if self.video_freq > 0 and self.num_timesteps > 0:
            bucket = (self.num_timesteps // self.video_freq) * self.video_freq
            if bucket > self._last_recorded_step and self.num_timesteps >= bucket:
                self._record_clip(bucket)
        return True

    def _on_training_end(self) -> None:
        if len(self._clip_paths) > 1:
            reel_path = self.video_dir / "learning_progress.mp4"
            writer = None
            for clip in self._clip_paths:
                cap = cv2.VideoCapture(str(clip))
                while True:
                    ok, frame = cap.read()
                    if not ok:
                        break
                    if writer is None:
                        h, w, _ = frame.shape
                        writer = cv2.VideoWriter(str(reel_path), cv2.VideoWriter_fourcc(*"mp4v"), self.fps, (w, h))
                    writer.write(frame)
                cap.release()
            if writer is not None:
                writer.release()
                print(f"[video] Stitched progression reel -> {reel_path}")
        if self._raw_env is not None:
            self._raw_env.close()
            self._raw_env = None


def build_model(algo: str, vec_env: VecNormalize, cfg: dict[str, Any], tb_log: Path, seed_override: int | None):
    if algo == "sac":
        s = dict(cfg["sac"])
        if seed_override is not None:
            s["seed"] = seed_override
        train_freq = tuple(s["train_freq"]) if isinstance(s.get("train_freq"), list) else s.get("train_freq", (1, "step"))
        return SAC(
            policy=s.get("policy", "MlpPolicy"),
            env=vec_env,
            learning_rate=float(s.get("learning_rate", 3e-4)),
            buffer_size=int(s.get("buffer_size", 100_000)),
            learning_starts=int(s.get("learning_starts", 1_000)),
            batch_size=int(s.get("batch_size", 256)),
            tau=float(s.get("tau", 0.005)),
            gamma=float(s.get("gamma", 0.99)),
            train_freq=train_freq,
            gradient_steps=int(s.get("gradient_steps", 1)),
            ent_coef=s.get("ent_coef", "auto"),
            target_entropy=s.get("target_entropy", "auto"),
            use_sde=bool(s.get("use_sde", False)),
            policy_kwargs=s.get("policy_kwargs", {"net_arch": {"pi": [256, 256], "qf": [256, 256]}}),
            tensorboard_log=str(tb_log),
            seed=int(s.get("seed", 42)),
            verbose=1,
        )

    if algo == "ppo":
        p = dict(cfg["ppo"])
        if seed_override is not None:
            p["seed"] = seed_override
        return PPO(
            policy=p.get("policy", "MlpPolicy"),
            env=vec_env,
            n_steps=int(p.get("n_steps", 1024)),
            batch_size=int(p.get("batch_size", 64)),
            n_epochs=int(p.get("n_epochs", 10)),
            learning_rate=float(p.get("learning_rate", 3e-4)),
            gamma=float(p.get("gamma", 0.99)),
            gae_lambda=float(p.get("gae_lambda", 0.95)),
            clip_range=float(p.get("clip_range", 0.2)),
            ent_coef=float(p.get("ent_coef", 0.01)),
            vf_coef=float(p.get("vf_coef", 0.5)),
            max_grad_norm=float(p.get("max_grad_norm", 0.5)),
            tensorboard_log=str(tb_log),
            seed=int(p.get("seed", 42)),
            verbose=1,
        )

    raise ValueError(f"Unsupported algorithm: {algo}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Train an autonomous racing agent on AAA-physics-core.")
    parser.add_argument("--config", type=str, default=None, help="Path to config.yaml")
    parser.add_argument("--url", type=str, default=None, help="Game URL (overrides config.yaml)")
    parser.add_argument("--algo", choices=["sac", "ppo"], default="sac", help="RL algorithm (default: sac)")
    parser.add_argument("--total-steps", type=int, default=50_000, help="Environment steps to train for")
    parser.add_argument("--resume", action="store_true", help="Resume from the latest checkpoint in ./checkpoints/")
    parser.add_argument("--seed", type=int, default=None, help="Random seed override")
    parser.add_argument("--easy-grass", dest="easy_grass", action=argparse.BooleanOptionalAction, default=None, help="Enable/disable easy grass")
    parser.add_argument("--racing-line", dest="racing_line", action=argparse.BooleanOptionalAction, default=None, help="Enable/disable racing line")
    parser.add_argument("--video-freq", type=int, default=0, help="Record a rendered WebGL video every N steps (e.g. 300; 0=off)")
    parser.add_argument("--video-steps", type=int, default=150, help="Max steps per recorded demo video")
    parser.add_argument("--video-dir", type=str, default="./videos/", help="Output directory for demo videos")
    args = parser.parse_args()

    cfg = load_config(args.config)
    ckpt_cfg = cfg["checkpointing"]
    norm_cfg = cfg["normalization"]

    save_dir = _resolve_dir(ckpt_cfg.get("save_path", "./checkpoints/"))
    tb_log = _resolve_dir(ckpt_cfg.get("tb_logs", "./tb_logs/"))
    monitor_dir = _resolve_dir(ckpt_cfg.get("monitor_dir", "./monitor_logs/"))
    prefix = str(ckpt_cfg.get("name_prefix", "browsergp_rl"))

    save_dir.mkdir(parents=True, exist_ok=True)
    tb_log.mkdir(parents=True, exist_ok=True)
    monitor_dir.mkdir(parents=True, exist_ok=True)

    def make_env():
        env = BrowserGPEnv(
            url=args.url,
            config_path=args.config,
            easy_grass=args.easy_grass,
            racing_line=args.racing_line,
        )
        return Monitor(env, str(monitor_dir))

    base_vec_env = DummyVecEnv([make_env])
    n_envs = base_vec_env.num_envs
    save_freq = max(int(ckpt_cfg.get("save_freq", 500)) // n_envs, 1)

    vec_env: VecNormalize | None = None
    model = None

    try:
        if args.resume:
            ckpt_path, steps = _find_latest_checkpoint(save_dir, prefix)
            vec_path, buf_path = _matching_sidecars(save_dir, prefix, steps)
            print(f"[resume] Loading checkpoint: {ckpt_path}")

            if vec_path is not None:
                vec_env = VecNormalize.load(str(vec_path), base_vec_env)
                vec_env.training = True
                vec_env.norm_reward = bool(norm_cfg.get("norm_reward", True))
                print(f"[resume] Loaded VecNormalize stats: {vec_path}")
            else:
                vec_env = VecNormalize(
                    base_vec_env,
                    norm_obs=bool(norm_cfg.get("norm_obs", True)),
                    norm_reward=bool(norm_cfg.get("norm_reward", True)),
                    clip_obs=float(norm_cfg.get("clip_obs", 10.0)),
                    clip_reward=float(norm_cfg.get("clip_reward", 10.0)),
                )

            cls = SAC if args.algo == "sac" else PPO
            model = cls.load(str(ckpt_path), env=vec_env, tensorboard_log=str(tb_log))
            if args.algo == "sac" and buf_path is not None:
                model.load_replay_buffer(str(buf_path))
                print(f"[resume] Loaded replay buffer: {buf_path} (size={model.replay_buffer.size()})")
            print(f"[resume] Continuing from num_timesteps={model.num_timesteps}")
        else:
            vec_env = VecNormalize(
                base_vec_env,
                norm_obs=bool(norm_cfg.get("norm_obs", True)),
                norm_reward=bool(norm_cfg.get("norm_reward", True)),
                clip_obs=float(norm_cfg.get("clip_obs", 10.0)),
                clip_reward=float(norm_cfg.get("clip_reward", 10.0)),
            )
            model = build_model(args.algo, vec_env, cfg, tb_log, args.seed)

        checkpoint_cb = CheckpointCallback(
            save_freq=save_freq,
            save_path=str(save_dir),
            name_prefix=prefix,
            save_replay_buffer=bool(ckpt_cfg.get("save_replay_buffer", True)) and args.algo == "sac",
            save_vecnormalize=bool(ckpt_cfg.get("save_vecnormalize", True)),
            verbose=1,
        )
        callbacks: list[BaseCallback] = [checkpoint_cb]
        if args.video_freq > 0:
            video_dir = _resolve_dir(args.video_dir)
            callbacks.append(
                VideoEvalCallback(
                    video_freq=args.video_freq,
                    video_dir=video_dir,
                    train_vec_env=vec_env,
                    url=args.url,
                    config_path=args.config,
                    easy_grass=args.easy_grass,
                    racing_line=args.racing_line,
                    max_video_steps=args.video_steps,
                )
            )

        model.learn(
            total_timesteps=int(args.total_steps),
            callback=CallbackList(callbacks),
            reset_num_timesteps=not args.resume,
            progress_bar=True,
        )

        final_model = save_dir / f"{prefix}_final.zip"
        final_vec = save_dir / f"{prefix}_final_vecnormalize.pkl"
        model.save(final_model)
        vec_env.save(str(final_vec))
        print(f"[done] Training finished at {model.num_timesteps} steps. Saved {final_model}")

    except KeyboardInterrupt:
        print("\n[interrupt] Caught KeyboardInterrupt, saving emergency checkpoint...")
        if model is not None and vec_env is not None:
            _save_emergency_checkpoint(model, vec_env, save_dir, prefix, args.algo)
    finally:
        if vec_env is not None:
            vec_env.close()
        else:
            base_vec_env.close()


if __name__ == "__main__":
    main()
