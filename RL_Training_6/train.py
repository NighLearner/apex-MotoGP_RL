"""Apex GP RL_Training_6 Trainer modeled directly on TrackMania_AI-main_new/RL_Trainer.py.

Matches AndrasGBX's TrackMania AI trainer:
  - Supports SAC, TD3, PPO, A2C (gamma=0.999 default)
  - Monitor wrapper + CheckpointCallback + LaptimeCallback + SaveReplayBufferCallback
  - Resumes automatically from best_model.zip / latest checkpoint + replay_buffer.pkl
  - Adds sticky forward-biased warmup for off-policy algos (SAC/TD3) so the replay buffer
    starts with real forward driving instead of stuck idling.
  - CLI matches Kaggle workflow:
      python train.py --algo sac --total-steps 250000
"""

from __future__ import annotations

import argparse
import os
import random
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import gymnasium as gym
import numpy as np
from stable_baselines3 import A2C, PPO, SAC, TD3
from stable_baselines3.common.callbacks import BaseCallback, CheckpointCallback
from stable_baselines3.common.monitor import Monitor
from stable_baselines3.common.noise import NormalActionNoise
from stable_baselines3.common.vec_env import DummyVecEnv, SubprocVecEnv

from browser_env import BrowserGPEnv, load_config

ALGOS = {"sac": SAC, "td3": TD3, "ppo": PPO, "a2c": A2C}


class StickyForwardWarmupWrapper(gym.ActionWrapper):
    """During the first `warmup_steps` calls, replace pure-random SAC/TD3 actions with
    sticky forward-biased [steer, gas_brake] actions so the replay buffer fills with real speed."""

    def __init__(
        self,
        env: gym.Env,
        warmup_steps: int = 4000,
        gas_prob: float = 0.85,
        steer_std: float = 0.35,
        hold_min: int = 4,
        hold_max: int = 12,
        seed: int = 42,
    ):
        super().__init__(env)
        self.warmup_steps = int(max(0, warmup_steps))
        self.gas_prob = float(gas_prob)
        self.steer_std = float(steer_std)
        self.hold_min = int(max(1, hold_min))
        self.hold_max = int(max(self.hold_min, hold_max))
        self._rng = random.Random(seed)
        self._np_rng = np.random.default_rng(seed)
        self._calls = 0
        self._hold_left = 0
        self._held_action = np.array([0.0, 1.0], dtype=np.float32)

    def _sample_sticky(self) -> np.ndarray:
        if self._hold_left <= 0:
            steer = float(np.clip(self._np_rng.normal(0.0, self.steer_std), -1.0, 1.0))
            if self._rng.random() < self.gas_prob:
                gas_brake = float(self._rng.uniform(0.55, 1.0))
            else:
                gas_brake = float(self._rng.uniform(-0.4, 0.2))
            self._held_action = np.array([steer, gas_brake], dtype=np.float32)
            self._hold_left = self._rng.randint(self.hold_min, self.hold_max)
        self._hold_left -= 1
        return self._held_action.copy()

    def action(self, action: np.ndarray) -> np.ndarray:
        self._calls += 1
        if self._calls <= self.warmup_steps:
            return self._sample_sticky()
        return action


class LaptimeCallback(BaseCallback):
    """Logs lap times to TensorBoard & stdout (copied from TrackMania RL_Trainer.py)."""

    def __init__(self, verbose: int = 0):
        super().__init__(verbose)
        self.best_lap_time: Optional[float] = None

    def _on_step(self) -> bool:
        infos = self.locals.get("infos") or []
        for info in infos:
            lt = info.get("lap_time")
            if lt is not None:
                lt_f = float(lt)
                self.logger.record("race/lap_time", lt_f)
                if self.best_lap_time is None or lt_f < self.best_lap_time:
                    self.best_lap_time = lt_f
                    self.logger.record("race/best_lap_time", lt_f)
                print(f"[lap] step={self.num_timesteps} lap_time={lt_f:.3f}s best={self.best_lap_time:.3f}s", flush=True)
        return True


