"""Main SB3 SAC/PPO training script for RL_Trainer4:
- Sticky correlated random-key exploration during SAC warmup (`learning_starts`)
- 3-phase progressive curriculum (`0-30%`, `30-65%`, `65-100%`) with linear boundary interpolation
- Parallel Chromium envs, pruned checkpoints, TensorBoard racing breakdowns, and --resume support
"""

from __future__ import annotations

import argparse
from collections import defaultdict
from pathlib import Path
import re
from typing import Any

import cv2
import numpy as np
from stable_baselines3 import PPO, SAC
from stable_baselines3.common.callbacks import BaseCallback, CallbackList, CheckpointCallback
from stable_baselines3.common.monitor import Monitor
from stable_baselines3.common.vec_env import DummyVecEnv, SubprocVecEnv, VecNormalize

from browser_env import BrowserGPEnv, load_config

TRAINER_DIR = Path(__file__).resolve().parent


def _resolve_dir(raw_path: str) -> Path:
    p = Path(raw_path)
    return p if p.is_absolute() else (TRAINER_DIR / p).resolve()


# --------------------------------------------------------------------------- sticky SAC warmup
class RacingSAC(SAC):
    """SAC with temporally correlated (sticky) random-key warmup during `learning_starts`.

    At 50-62.5 Hz control, pure i.i.d. random sampling flips throttle/brake every 16 ms
    and keeps the car stationary. Holding random actions across `hold_min..hold_max` steps
    with a gentle forward throttle bias fills the replay buffer with real motion trajectories
    while storing the exact executed action in `replay_buffer`.
    """

    def __init__(
        self,
        *args: Any,
        sticky_random: bool = True,
        hold_min: int = 10,
        hold_max: int = 24,
        throttle_prob: float = 0.65,
        **kwargs: Any,
    ) -> None:
        super().__init__(*args, **kwargs)
        self.sticky_random = bool(sticky_random)
        self.hold_min = max(1, int(hold_min))
        self.hold_max = max(self.hold_min, int(hold_max))
        self.throttle_prob = float(np.clip(throttle_prob, 0.0, 1.0))
        self._rng = np.random.default_rng(self.seed if isinstance(self.seed, int) else 42)
        self._sticky_actions: np.ndarray | None = None
        self._sticky_ttl: np.ndarray | None = None

    def _draw_explore_action(self) -> np.ndarray:
        act = self.action_space.sample().astype(np.float32)
        # In 2D steer_accel mode, bias segment selection toward pressing forward accel
        # while still sampling negative accel (braking/coasting) to explore deceleration.
        if act.shape == (2,):
            act[0] = float(self._rng.uniform(-0.85, 0.85))
            if self._rng.random() < self.throttle_prob:
                act[1] = float(self._rng.uniform(0.20, 1.0))
            else:
                act[1] = float(self._rng.uniform(-1.0, 0.20))
        return act

    def _sample_action(
        self,
        learning_starts: int,
        action_noise: Any = None,
        n_envs: int = 1,
    ) -> tuple[np.ndarray, np.ndarray]:
        if self.sticky_random and self.num_timesteps < learning_starts and not (self.use_sde and self.use_sde_at_warmup):
            if self._sticky_actions is None or len(self._sticky_actions) != n_envs:
                self._sticky_actions = np.zeros((n_envs, *self.action_space.shape), dtype=np.float32)
                self._sticky_ttl = np.zeros(n_envs, dtype=np.int32)
            assert self._sticky_ttl is not None
            for i in range(n_envs):
                if self._sticky_ttl[i] <= 0:
                    self._sticky_actions[i] = self._draw_explore_action()
                    self._sticky_ttl[i] = int(self._rng.integers(self.hold_min, self.hold_max + 1))
                self._sticky_ttl[i] -= 1

            env_action = self._sticky_actions.copy()
            buffer_action = self.policy.unscale_action(env_action)
            return env_action, buffer_action
        return super()._sample_action(learning_starts, action_noise, n_envs)


