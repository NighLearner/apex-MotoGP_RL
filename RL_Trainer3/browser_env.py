"""Gymnasium environment wrapping AAA-physics-core in headless Chromium via Playwright."""

from __future__ import annotations

import argparse
from pathlib import Path
import re
from typing import Any

import cv2
import gymnasium as gym
from gymnasium import spaces
import numpy as np
from playwright.sync_api import Browser, BrowserContext, Page, Playwright, sync_playwright
import yaml

DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent / "config.yaml"
BLOCKED_RESOURCE_TYPES = {"image", "media", "font"}

_SHARED_PLAYWRIGHT: Playwright | None = None
_ACTIVE_ENV_COUNT = 0


def _acquire_playwright() -> Playwright:
    """Share one sync_playwright instance per process to allow concurrent envs."""
    global _SHARED_PLAYWRIGHT, _ACTIVE_ENV_COUNT
    if _SHARED_PLAYWRIGHT is None:
        _SHARED_PLAYWRIGHT = sync_playwright().start()
    _ACTIVE_ENV_COUNT += 1
    return _SHARED_PLAYWRIGHT


def _release_playwright() -> None:
    """Stop shared Playwright instance once the last active env closes."""
    global _SHARED_PLAYWRIGHT, _ACTIVE_ENV_COUNT
    _ACTIVE_ENV_COUNT = max(0, _ACTIVE_ENV_COUNT - 1)
    if _ACTIVE_ENV_COUNT == 0 and _SHARED_PLAYWRIGHT is not None:
        try:
            _SHARED_PLAYWRIGHT.stop()
        except Exception:
            pass
        _SHARED_PLAYWRIGHT = None


def load_config(config_path: str | Path | None = None) -> dict[str, Any]:
    path = Path(config_path) if config_path else DEFAULT_CONFIG_PATH
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f)


