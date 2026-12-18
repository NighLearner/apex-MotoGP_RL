You are an expert Reinforcement Learning engineer. Build a complete, production-ready Python RL training pipeline in the current workspace to train a continuous-control autonomous racing agent on the stripped headless physics core (`AAA-physics-core`) of our Three.js racing game.

### 1. Project Architecture & Files to Create
Create a clean `rl_trainer/` directory containing:
- `requirements.txt`: `gymnasium`, `stable-baselines3[extra]`, `torch`, `playwright`, `numpy`, `tensorboard`, `pyyaml`.
- `config.yaml`: Centralized configuration for game URL, action/observation bounds, reward weights, and hyperparameters.
- `browser_env.py`: Custom `gymnasium.Env` wrapping Playwright + Chromium communicating synchronously with the game's `window.reset(seed)` and `window.step(action, ticks)` hooks.
- `train.py`: Main training script supporting fresh runs, automatic resume from the latest checkpoint, TensorBoard logging, and checkpointing strictly every **500 environment steps**.
- `eval.py`: Evaluation script that loads any saved checkpoint (`.zip` + matching `vecnormalize.pkl`), runs deterministic episodes, and prints lap time, average speed, off-track count, and total reward.

### 2. Environment Wrapper Requirements (`browser_env.py`)
- **Single-process & low-overhead:** Launch a single headless Chromium instance using Playwright (`--no-sandbox`, `--disable-dev-shm-usage`, `--disable-gpu`) and block non-essential network requests (`image`, `media`, `font`) via `page.route()`.
- **Observation Space (`Box`, `dtype=np.float32`):** Use a flat normalized vector in `[-1.0, 1.0]` returned by `window.reset()` / `window.step()` (speed, steering angle, yaw rate, slip angle, lateral offset from track centerline, heading error relative to track tangent, surface grip flag, and upcoming track curvature waypoints). Validate exact dimension and replace any `NaN`/`Inf` with safe bounds before returning.
- **Action Space (`Box`, `dtype=np.float32`):** Continuous 3D control mapped to `[-1.0, 1.0]`:
  - `action[0]`: steering (`-1` full left, `+1` full right)
  - `action[1]`: throttle (rescaled internally from `[-1, 1]` to `[0, 1]`)
  - `action[2]`: brake (rescaled internally from `[-1, 1]` to `[0, 1]`)
- **Step Contract:**
  - Call `page.evaluate("([a, t]) => window.step(a, t)", [action.tolist(), frame_skip])` with `frame_skip = 4` (so the agent makes decisions at ~15 Hz on a 60 Hz physics engine).
  - Return `(obs, float(reward), bool(terminated), bool(truncated), dict(info))`.
  - Include a clean `close()` method that closes the browser context, browser, and Playwright instance cleanly.
- **Validation:** Run `stable_baselines3.common.env_checker.check_env(env)` in a standalone `__main__` smoke test inside `browser_env.py` to confirm full Gymnasium compliance before training.

### 3. Algorithm & Hyperparameter Selection (`train.py`)
Use **SAC (Soft Actor-Critic)** from `stable-baselines3` (`MlpPolicy`) as the primary algorithm because it is off-policy, sample-efficient for single-process browser rollouts, and uses entropy regularization with squashed Gaussian actions for smooth continuous steering/throttle control.

Configure these exact hyperparameters in `config.yaml` and pass them into `SAC(...)`:
- `policy`: `"MlpPolicy"`
- `policy_kwargs`: `dict(net_arch=dict(pi=[256, 256], qf=[256, 256]))` (standard ReLU activation)
- `learning_rate`: `3e-4`
- `buffer_size`: `100_000` (sized safely for limited RAM / Kaggle T4 environments)
- `learning_starts`: `1_000` (random exploration warm-up before gradient updates)
- `batch_size`: `256`
- `tau`: `0.005` (soft target network update coefficient)
- `gamma`: `0.99` (long-horizon discount factor for braking before corners)
- `train_freq`: `(1, "step")`
- `gradient_steps`: `1`
- `ent_coef`: `"auto"` (automatic entropy temperature tuning)
- `target_entropy`: `"auto"`
- `use_sde`: `False` (use standard squashed Gaussian exploration; switch to `deterministic=True` during eval)
- `seed`: `42`

Wrap the environment with:
1. `Monitor(env, log_dir)` (to track episode rewards and lengths accurately)
2. `DummyVecEnv([make_env])`
3. `VecNormalize(vec_env, norm_obs=True, norm_reward=True, clip_obs=10.0, clip_reward=10.0)`

Also include an optional `--algo ppo` flag in `train.py` for fallback/comparison using:
- `n_steps=1024`, `batch_size=64`, `n_epochs=10`, `learning_rate=3e-4`, `gamma=0.99`, `gae_lambda=0.95`, `clip_range=0.2`, `ent_coef=0.01`, `vf_coef=0.5`, `max_grad_norm=0.5`.

### 4. Mandatory 500-Step Checkpointing & Resume Logic
- Configure `CheckpointCallback` from `stable_baselines3.common.callbacks`:
  - `save_freq = max(500 // n_envs, 1)` (guarantees a save every 500 total environment transitions).
  - `save_path = "./checkpoints/"`
  - `name_prefix = "browsergp_rl"`
  - `save_replay_buffer = True` (required for seamless SAC off-policy resuming)
  - `save_vecnormalize = True` (saves matching normalization stats alongside every checkpoint)
- Also attach a graceful `KeyboardInterrupt` / `try...finally` handler that saves an emergency checkpoint (`browsergp_rl_interrupted.zip`, replay buffer, and `vecnormalize.pkl`) and closes the browser cleanly so progress is never lost.
- Implement `--resume` CLI flag in `train.py`: automatically detects the highest-step checkpoint in `./checkpoints/`, loads the model weights, replay buffer, and matching `vecnormalize` statistics, and continues `model.learn(..., reset_num_timesteps=False)`.
- Enable TensorBoard logging (`tensorboard_log="./tb_logs/"`) and `progress_bar=True`.

### 5. Verification Checklist
Before finishing:
1. Run `python rl_trainer/browser_env.py` and confirm `check_env` passes with zero errors.
2. Run a short smoke test: `python rl_trainer/train.py --total-steps 1000 --url http://127.0.0.1:8000` and verify that `./checkpoints/` contains:
   - `browsergp_rl_500_steps.zip` + matching `vecnormalize` `.pkl` + replay buffer `.pkl`
   - `browsergp_rl_1000_steps.zip` + matching `vecnormalize` `.pkl` + replay buffer `.pkl`
3. Verify `--resume` loads the 1000-step checkpoint and advances cleanly without resetting step count.
4. Provide a concise summary of created files, exact run commands (local and Kaggle), and any assumptions made about the `window.reset()` / `window.step()` payload.