# --------------------------------------------------------------------------- resume helpers
def _find_latest_checkpoint(save_dir: Path, prefix: str) -> tuple[Path, int | str]:
    pattern = re.compile(rf"^{re.escape(prefix)}_(\d+)_steps\.zip$")
    candidates: list[tuple[float, Path, int | str]] = []
    best_steps, best_path = -1, None
    for p in save_dir.glob(f"{prefix}_*_steps.zip"):
        m = pattern.match(p.name)
        if m and int(m.group(1)) > best_steps:
            best_steps, best_path = int(m.group(1)), p
    if best_path is not None:
        candidates.append((best_path.stat().st_mtime, best_path, best_steps))
    for tag in ("interrupted", "final"):
        p = save_dir / f"{prefix}_{tag}.zip"
        if p.exists():
            candidates.append((p.stat().st_mtime, p, tag))
    if not candidates:
        raise FileNotFoundError(
            f"No checkpoints ('{prefix}_*_steps.zip', '{prefix}_interrupted.zip', '{prefix}_final.zip') in {save_dir}"
        )
    _, path, tag = max(candidates, key=lambda c: c[0])
    return path, tag


def _matching_sidecars(save_dir: Path, prefix: str, tag: int | str) -> tuple[Path | None, Path | None]:
    if isinstance(tag, int):
        vec_p = save_dir / f"{prefix}_vecnormalize_{tag}_steps.pkl"
        buf_p = save_dir / f"{prefix}_replay_buffer_{tag}_steps.pkl"
    else:
        vec_p = save_dir / f"{prefix}_{tag}_vecnormalize.pkl"
        buf_p = save_dir / f"{prefix}_{tag}_replay_buffer.pkl"
    return (vec_p if vec_p.exists() else None), (buf_p if buf_p.exists() else None)


def _save_checkpoint_set(model: Any, vec_env: VecNormalize, save_dir: Path, prefix: str, tag: str, algo: str) -> Path:
    save_dir.mkdir(parents=True, exist_ok=True)
    model_path = save_dir / f"{prefix}_{tag}.zip"
    model.save(model_path)
    vec_env.save(str(save_dir / f"{prefix}_{tag}_vecnormalize.pkl"))
    if algo == "sac" and hasattr(model, "save_replay_buffer"):
        model.save_replay_buffer(save_dir / f"{prefix}_{tag}_replay_buffer.pkl")
    return model_path