class BrowserGPEnv(gym.Env):
    """Continuous-control Gymnasium environment for Browser GP (AAA-physics-core).

    Action modes
    ------------
    steer_accel (default): policy emits [steer, accel] in [-1, 1].
        accel > 0            -> throttle = accel, brake = 0
        -brake_deadzone..0   -> coast
        accel < -deadzone    -> brake ramps 0..1, throttle = 0
        The two pedals are never pressed together, and an untrained policy (mean ~0) coasts
        instead of standing on the brake.
    raw3: policy emits [steer, throttle, brake] directly (the original behaviour).

    Curriculum
    ----------
    5-phase dense-reward curriculum. `env.set_phase(n)` (called by CurriculumCallback in
    train.py) switches the reward profile to phase `n` (1-based). Weights for each phase
    live under `phase_weights[<phase>]` in config.yaml.
    """

    metadata = {"render_modes": ["none"]}

    def __init__(
        self,
        url: str | None = None,
        config_path: str | Path | None = None,
        frame_skip: int | None = None,
        max_episode_steps: int | None = None,
        easy_grass: bool | None = None,
        racing_line: bool | None = None,
        render_webgl: bool = False,
        action_mode: str | None = None,
    ) -> None:
        super().__init__()
        self.cfg = load_config(config_path)
        env_cfg = self.cfg["env"]
        obs_bounds = self.cfg.get("obs_bounds", {})
        act_bounds = self.cfg.get("action_bounds", {})

        raw_url = url or env_cfg["url"]
        if render_webgl:
            raw_url = re.sub(
                r"([?&])headless(=[^&]*)?(&|$)",
                lambda m: m.group(1) if m.group(3) else "",
                raw_url,
            ).rstrip("?&")
        self.url = raw_url
        self.render_webgl = bool(render_webgl)
        self.frame_skip = int(frame_skip if frame_skip is not None else env_cfg.get("frame_skip", 4))
        self.obs_dim = int(env_cfg.get("obs_dim", 16))
        self.js_action_dim = int(env_cfg.get("action_dim", 3))
        self.max_episode_steps = int(
            max_episode_steps if max_episode_steps is not None else env_cfg.get("max_episode_steps", 2000)
        )
        self.page_timeout_ms = int(env_cfg.get("page_timeout_ms", 30000))
        self.boot_timeout_ms = int(env_cfg.get("boot_timeout_ms", 30000))
        self.easy_grass = bool(easy_grass if easy_grass is not None else env_cfg.get("easy_grass", True))
        self.racing_line = bool(racing_line if racing_line is not None else env_cfg.get("racing_line", True))
        self.terminate_on_off_track = bool(env_cfg.get("terminate_on_off_track", False))
        self.use_js_reward = bool(env_cfg.get("use_js_reward", False))
        self.reward_weights = self.cfg.get("reward_weights", {})

        # Curriculum state
        cur = self.cfg.get("curriculum", {})
        self.n_phases = max(1, int(cur.get("phases", 5)))
        self.phase = int(np.clip(int(env_cfg.get("phase", 1)), 1, self.n_phases))

        self.action_mode = str(action_mode or env_cfg.get("action_mode", "steer_accel"))
        if self.action_mode not in ("steer_accel", "raw3"):
            raise ValueError(f"action_mode must be 'steer_accel' or 'raw3', got {self.action_mode!r}")
        if self.action_mode == "steer_accel" and self.js_action_dim != 3:
            raise ValueError("steer_accel mode needs env.action_dim == 3 ([steer, throttle, brake] in JS)")
        self.pedal_encoding = str(env_cfg.get("pedal_encoding", "signed"))
        if self.pedal_encoding not in ("signed", "unit"):
            raise ValueError(f"pedal_encoding must be 'signed' or 'unit', got {self.pedal_encoding!r}")
        self.brake_deadzone = float(np.clip(float(env_cfg.get("brake_deadzone", 0.25)), 0.0, 0.9))
        self.action_dim = 2 if self.action_mode == "steer_accel" else self.js_action_dim

        self.obs_low = float(obs_bounds.get("low", -1.0))
        self.obs_high = float(obs_bounds.get("high", 1.0))
        self.act_low = float(act_bounds.get("low", -1.0))
        self.act_high = float(act_bounds.get("high", 1.0))

        self.observation_space = spaces.Box(
            low=self.obs_low,
            high=self.obs_high,
            shape=(self.obs_dim,),
            dtype=np.float32,
        )
        self.action_space = spaces.Box(
            low=self.act_low,
            high=self.act_high,
            shape=(self.action_dim,),
            dtype=np.float32,
        )

        self._playwright: Playwright | None = None
        self._browser: Browser | None = None
        self._context: BrowserContext | None = None
        self._page: Page | None = None
        self._step_count = 0
        self._launched = False

    # ------------------------------------------------------------------ curriculum
    def set_phase(self, phase: int) -> None:
        """Called by CurriculumCallback in train.py. 1-based phase index."""
        self.phase = int(np.clip(int(phase), 1, self.n_phases))

    def _phase_weights(self) -> dict[str, float]:
        """Merge shared reward_weights with the block for the current phase."""
        phase_weights = self.cfg.get("phase_weights", {})
        block = phase_weights.get(str(self.phase))
        if block is None:
            block = phase_weights.get(self.phase, {})
        w = dict(self.reward_weights)
        if block:
            w.update(block)
        return w

    # ------------------------------------------------------------------ browser
    def _ensure_browser(self) -> Page:
        if self._launched and self._page is not None:
            return self._page

        self._playwright = _acquire_playwright()
        launch_args = ["--no-sandbox", "--disable-dev-shm-usage"]
        if self.render_webgl:
            launch_args.extend([
                "--enable-webgl",
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
            ])
            viewport = {"width": 960, "height": 540}
        else:
            launch_args.append("--disable-gpu")
            viewport = {"width": 800, "height": 600}

        self._browser = self._playwright.chromium.launch(headless=True, args=launch_args)
        self._context = self._browser.new_context(viewport=viewport)
        self._page = self._context.new_page()
        self._page.set_default_timeout(self.page_timeout_ms)

        def _route_handler(route) -> None:
            if route.request.resource_type in BLOCKED_RESOURCE_TYPES:
                route.abort()
            else:
                route.continue_()

        self._page.route("**/*", _route_handler)
        self._page.goto(self.url, wait_until="domcontentloaded", timeout=self.boot_timeout_ms)
        self._page.wait_for_function(
            "() => typeof window.reset === 'function' && typeof window.step === 'function'",
            timeout=self.boot_timeout_ms,
        )
        self._launched = True
        return self._page

    # ------------------------------------------------------------------ obs / action
    def _sanitize_obs(self, raw_obs: Any) -> np.ndarray:
        obs = np.asarray(raw_obs, dtype=np.float32).reshape(-1)
        if obs.shape != (self.obs_dim,):
            raise ValueError(f"Expected observation shape ({self.obs_dim},), got {obs.shape}")
        obs = np.nan_to_num(obs, nan=0.0, posinf=self.obs_high, neginf=self.obs_low)
        return np.clip(obs, self.obs_low, self.obs_high).astype(np.float32)

    def _to_js_action(self, act: np.ndarray) -> tuple[np.ndarray, tuple[float, float, float]]:
        """Map the policy action to what window.step() expects.

        Returns (js_action, (steer, throttle01, brake01)); the second element is for logging/HUD.
        """
        if self.action_mode == "raw3":
            steer = float(act[0])
            if self.pedal_encoding == "signed":
                thr01, brk01 = (float(act[1]) + 1.0) * 0.5, (float(act[2]) + 1.0) * 0.5
            else:
                thr01, brk01 = float(act[1]), float(act[2])
            return act.astype(np.float32), (
                steer,
                float(np.clip(thr01, 0, 1)),
                float(np.clip(brk01, 0, 1)),
            )

        steer = float(act[0])
        accel = float(act[1])
        throttle = float(np.clip(accel, 0.0, 1.0))
        dz = self.brake_deadzone
        brake = float(np.clip((-accel - dz) / (1.0 - dz), 0.0, 1.0))
        if self.pedal_encoding == "signed":
            js = [steer, 2.0 * throttle - 1.0, 2.0 * brake - 1.0]
        else:
            js = [steer, throttle, brake]
        return np.asarray(js, dtype=np.float32), (steer, throttle, brake)

    # ------------------------------------------------------------------ reward
    def _compute_reward(
        self,
        info: dict[str, Any],
        js_reward: float,
        terminated: bool,
        throttle_cmd: float = 0.0,
        steer_cmd: float = 0.0,
    ) -> tuple[float, dict[str, float]]:
        """Phase-based dense reward. Returns (total_reward, term_breakdown).

        Phase weights come from `phase_weights[<self.phase>]` in config.yaml. Any key not
        present in the phase block defaults to 0.0. Constants (ds_clip, speed_norm,
        idle_speed) come from the shared `reward_weights` block.
        """
        if self.use_js_reward:
            r = float(js_reward) if np.isfinite(js_reward) else 0.0
            return r, {"js_reward": r}

        w = self._phase_weights()

        ds = float(np.clip(
            float(info.get("ds", 0.0)),
            -float(w.get("ds_clip", 10.0)),
            float(w.get("ds_clip", 10.0)),
        ))
        vx = float(info.get("vx", 0.0))
        speed = float(info.get("speed", abs(vx)))
        half_w = max(float(info.get("half_w", 6.0)), 1.0)
        lat_norm = min(abs(float(info.get("d", 0.0))) / half_w, 2.0)
        heading_err = float(info.get("heading_err", 0.0))
        off_track = bool(info.get("off_track", False))
        hit = min(max(float(info.get("hit", 0.0)), 0.0), 3.0)
        steer_delta = min(max(float(info.get("steer_delta", 0.0)), 0.0), 2.0)
        lap_completed = bool(info.get("lap_completed", False))

        v_norm = max(float(w.get("speed_norm", 80.0)), 1e-6)
        speed_mag = max(abs(vx), speed)
        speed_frac = float(np.clip(speed_mag / v_norm, 0.0, 1.0))
        forward_frac = float(np.clip(vx / v_norm, 0.0, 1.0))
        reverse_frac = float(np.clip(-vx / v_norm, 0.0, 1.0))

        forward_progress = max(ds, 0.0)
        reverse_progress = max(-ds, 0.0)
        center_frac = max(0.0, 1.0 - lat_norm)
        cos_h = float(np.cos(heading_err))

        throttle_cmd = float(np.clip(throttle_cmd, 0.0, 1.0))
        steer_cmd = float(np.clip(steer_cmd, -1.0, 1.0))

        # Throttle / steer only rewarded when it actually produces motion.
        throttle_activity = throttle_cmd * speed_frac
        steer_activity = abs(steer_cmd) * speed_frac

        terms: dict[str, float] = {}

        def add(name: str, value: float) -> None:
            if value != 0.0 and np.isfinite(value):
                terms[name] = float(value)

        # --- movement / direction ---
        add("speed", w.get("speed_weight", 0.0) * speed_frac)
        add("forward", w.get("forward_weight", 0.0) * forward_frac)
        add("reverse", w.get("reverse_weight", 0.0) * reverse_frac)
        add("throttle_action", w.get("throttle_action_weight", 0.0) * throttle_activity)
        add("steer_action", w.get("throttle_action_weight", 0.0) * 0.05 * steer_activity)

        # --- track progress ---
        add("progress", w.get("progress_weight", 0.0) * forward_progress)
        add("reverse_progress", w.get("reverse_progress_weight", 0.0) * reverse_progress)

        # --- centerline shaping ---
        add("centerline_bonus", w.get("centerline_bonus_weight", 0.0) * center_frac * speed_frac)
        add("centerline_penalty", -w.get("centerline_penalty", 0.0) * lat_norm * speed_frac)

        # --- off-track / wall ---
        off_pen = -w.get("off_track_penalty", 0.0) * (1.0 if off_track else 0.0)
        off_lat_pen = -w.get("off_track_lateral_penalty", 0.0) * lat_norm
        add("off_track_penalty", off_pen + off_lat_pen)
        add("wall_hit_penalty", -w.get("wall_hit_penalty", 0.0) * hit)

        # --- smoothness / idling ---
        add("steer_smooth_penalty", -w.get("steer_smooth_penalty", 0.0) * steer_delta * speed_frac)
        if speed < float(w.get("idle_speed", 1.0)):
            add("idle_penalty", -w.get("idle_penalty", 0.0))

        # --- race objective (phases 5+) ---
        add("lap_bonus", w.get("lap_bonus", 0.0) if lap_completed else 0.0)
        add("time_penalty", -w.get("time_penalty", 0.0))
        if terminated and not lap_completed:
            add("terminal_penalty", -w.get("terminal_penalty", 0.0))

        # heading term kept only for logging clarity (not in weights by default)
        add("heading", w.get("heading_align_weight", 0.0) * speed_frac * max(cos_h, 0.0))

        return float(sum(terms.values())), terms

    # ------------------------------------------------------------------ gym API
    def reset(
        self,
        *,
        seed: int | None = None,
        options: dict[str, Any] | None = None,
    ) -> tuple[np.ndarray, dict[str, Any]]:
        super().reset(seed=seed)
        page = self._ensure_browser()
        js_seed = int(seed) if seed is not None else 0
        easy_grass = bool(options.get("easy_grass", self.easy_grass)) if options else self.easy_grass
        racing_line = bool(options.get("racing_line", self.racing_line)) if options else self.racing_line

        payload = page.evaluate(
            """([s, eg, rl]) => {
                const a = window.__apx;
                if (a && a.opts) {
                    if (a.opts.ast) Object.assign(a.opts.ast, { steer: 0, brake: 0, abs: 0, tc: 0, back: 0, grass: eg ? 1 : 0 });
                    a.opts.line = !!rl;
                }
                if (a && a.S && a.S.tc && typeof a.S.tc.easyGrass === 'function') {
                    a.S.tc.easyGrass(!!eg);
                }
                const res = window.reset(s, { easy_grass: !!eg, racing_line: !!rl });
                if (a && a.S && a.S.lineView && a.S.car) a.S.lineView.update(a.S.car, !!rl);
                return res;
            }""",
            [js_seed, easy_grass, racing_line],
        )
        if isinstance(payload, dict) and "obs" in payload:
            raw_obs = payload["obs"]
            info = dict(payload.get("info") or {})
        else:
            raw_obs = payload
            info = {}

        info.setdefault("easy_grass", easy_grass)
        info.setdefault("racing_line", racing_line)
        info.setdefault("assists", "none")
        info.setdefault("action_mode", self.action_mode)
        info.setdefault("phase", self.phase)

        self._step_count = 0
        obs = self._sanitize_obs(raw_obs)
        return obs, info

    def step(self, action: np.ndarray) -> tuple[np.ndarray, float, bool, bool, dict[str, Any]]:
        page = self._ensure_browser()
        act = np.asarray(action, dtype=np.float32).reshape(-1)
        if act.shape != (self.action_dim,):
            raise ValueError(f"Expected action shape ({self.action_dim},), got {act.shape}")
        act = np.nan_to_num(act, nan=0.0, posinf=self.act_high, neginf=self.act_low)
        act = np.clip(act, self.act_low, self.act_high)
        js_act, (steer_cmd, thr_cmd, brk_cmd) = self._to_js_action(act)

        payload = page.evaluate("([a, t]) => window.step(a, t)", [js_act.tolist(), self.frame_skip])
        obs = self._sanitize_obs(payload["obs"])
        info = dict(payload.get("info") or {})

        terminated = bool(payload.get("terminated", False))
        if self.terminate_on_off_track and bool(info.get("off_track", False)):
            terminated = True

        self._step_count += 1
        truncated = bool(payload.get("truncated", False) or self._step_count >= self.max_episode_steps)

        # Make command + phase available to the reward function and to logging.
        info["steer_cmd"] = steer_cmd
        info["throttle_cmd"] = thr_cmd
        info["brake_cmd"] = brk_cmd
        info["phase"] = self.phase

        reward, terms = self._compute_reward(
            info,
            float(payload.get("reward", 0.0)),
            terminated,
            throttle_cmd=thr_cmd,
            steer_cmd=steer_cmd,
        )
        info["reward_terms"] = terms

        return obs, float(reward), bool(terminated), bool(truncated), info

    # ------------------------------------------------------------------ rendering
    def render_frame(self, hud_lines: list[str] | None = None) -> np.ndarray:
        """Capture the current WebGL/DOM frame as a BGR uint8 image with optional telemetry overlay."""
        page = self._ensure_browser()
        buf = page.screenshot(type="jpeg", quality=88)
        frame = cv2.imdecode(np.frombuffer(buf, dtype=np.uint8), cv2.IMREAD_COLOR)
        if hud_lines:
            overlay = frame.copy()
            box_h = 18 + 22 * len(hud_lines)
            cv2.rectangle(overlay, (10, 10), (540, box_h), (13, 17, 23), -1)
            cv2.addWeighted(overlay, 0.72, frame, 0.28, 0, frame)
            for idx, line in enumerate(hud_lines):
                cv2.putText(
                    frame,
                    line,
                    (20, 32 + idx * 22),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.56,
                    (240, 246, 252),
                    1,
                    cv2.LINE_AA,
                )
        return frame

    # ------------------------------------------------------------------ shutdown
    def close(self) -> None:
        was_launched = self._launched
        for obj, method in (
            (self._page, "close"),
            (self._context, "close"),
            (self._browser, "close"),
        ):
            if obj is not None:
                try:
                    getattr(obj, method)()
                except Exception:
                    pass
        if was_launched:
            _release_playwright()
        self._page = None
        self._context = None
        self._browser = None
        self._playwright = None
        self._launched = False