class RacingStatsCallback(BaseCallback):
    """Tracks episode reward/dist/speed/wall-hits and saves best_model.zip on new best mean reward."""

    def __init__(self, best_model_path: Path, window: int = 10, verbose: int = 0):
        super().__init__(verbose)
        self.best_model_path = best_model_path
        self.window = max(1, int(window))
        self.ep_rewards: List[float] = []
        self.ep_dists: List[float] = []
        self.ep_speeds: List[float] = []
        self.ep_wall_hits: List[int] = []
        self.best_mean_rew: float = -float("inf")
        self._episodes_done: int = 0

    def _on_step(self) -> bool:
        dones = self.locals.get("dones")
        infos = self.locals.get("infos") or []
        if dones is None:
            return True
        for done, info in zip(dones, infos):
            if not done:
                continue
            self._episodes_done += 1
            ep = info.get("episode") or {}
            rew = float(ep.get("r", info.get("reward", 0.0)))
            dist = float(info.get("episode_dist", info.get("total_dist", 0.0)))
            avg_kmh = float(info.get("episode_avg_speed", info.get("avg_speed", 0.0))) * 3.6
            hits = int(info.get("wall_hits", 0))
            self.ep_rewards.append(rew)
            self.ep_dists.append(dist)
            self.ep_speeds.append(avg_kmh)
            self.ep_wall_hits.append(hits)

            recent_r = self.ep_rewards[-self.window :]
            mean_r = float(np.mean(recent_r))
            self.logger.record("race/ep_dist_m", dist)
            self.logger.record("race/ep_avg_kmh", avg_kmh)
            self.logger.record("race/ep_wall_hits", hits)
            self.logger.record("race/mean_reward_w", mean_r)

            if self._episodes_done % 5 == 0 or info.get("lap_time") is not None:
                print(
                    f"[ep {self._episodes_done:4d} | step {self.num_timesteps:7d}] "
                    f"dist={dist:6.1f}m | rew={rew:7.1f} | avg={avg_kmh:5.1f} km/h | "
                    f"hits={hits:3d} | flip={int(bool(info.get('flip', False)))}",
                    flush=True,
                )

            if len(recent_r) >= min(3, self.window) and mean_r > self.best_mean_rew:
                self.best_mean_rew = mean_r
                self.best_model_path.parent.mkdir(parents=True, exist_ok=True)
                self.model.save(str(self.best_model_path))
                print(f"[best] Saved {self.best_model_path} (mean_rew={mean_r:.2f})", flush=True)
        return True


class SaveReplayBufferCallback(BaseCallback):
    """Periodically saves replay buffer for off-policy resume (from TrackMania RL_Trainer.py)."""

    def __init__(self, save_path: Path, save_freq: int = 10000, verbose: int = 0):
        super().__init__(verbose)
        self.save_path = save_path
        self.save_freq = max(100, int(save_freq))

    def _on_step(self) -> bool:
        if self.num_timesteps % self.save_freq == 0:
            self.save_path.parent.mkdir(parents=True, exist_ok=True)
            self.model.save_replay_buffer(str(self.save_path))
            if self.verbose > 0:
                print(f"[replay] Saved replay buffer to {self.save_path}", flush=True)
        return True


class PrunedCheckpointCallback(CheckpointCallback):
    """CheckpointCallback that keeps only the most recent N checkpoint zips to protect disk quota."""

    def __init__(self, keep_last: int = 3, **kwargs: Any):
        super().__init__(**kwargs)
        self.keep_last = max(1, int(keep_last))

    def _on_step(self) -> bool:
        res = super()._on_step()
        if self.n_calls % self.save_freq == 0:
            save_dir = Path(self.save_path)
            zips = sorted(save_dir.glob(f"{self.name_prefix}_*_steps.zip"), key=lambda p: p.stat().st_mtime)
            for old in zips[: -self.keep_last]:
                try:
                    old.unlink()
                except OSError:
                    pass
        return res


def find_latest_checkpoint(ckpt_dir: Path, algo: str) -> Optional[Path]:
    best = ckpt_dir / "best_model.zip"
    if best.exists():
        return best
    zips = sorted(ckpt_dir.glob(f"{algo.upper()}_*_steps.zip"), key=lambda p: p.stat().st_mtime)
    return zips[-1] if zips else None


def make_env(
    rank: int,
    cfg_path: Optional[str],
    monitor_dir: Path,
    env_kwargs: Dict[str, Any],
    warmup_cfg: Optional[Dict[str, Any]],
    seed: int,
) -> Callable[[], gym.Env]:
    def _init() -> gym.Env:
        env: gym.Env = BrowserGPEnv(config_path=cfg_path, **env_kwargs)
        if warmup_cfg and warmup_cfg.get("enabled"):
            env = StickyForwardWarmupWrapper(
                env,
                warmup_steps=int(warmup_cfg.get("warmup_steps", 4000)),
                gas_prob=float(warmup_cfg.get("warmup_gas_prob", 0.85)),
                steer_std=float(warmup_cfg.get("warmup_steer_std", 0.35)),
                hold_min=int(warmup_cfg.get("warmup_hold_min", 4)),
                hold_max=int(warmup_cfg.get("warmup_hold_max", 12)),
                seed=seed + rank,
            )
        monitor_dir.mkdir(parents=True, exist_ok=True)
        env = Monitor(env, filename=str(monitor_dir / f"env_{rank}.monitor.csv"))
        return env

    return _init