# --------------------------------------------------------------------------- callbacks
class PrunedCheckpointCallback(CheckpointCallback):
    """CheckpointCallback keeping only the newest `keep_last` checkpoints + sidecars."""

    def __init__(self, *args: Any, keep_last: int = 3, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.keep_last = int(keep_last)

    def _on_step(self) -> bool:
        ok = super()._on_step()
        if self.keep_last > 0 and self.n_calls % self.save_freq == 0:
            self._prune()
        return ok

    def _prune(self) -> None:
        save_dir = Path(self.save_path)
        pat = re.compile(rf"^{re.escape(self.name_prefix)}_(\d+)_steps\.zip$")
        steps = sorted(int(m.group(1)) for p in save_dir.glob(f"{self.name_prefix}_*_steps.zip") if (m := pat.match(p.name)))
        for s in steps[: -self.keep_last]:
            for name in (
                f"{self.name_prefix}_{s}_steps.zip",
                f"{self.name_prefix}_replay_buffer_{s}_steps.pkl",
                f"{self.name_prefix}_vecnormalize_{s}_steps.pkl",
            ):
                try:
                    (save_dir / name).unlink(missing_ok=True)
                except OSError:
                    pass


class LinearCurriculumCallback(BaseCallback):
    """Updates every worker env continuously using linear phase-boundary interpolation."""

    def __init__(
        self,
        total_steps: int,
        update_freq: int = 250,
        verbose: int = 1,
    ) -> None:
        super().__init__(verbose=verbose)
        self.total_steps = max(1, int(total_steps))
        self.update_freq = max(1, int(update_freq))
        self._last_logged_int_phase = -1
        self._last_update_step = -1

    def _sync(self, force: bool = False) -> None:
        if not force and (self.num_timesteps - self._last_update_step) < self.update_freq:
            return
        self._last_update_step = self.num_timesteps
        phases = self.training_env.env_method("set_curriculum_step", self.num_timesteps, self.total_steps)
        cur_phase = float(phases[0]) if phases else 1.0
        self.logger.record("curriculum/phase", cur_phase)
        int_phase = int(round(cur_phase))
        if self.verbose and int_phase != self._last_logged_int_phase:
            self._last_logged_int_phase = int_phase
            print(f"[curriculum] phase={cur_phase:.2f} at step {self.num_timesteps}/{self.total_steps}")

    def _on_training_start(self) -> None:
        self._sync(force=True)

    def _on_step(self) -> bool:
        self._sync(force=False)
        return True


class RacingStatsCallback(BaseCallback):
    """Logs per-episode reward-term breakdown and driving metrics to TensorBoard."""

    def __init__(self) -> None:
        super().__init__(verbose=0)
        self._acc: dict[int, dict[str, float]] = {}

    def _on_step(self) -> bool:
        infos = self.locals.get("infos") or []
        dones = self.locals.get("dones")
        if dones is None:
            return True
        for i, info in enumerate(infos):
            acc = self._acc.setdefault(i, defaultdict(float))
            for k, v in (info.get("reward_terms") or {}).items():
                acc[k] += float(v)
            if bool(dones[i]):
                for k, v in acc.items():
                    self.logger.record_mean(f"racing_terms/{k}", v)
                self.logger.record_mean("racing/avg_speed_kmh", float(info.get("avg_speed", 0.0)) * 3.6)
                self.logger.record_mean("racing/total_dist_m", float(info.get("total_dist", 0.0)))
                self.logger.record_mean("racing/off_track_count", float(info.get("off_track_count", 0)))
                self.logger.record_mean("racing/laps", float(info.get("lap", 0)))
                acc.clear()
        return True


class VideoEvalCallback(BaseCallback):
    """Records a deterministic WebGL rollout video every `video_freq` training steps."""

    def __init__(
        self,
        video_freq: int,
        video_dir: Path,
        train_vec_env: VecNormalize,
        curriculum_total_steps: int,
        url: str | None,
        config_path: str | None,
        easy_grass: bool | None,
        racing_line: bool | None,
        max_video_steps: int = 300,
        fps: int = 20,
    ) -> None:
        super().__init__(verbose=1)
        self.video_freq = int(video_freq)
        self.video_dir = video_dir
        self.train_vec_env = train_vec_env
        self.curriculum_total_steps = curriculum_total_steps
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
        cur_phase = self._raw_env.set_curriculum_step(step_num, self.curriculum_total_steps)
        self.video_dir.mkdir(parents=True, exist_ok=True)
        out_path = self.video_dir / f"step_{step_num:06d}.mp4"

        obs_raw, info = self._raw_env.reset(seed=42)
        frames: list[np.ndarray] = []
        ep_reward = 0.0
        for ep_step in range(self.max_video_steps):
            obs_batch = self.train_vec_env.normalize_obs(obs_raw[np.newaxis, :])
            action, _ = self.model.predict(obs_batch, deterministic=True)
            obs_raw, r, term, trunc, info = self._raw_env.step(action[0])
            ep_reward += float(r)
            spd_kmh = float(info.get("speed", 0.0)) * 3.6
            hud = [
                f"Step: {step_num} (Phase {cur_phase:.2f}) | Rollout: {ep_step + 1}/{self.max_video_steps} | R: {ep_reward:+.1f}",
                f"Speed: {spd_kmh:5.1f} km/h | d: {float(info.get('d', 0.0)):+5.2f}m | Off: {int(info.get('off_track_count', 0))}",
                f"Steer: {float(info.get('steer_cmd', 0.0)):+5.2f} | Thr: {float(info.get('throttle_cmd', 0.0)) * 100:4.0f}% | Brk: {float(info.get('brake_cmd', 0.0)) * 100:4.0f}%",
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
                f"phase={cur_phase:.2f}, reward={ep_reward:.2f}, "
                f"avg_speed={float(info.get('avg_speed', 0.0)) * 3.6:.1f} km/h)"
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


# --------------------------------------------------------------------------- builders
def build_model(algo: str, vec_env: VecNormalize, cfg: dict[str, Any], tb_log: Path, seed_override: int | None):
    if algo == "sac":
        s = dict(cfg["sac"])
        exp = dict(cfg.get("exploration", {}))
        if seed_override is not None:
            s["seed"] = seed_override
        train_freq = tuple(s["train_freq"]) if isinstance(s.get("train_freq"), list) else s.get("train_freq", (1, "step"))
        return RacingSAC(
            policy=s.get("policy", "MlpPolicy"),
            env=vec_env,
            learning_rate=float(s.get("learning_rate", 3e-4)),
            buffer_size=int(s.get("buffer_size", 500_000)),
            learning_starts=int(s.get("learning_starts", 2_000)),
            batch_size=int(s.get("batch_size", 256)),
            tau=float(s.get("tau", 0.005)),
            gamma=float(s.get("gamma", 0.995)),
            train_freq=train_freq,
            gradient_steps=int(s.get("gradient_steps", 1)),
            ent_coef=s.get("ent_coef", "auto_0.3"),
            target_entropy=s.get("target_entropy", "auto"),
            use_sde=bool(s.get("use_sde", True)),
            sde_sample_freq=int(s.get("sde_sample_freq", 4)),
            policy_kwargs=s.get("policy_kwargs", {"net_arch": {"pi": [256, 256], "qf": [256, 256]}}),
            tensorboard_log=str(tb_log),
            seed=int(s.get("seed", 42)),
            sticky_random=bool(exp.get("sticky_random", True)),
            hold_min=int(exp.get("hold_min", 10)),
            hold_max=int(exp.get("hold_max", 24)),
            throttle_prob=float(exp.get("throttle_prob", 0.65)),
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
            batch_size=int(p.get("batch_size", 256)),
            n_epochs=int(p.get("n_epochs", 10)),
            learning_rate=float(p.get("learning_rate", 3e-4)),
            gamma=float(p.get("gamma", 0.995)),
            gae_lambda=float(p.get("gae_lambda", 0.95)),
            clip_range=float(p.get("clip_range", 0.2)),
            ent_coef=float(p.get("ent_coef", 0.005)),
            vf_coef=float(p.get("vf_coef", 0.5)),
            max_grad_norm=float(p.get("max_grad_norm", 0.5)),
            policy_kwargs=p.get("policy_kwargs", None),
            tensorboard_log=str(tb_log),
            seed=int(p.get("seed", 42)),
            verbose=1,
        )

    raise ValueError(f"Unsupported algorithm: {algo}")


def make_env_fn(rank: int, args: argparse.Namespace, monitor_dir: Path):
    def _init():
        env = BrowserGPEnv(
            url=args.url,
            config_path=args.config,
            easy_grass=args.easy_grass,
            racing_line=args.racing_line,
        )
        return Monitor(env, str(monitor_dir / f"env{rank}"))

    return _init


def wrap_vecnormalize(base_vec_env: Any, norm_cfg: dict[str, Any]) -> VecNormalize:
    return VecNormalize(
        base_vec_env,
        norm_obs=bool(norm_cfg.get("norm_obs", False)),
        norm_reward=bool(norm_cfg.get("norm_reward", False)),
        clip_obs=float(norm_cfg.get("clip_obs", 10.0)),
        clip_reward=float(norm_cfg.get("clip_reward", 10.0)),
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Train RL_Trainer4 (3-phase linear curriculum, 62.5 Hz control).")
    parser.add_argument("--config", type=str, default=None, help="Path to config.yaml")
    parser.add_argument("--url", type=str, default=None, help="Game URL (overrides config.yaml)")
    parser.add_argument("--algo", choices=["sac", "ppo"], default="sac", help="RL algorithm (default: sac)")
    parser.add_argument("--total-steps", type=int, default=250_000, help="Environment steps to train for (additional when --resume)")
    parser.add_argument("--n-envs", type=int, default=None, help="Parallel browser envs (default: env.n_envs from config)")
    parser.add_argument("--resume", action="store_true", help="Resume from latest checkpoint in ./checkpoints/")
    parser.add_argument("--seed", type=int, default=None, help="Random seed override")
    parser.add_argument("--easy-grass", dest="easy_grass", action=argparse.BooleanOptionalAction, default=None, help="Enable/disable easy grass")
    parser.add_argument("--racing-line", dest="racing_line", action=argparse.BooleanOptionalAction, default=None, help="Enable/disable racing line")
    parser.add_argument("--video-freq", type=int, default=0, help="Record rendered WebGL video every N steps (0=off)")
    parser.add_argument("--video-steps", type=int, default=300, help="Max steps per recorded demo video")
    parser.add_argument("--video-dir", type=str, default="./videos/", help="Output directory for demo videos")
    args = parser.parse_args()

    cfg = load_config(args.config)
    ckpt_cfg = cfg["checkpointing"]
    norm_all = cfg["normalization"]
    norm_cfg = norm_all.get(args.algo, norm_all)
    cur_cfg = cfg.get("curriculum", {})
    curriculum_total = int(cur_cfg.get("total_steps", args.total_steps))

    save_dir = _resolve_dir(ckpt_cfg.get("save_path", "./checkpoints/"))
    tb_log = _resolve_dir(ckpt_cfg.get("tb_logs", "./tb_logs/"))
    monitor_dir = _resolve_dir(ckpt_cfg.get("monitor_dir", "./monitor_logs/"))
    prefix = str(ckpt_cfg.get("name_prefix", "browsergp_rl"))

    save_dir.mkdir(parents=True, exist_ok=True)
    tb_log.mkdir(parents=True, exist_ok=True)
    monitor_dir.mkdir(parents=True, exist_ok=True)

    n_envs = max(int(args.n_envs if args.n_envs is not None else cfg["env"].get("n_envs", 1)), 1)
    env_fns = [make_env_fn(i, args, monitor_dir) for i in range(n_envs)]
    base_vec_env = SubprocVecEnv(env_fns) if n_envs > 1 else DummyVecEnv(env_fns)
    print(
        f"[setup] algo={args.algo} n_envs={n_envs} frame_skip={cfg['env'].get('frame_skip', 1)} "
        f"gamma={cfg[args.algo].get('gamma', 0.995)} curriculum_total={curriculum_total} "
        f"fractions={cur_cfg.get('phase_fractions', [0.30, 0.65, 1.00])} blend_steps={cur_cfg.get('blend_steps', 15000)}"
    )

    save_freq = max(int(ckpt_cfg.get("save_freq", 10_000)) // n_envs, 1)

    vec_env: VecNormalize | None = None
    model = None

    try:
        if args.resume:
            ckpt_path, tag = _find_latest_checkpoint(save_dir, prefix)
            vec_path, buf_path = _matching_sidecars(save_dir, prefix, tag)
            print(f"[resume] Loading checkpoint: {ckpt_path}")

            if vec_path is not None:
                vec_env = VecNormalize.load(str(vec_path), base_vec_env)
                vec_env.training = True
                vec_env.norm_reward = bool(norm_cfg.get("norm_reward", False))
                print(f"[resume] Loaded VecNormalize stats: {vec_path}")
            else:
                vec_env = wrap_vecnormalize(base_vec_env, norm_cfg)

            cls = RacingSAC if args.algo == "sac" else PPO
            model = cls.load(str(ckpt_path), env=vec_env, tensorboard_log=str(tb_log))
            if args.algo == "sac" and buf_path is not None:
                model.load_replay_buffer(str(buf_path))
                print(f"[resume] Loaded replay buffer: {buf_path} (size={model.replay_buffer.size()})")
            print(f"[resume] Continuing from num_timesteps={model.num_timesteps}")
        else:
            vec_env = wrap_vecnormalize(base_vec_env, norm_cfg)
            model = build_model(args.algo, vec_env, cfg, tb_log, args.seed)

        checkpoint_cb = PrunedCheckpointCallback(
            save_freq=save_freq,
            save_path=str(save_dir),
            name_prefix=prefix,
            save_replay_buffer=bool(ckpt_cfg.get("save_replay_buffer", True)) and args.algo == "sac",
            save_vecnormalize=bool(ckpt_cfg.get("save_vecnormalize", True)),
            verbose=1,
            keep_last=int(ckpt_cfg.get("keep_last", 3)),
        )

        callbacks: list[BaseCallback] = [checkpoint_cb, RacingStatsCallback()]

        if bool(cur_cfg.get("enabled", True)):
            callbacks.append(LinearCurriculumCallback(total_steps=curriculum_total, update_freq=250))

        if args.video_freq > 0:
            callbacks.append(
                VideoEvalCallback(
                    video_freq=args.video_freq,
                    video_dir=_resolve_dir(args.video_dir),
                    train_vec_env=vec_env,
                    curriculum_total_steps=curriculum_total,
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

        final_path = _save_checkpoint_set(model, vec_env, save_dir, prefix, "final", args.algo)
        print(f"[done] Training finished at {model.num_timesteps} steps. Saved {final_path}")

    except KeyboardInterrupt:
        print("\n[interrupt] Caught KeyboardInterrupt, saving emergency checkpoint...")
        if model is not None and vec_env is not None:
            path = _save_checkpoint_set(model, vec_env, save_dir, prefix, "interrupted", args.algo)
            print(f"[emergency] Saved interrupted checkpoint to {path}")
    finally:
        if vec_env is not None:
            vec_env.close()
        else:
            base_vec_env.close()


if __name__ == "__main__":
    main()