if __name__ == "__main__":
    from stable_baselines3.common.env_checker import check_env

    parser = argparse.ArgumentParser(description="Smoke-test BrowserGPEnv with SB3 check_env.")
    parser.add_argument("--url", type=str, default=None, help="Game URL (overrides config.yaml)")
    parser.add_argument("--config", type=str, default=None, help="Path to config.yaml")
    parser.add_argument("--easy-grass", dest="easy_grass", action=argparse.BooleanOptionalAction, default=None, help="Enable/disable easy grass")
    parser.add_argument("--racing-line", dest="racing_line", action=argparse.BooleanOptionalAction, default=None, help="Enable/disable racing line")
    args = parser.parse_args()

    env = BrowserGPEnv(url=args.url, config_path=args.config, easy_grass=args.easy_grass, racing_line=args.racing_line)
    try:
        check_env(env, warn=True)
        obs, info = env.reset(seed=42)
        print(
            f"check_env passed! obs.shape={obs.shape}, obs.dtype={obs.dtype}, "
            f"circuit={info.get('circuit')}, assists={info.get('assists')}, "
            f"easy_grass={info.get('easy_grass')}, racing_line={info.get('racing_line')}, "
            f"action_mode={info.get('action_mode')}, phase={info.get('phase')}"
        )
    finally:
        env.close()