def build_model(algo: str, vec_env: Any, cfg: Dict[str, Any], tb_dir: Path, device: str, seed: int):
    algo_cls = ALGOS[algo]
    hp = dict(cfg.get(algo, {}) or {})
    net_arch = hp.pop("net_arch", [256, 256])
    policy_kwargs = {"net_arch": net_arch}

    if algo == "sac":
        return algo_cls(
            "MlpPolicy",
            vec_env,
            learning_rate=float(hp.get("learning_rate", 3e-4)),
            buffer_size=int(hp.get("buffer_size", 200_000)),
            learning_starts=int(hp.get("learning_starts", 4000)),
            batch_size=int(hp.get("batch_size", 256)),
            tau=float(hp.get("tau", 0.005)),
            gamma=float(hp.get("gamma", 0.999)),
            train_freq=int(hp.get("train_freq", 1)),
            gradient_steps=int(hp.get("gradient_steps", 1)),
            ent_coef=hp.get("ent_coef", "auto"),
            policy_kwargs=policy_kwargs,
            tensorboard_log=str(tb_dir),
            device=device,
            seed=seed,
            verbose=1,
        )
    if algo == "td3":
        sigma = float(hp.pop("action_noise_sigma", 0.15))
        n_actions = vec_env.action_space.shape[-1]
        action_noise = NormalActionNoise(mean=np.zeros(n_actions), sigma=sigma * np.ones(n_actions))
        return algo_cls(
            "MlpPolicy",
            vec_env,
            learning_rate=float(hp.get("learning_rate", 3e-4)),
            buffer_size=int(hp.get("buffer_size", 200_000)),
            learning_starts=int(hp.get("learning_starts", 4000)),
            batch_size=int(hp.get("batch_size", 256)),
            tau=float(hp.get("tau", 0.005)),
            gamma=float(hp.get("gamma", 0.999)),
            train_freq=int(hp.get("train_freq", 1)),
            gradient_steps=int(hp.get("gradient_steps", 1)),
            action_noise=action_noise,
            policy_kwargs=policy_kwargs,
            tensorboard_log=str(tb_dir),
            device=device,
            seed=seed,
            verbose=1,
        )
    if algo == "ppo":
        return algo_cls(
            "MlpPolicy",
            vec_env,
            learning_rate=float(hp.get("learning_rate", 3e-4)),
            n_steps=int(hp.get("n_steps", 2048)),
            batch_size=int(hp.get("batch_size", 64)),
            n_epochs=int(hp.get("n_epochs", 10)),
            gamma=float(hp.get("gamma", 0.999)),
            gae_lambda=float(hp.get("gae_lambda", 0.95)),
            clip_range=float(hp.get("clip_range", 0.2)),
            ent_coef=float(hp.get("ent_coef", 0.0)),
            policy_kwargs=policy_kwargs,
            tensorboard_log=str(tb_dir),
            device=device,
            seed=seed,
            verbose=1,
        )
    # a2c
    return algo_cls(
        "MlpPolicy",
        vec_env,
        learning_rate=float(hp.get("learning_rate", 7e-4)),
        n_steps=int(hp.get("n_steps", 16)),
        gamma=float(hp.get("gamma", 0.999)),
        gae_lambda=float(hp.get("gae_lambda", 0.95)),
        ent_coef=float(hp.get("ent_coef", 0.0)),
        policy_kwargs=policy_kwargs,
        tensorboard_log=str(tb_dir),
        device=device,
        seed=seed,
        verbose=1,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Apex GP agent using TrackMania AI architecture")
    parser.add_argument("--algo", choices=sorted(ALGOS.keys()), default="sac")
    parser.add_argument("--total-steps", type=int, default=None)
    parser.add_argument("--n-envs", type=int, default=None)
    parser.add_argument("--url", type=str, default=None)
    parser.add_argument("--config", type=str, default=None)
    parser.add_argument("--device", type=str, default=None)
    parser.add_argument("--seed", type=int, default=None)
    parser.add_argument("--resume", action="store_true", help="Resume from best_model.zip / latest checkpoint")
    parser.add_argument("--no-flip", action="store_true", help="Disable TrackMania left/right mirror flip augmentation")
    parser.add_argument("--abs", dest="abs_flag", action="store_true", default=None)
    parser.add_argument("--no-abs", dest="abs_flag", action="store_false")
    parser.add_argument("--tc", dest="tc_flag", action="store_true", default=None)
    parser.add_argument("--no-tc", dest="tc_flag", action="store_false")
    parser.add_argument("--spawn", dest="spawn_flag", action="store_true", default=None)
    parser.add_argument("--no-spawn", dest="spawn_flag", action="store_false")
    parser.add_argument("--no-warmup", action="store_true", help="Disable sticky forward-biased warmup")
    args = parser.parse_args()

    cfg = load_config(args.config)
    tcfg = dict(cfg.get("training", {}) or {})
    ecfg = dict(cfg.get("exploration", {}) or {})

    algo = args.algo.lower()
    total_steps = int(args.total_steps if args.total_steps is not None else tcfg.get("total_steps", 250_000))
    n_envs = int(args.n_envs if args.n_envs is not None else tcfg.get("n_envs", 1))
    device = str(args.device if args.device is not None else tcfg.get("device", "auto"))
    seed = int(args.seed if args.seed is not None else tcfg.get("seed", 42))

    ckpt_dir = Path(str(tcfg.get("checkpoint_dir", "./checkpoints")))
    tb_dir = Path(str(tcfg.get("tb_log_dir", "./tb_logs")))
    mon_dir = Path(str(tcfg.get("monitor_dir", "./monitor_logs")))
    ckpt_dir.mkdir(parents=True, exist_ok=True)
    tb_dir.mkdir(parents=True, exist_ok=True)
    mon_dir.mkdir(parents=True, exist_ok=True)

    env_kwargs: Dict[str, Any] = {}
    if args.url:
        env_kwargs["url"] = args.url
    if args.no_flip:
        env_kwargs["flip_augmentation"] = False
    if args.abs_flag is not None:
        env_kwargs["abs_enabled"] = args.abs_flag
    if args.tc_flag is not None:
        env_kwargs["tc_enabled"] = args.tc_flag
    if args.spawn_flag is not None:
        env_kwargs["spawn_enabled"] = args.spawn_flag

    use_warmup = (
        algo in ("sac", "td3")
        and not args.resume
        and not args.no_warmup
        and bool(ecfg.get("warmup_forward_bias", True))
    )
    warmup_cfg = dict(ecfg, enabled=True) if use_warmup else None
    if warmup_cfg and n_envs > 1:
        warmup_cfg["warmup_steps"] = max(200, int(ecfg.get("warmup_steps", 4000)) // n_envs)

    env_fns = [make_env(i, args.config, mon_dir, env_kwargs, warmup_cfg, seed) for i in range(n_envs)]
    vec_env = SubprocVecEnv(env_fns) if n_envs > 1 else DummyVecEnv(env_fns)

    best_model_path = ckpt_dir / "best_model.zip"
    replay_path = ckpt_dir / "replay_buffer.pkl"
    ckpt_prefix = algo.upper()

    save_freq = max(500, int(tcfg.get("save_freq", 10_000)) // n_envs)
    callbacks: List[BaseCallback] = [
        PrunedCheckpointCallback(
            keep_last=int(tcfg.get("keep_last_checkpoints", 3)),
            save_freq=save_freq,
            save_path=str(ckpt_dir),
            name_prefix=ckpt_prefix,
        ),
        LaptimeCallback(),
        RacingStatsCallback(best_model_path=best_model_path, window=10),
    ]
    if algo in ("sac", "td3") and bool(tcfg.get("save_replay_buffer", True)):
        callbacks.append(
            SaveReplayBufferCallback(
                save_path=replay_path,
                save_freq=max(1000, int(tcfg.get("replay_buffer_freq", 10_000))),
                verbose=1,
            )
        )

    reset_timesteps = True
    model = None
    if args.resume:
        resume_path = find_latest_checkpoint(ckpt_dir, algo)
        if resume_path is not None:
            print(f"[resume] Loading {resume_path}", flush=True)
            model = ALGOS[algo].load(str(resume_path), env=vec_env, device=device, tensorboard_log=str(tb_dir))
            reset_timesteps = False
            if algo in ("sac", "td3") and replay_path.exists():
                print(f"[resume] Loading replay buffer {replay_path}", flush=True)
                model.load_replay_buffer(str(replay_path))
        else:
            print("[resume] No checkpoint found, starting fresh.", flush=True)

    if model is None:
        model = build_model(algo, vec_env, cfg, tb_dir, device, seed)

    print(
        f"[train] algo={algo.upper()} total_steps={total_steps} n_envs={n_envs} "
        f"device={device} obs_shape={vec_env.observation_space.shape} "
        f"action_shape={vec_env.action_space.shape} warmup={use_warmup}",
        flush=True,
    )

    try:
        model.learn(
            total_timesteps=total_steps,
            callback=callbacks,
            tb_log_name=f"{algo}_tm6",
            reset_num_timesteps=reset_timesteps,
            progress_bar=False,
        )
    except KeyboardInterrupt:
        print("\n[train] Interrupted — saving emergency checkpoint...", flush=True)
    finally:
        final_path = ckpt_dir / f"{ckpt_prefix}_final.zip"
        model.save(str(final_path))
        if algo in ("sac", "td3") and bool(tcfg.get("save_replay_buffer", True)):
            try:
                model.save_replay_buffer(str(replay_path))
            except Exception:
                pass
        print(f"[train] Saved final model to {final_path}", flush=True)
        vec_env.close()


if __name__ == "__main__":
    main()
