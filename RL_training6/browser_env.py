"""Gymnasium environment wrapping AAA-physics-core in headless Chromium via Playwright (v6).

Key fixes over RL_trainer2 / RL_Trainer3 / RL_training5:
- Backwards-compatible with both AAA-physics-core v1 (remote Cloudflare before redeploy)
  and v2 (spawn randomization, no-reverse lock, ABS/TC toggles, rich info telemetry).
- Always asks JS for base 16-dim observations and builds the optional 24-dim "rich"
  observation cleanly in Python (16 core + 8 racing-line/prev-action/gear/edge features),
  falling back gracefully to zeros for v2-only fields if running against an older URL.
- Single stable signed-progress reward where forward motion decisively beats idling.
- Optional speed-sensitive steering damping so high-speed exploration does not snap-spin.
- Built-in StickyRandomSampler for forward-biased SAC warmup.
"""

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


class StickyRandomSampler:
    """Temporally correlated, forward-biased random actions for SAC warmup.

    Pure per-step uniform random actions flip throttle/brake and left/right every 64 ms,
    causing the car to sit near standstill or spin out before seeing a single corner.
    """

    def __init__(
        self,
        n_envs: int,
        action_mode: str = "steer_accel",
        hold_min: int = 6,
        hold_max: int = 14,
        throttle_prob: float = 0.78,
        brake_prob: float = 0.08,
        steer_std: float = 0.28,
        seed: int = 42,
    ) -> None:
        self.n_envs = max(1, int(n_envs))
        self.action_mode = action_mode
        self.hold_min = max(1, int(hold_min))
        self.hold_max = max(self.hold_min, int(hold_max))
        self.throttle_prob = float(np.clip(throttle_prob, 0.0, 1.0))
        self.brake_prob = float(np.clip(brake_prob, 0.0, 1.0 - self.throttle_prob))
        self.steer_std = float(max(0.01, steer_std))
        self.rng = np.random.default_rng(seed)

        act_dim = 2 if action_mode == "steer_accel" else 3
        self._actions = np.zeros((self.n_envs, act_dim), dtype=np.float32)
        self._remaining = np.zeros(self.n_envs, dtype=np.int32)

    def _draw_one(self) -> np.ndarray:
        steer = float(np.clip(self.rng.normal(0.0, self.steer_std), -1.0, 1.0))
        u = float(self.rng.random())
        if u < self.throttle_prob:
            thr = float(self.rng.uniform(0.55, 1.0))
            brk = 0.0
            accel = thr
        elif u < self.throttle_prob + self.brake_prob:
            thr = 0.0
            brk = float(self.rng.uniform(0.25, 0.85))
            accel = -brk
        else:
            thr = 0.0
            brk = 0.0
            accel = float(self.rng.uniform(-0.15, 0.0))

        if self.action_mode == "steer_accel":
            return np.asarray([steer, accel], dtype=np.float32)
        return np.asarray([steer, 2.0 * thr - 1.0, 2.0 * brk - 1.0], dtype=np.float32)

    def sample(self) -> np.ndarray:
        for i in range(self.n_envs):
            if self._remaining[i] <= 0:
                self._actions[i] = self._draw_one()
                self._remaining[i] = int(self.rng.integers(self.hold_min, self.hold_max + 1))
            self._remaining[i] -= 1
        return self._actions.copy()

    def reset_env(self, idx: int) -> None:
        if 0 <= idx < self.n_envs:
            self._remaining[idx] = 0


class BrowserGPEnv(gym.Env):
    """Continuous-control Gymnasium environment for Browser GP (AAA-physics-core)."""

    metadata = {"render_modes": ["none"]}

    def __init__(
        self,
        url: str | None = None,
        config_path: str | Path | None = None,
        frame_skip: int | None = None,
        max_episode_steps: int | None = None,
        easy_grass: bool | None = None,
        racing_line: bool | None = None,
        use_abs: bool | None = None,
        use_tc: bool | None = None,
        steer_assist: bool | None = None,
        allow_reverse: bool | None = None,
        spawn_enabled: bool | None = None,
        render_webgl: bool = False,
        action_mode: str | None = None,
        obs_mode: str | None = None,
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
        self.js_obs_dim = 16
        self.obs_mode = str(obs_mode or env_cfg.get("obs_mode", "rich"))
        if self.obs_mode not in ("base", "rich"):
            raise ValueError(f"obs_mode must be 'base' or 'rich', got {self.obs_mode!r}")
        self.obs_dim = 24 if self.obs_mode == "rich" else 16

        self.js_action_dim = int(env_cfg.get("action_dim", 3))
        self.max_episode_steps = int(
            max_episode_steps if max_episode_steps is not None else env_cfg.get("max_episode_steps", 2000)
        )
        self.page_timeout_ms = int(env_cfg.get("page_timeout_ms", 30000))
        self.boot_timeout_ms = int(env_cfg.get("boot_timeout_ms", 30000))

        self.easy_grass = bool(easy_grass if easy_grass is not None else env_cfg.get("easy_grass", True))
        self.racing_line = bool(racing_line if racing_line is not None else env_cfg.get("racing_line", True))
        self.use_abs = bool(use_abs if use_abs is not None else env_cfg.get("abs", True))
        self.use_tc = bool(use_tc if use_tc is not None else env_cfg.get("tc", True))
        self.steer_assist = bool(steer_assist if steer_assist is not None else env_cfg.get("steer_assist", False))
        self.allow_reverse = bool(allow_reverse if allow_reverse is not None else env_cfg.get("allow_reverse", False))
        self.stuck_timeout_s = float(env_cfg.get("stuck_timeout_s", 3.5))
        self.grace_time_s = float(env_cfg.get("grace_time_s", 3.0))

        self.terminate_on_off_track = bool(env_cfg.get("terminate_on_off_track", False))
        self.terminate_lateral = float(env_cfg.get("terminate_lateral", 0.0))
        self.use_js_reward = bool(env_cfg.get("use_js_reward", False))
        self.reward_weights = dict(self.cfg.get("reward_weights", {}) or {})

        self.spawn_cfg = dict(env_cfg.get("spawn", {}) or {})
        if spawn_enabled is not None:
            self.spawn_cfg["enabled"] = bool(spawn_enabled)

        self.action_mode = str(action_mode or env_cfg.get("action_mode", "steer_accel"))
        if self.action_mode not in ("steer_accel", "raw3"):
            raise ValueError(f"action_mode must be 'steer_accel' or 'raw3', got {self.action_mode!r}")
        if self.action_mode == "steer_accel" and self.js_action_dim != 3:
            raise ValueError("steer_accel mode needs env.action_dim == 3 ([steer, throttle, brake] in JS)")

        self.pedal_encoding = str(env_cfg.get("pedal_encoding", "signed"))
        if self.pedal_encoding not in ("signed", "unit"):
            raise ValueError(f"pedal_encoding must be 'signed' or 'unit', got {self.pedal_encoding!r}")
        self.brake_deadzone = float(np.clip(float(env_cfg.get("brake_deadzone", 0.20)), 0.0, 0.9))
        self.throttle_sat = float(np.clip(float(env_cfg.get("throttle_saturation", 0.75)), 0.3, 1.0))
        self.steer_speed_damp = float(max(0.0, float(env_cfg.get("steer_speed_damp", 1.5))))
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
        self._prev_steer = 0.0
        self._prev_throttle = 0.0
        self._last_speed = 0.0
        self._launched = False
        self.rl_version = 1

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
        ver = self._page.evaluate("() => Number(window.__apx_rl_version || 1)")
        self.rl_version = int(ver) if ver else 1
        self._launched = True
        return self._page

    # ------------------------------------------------------------------ obs / action
    def _build_obs(self, raw_obs: Any, info: dict[str, Any]) -> np.ndarray:
        base = np.asarray(raw_obs, dtype=np.float32).reshape(-1)
        if base.shape[0] < self.js_obs_dim:
            raise ValueError(f"Expected >= {self.js_obs_dim} base obs values, got {base.shape}")
        base = base[: self.js_obs_dim]
        if self.obs_mode == "base":
            out = base
        else:
            half_w = max(float(info.get("half_w", 5.0)), 1.0)
            d = float(info.get("d", 0.0))
            vx = float(info.get("vx", 0.0))
            line_d = float(info.get("line_d", 0.0))
            line_v_ahead_raw = info.get("line_v_ahead")
            if isinstance(line_v_ahead_raw, list) and len(line_v_ahead_raw) >= 4:
                # Pick a speed-appropriate lookahead slot from [10,25,45,70,100,140,190,250] m
                if vx < 25.0:
                    ln_v = float(line_v_ahead_raw[1])
                elif vx < 50.0:
                    ln_v = float(line_v_ahead_raw[3])
                elif vx < 70.0:
                    ln_v = float(line_v_ahead_raw[5])
                else:
                    ln_v = float(line_v_ahead_raw[min(6, len(line_v_ahead_raw) - 1)])
            else:
                ln_v = float(info.get("line_v", 60.0))
            gear = float(info.get("gear", 1.0))
            rpm_norm = float(info.get("rpm_norm", 0.35))
            dist_edge = min(half_w - d, half_w + d) / half_w

            extra = np.asarray(
                [
                    self._prev_steer,
                    self._prev_throttle * 2.0 - 1.0,
                    (d - line_d) / (half_w + 2.0),
                    (ln_v / 95.0) * 2.0 - 1.0,
                    (ln_v - vx) / 40.0,
                    float(np.clip(gear / 8.0, -0.25, 1.0)),
                    rpm_norm * 2.0 - 1.0,
                    dist_edge,
                ],
                dtype=np.float32,
            )
            out = np.concatenate([base, extra], axis=0)

        out = np.nan_to_num(out, nan=0.0, posinf=self.obs_high, neginf=self.obs_low)
        return np.clip(out, self.obs_low, self.obs_high).astype(np.float32)

    def _to_js_action(self, act: np.ndarray) -> tuple[np.ndarray, tuple[float, float, float]]:
        """Map policy action to [steer, throttle, brake] for window.step()."""
        v_norm = max(float(self.reward_weights.get("speed_norm", 90.0)), 1.0)
        speed_frac = float(np.clip(self._last_speed / v_norm, 0.0, 1.2))
        steer_scale = 1.0 / (1.0 + self.steer_speed_damp * speed_frac) if self.steer_speed_damp > 0.0 else 1.0

        if self.action_mode == "raw3":
            steer = float(np.clip(float(act[0]) * steer_scale, -1.0, 1.0))
            if self.pedal_encoding == "signed":
                thr01, brk01 = (float(act[1]) + 1.0) * 0.5, (float(act[2]) + 1.0) * 0.5
            else:
                thr01, brk01 = float(act[1]), float(act[2])
            js = np.asarray([steer, float(act[1]), float(act[2])], dtype=np.float32)
            return js, (steer, float(np.clip(thr01, 0.0, 1.0)), float(np.clip(brk01, 0.0, 1.0)))

        raw_steer = float(act[0])
        steer = float(np.clip(raw_steer * steer_scale, -1.0, 1.0))
        accel = float(act[1])
        throttle = float(np.clip(accel / self.throttle_sat, 0.0, 1.0))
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
        steer_cmd: float,
    ) -> tuple[float, dict[str, float]]:
        """Stable, signed-progress dense reward where driving forward always beats idling."""
        if self.use_js_reward:
            r = float(js_reward) if np.isfinite(js_reward) else 0.0
            return r, {"js_reward": r}

        w = self.reward_weights
        ds_clip = float(w.get("ds_clip", 10.0))
        ds = float(np.clip(float(info.get("ds", 0.0)), -ds_clip, ds_clip))
        vx = float(info.get("vx", 0.0))
        speed = float(info.get("speed", abs(vx)))
        half_w = max(float(info.get("half_w", 5.0)), 1.0)
        d = float(info.get("d", 0.0))
        lat_norm = min(abs(d) / half_w, 2.0)
        heading_err = float(info.get("heading_err", 0.0))
        cos_h = float(np.cos(heading_err))
        off_track = bool(info.get("off_track", False))
        hit = min(max(float(info.get("hit", 0.0)), 0.0), 3.0)
        lap_completed = bool(info.get("lap_completed", False))
        last_lap_time = float(info.get("last_lap_time", 0.0))

        v_norm = max(float(w.get("speed_norm", 90.0)), 1e-6)
        speed_frac = float(np.clip(vx / v_norm, 0.0, 1.0))
        speed_mag_frac = float(np.clip(speed / v_norm, 0.0, 1.0))

        line_d = float(info.get("line_d", 0.0))
        line_frac = max(0.0, 1.0 - min(abs(d - line_d) / half_w, 1.0))

        d_steer = steer_cmd - self._prev_steer
        is_oscillating = (steer_cmd * self._prev_steer) < 0.0
        idle_speed = float(w.get("idle_speed", 1.5))

        terms: dict[str, float] = {
            "progress": float(w.get("progress_weight", 0.35)) * ds,
            "speed": float(w.get("speed_weight", 0.25)) * speed_frac * max(cos_h, 0.0),
            "heading": float(w.get("heading_align_weight", 0.10)) * speed_frac * cos_h,
            "line_follow": float(w.get("line_follow_weight", 0.08)) * line_frac * speed_frac if "line_d" in info else 0.0,
            "centerline": -float(w.get("centerline_penalty", 0.08)) * lat_norm * speed_mag_frac,
            "off_track": -float(w.get("off_track_penalty", 0.15)) if off_track else 0.0,
            "wall": -float(w.get("wall_hit_penalty", 0.50)) * hit,
            "steer_smooth": -float(w.get("steer_smooth_penalty", 0.04)) * (d_steer * d_steer) * (0.25 + 0.75 * speed_mag_frac),
            "steer_osc": -float(w.get("steer_oscillation_penalty", 0.04)) * abs(d_steer) * speed_mag_frac if is_oscillating else 0.0,
            "idle": -float(w.get("idle_penalty", 0.15)) if speed < idle_speed else 0.0,
            "reverse": -float(w.get("reverse_penalty", 0.25)) if vx < -0.5 else 0.0,
            "lap": float(w.get("lap_bonus", 50.0)) if lap_completed else 0.0,
            "terminal": -float(w.get("terminal_penalty", 5.0)) if (terminated and not lap_completed) else 0.0,
        }
        if lap_completed and last_lap_time > 0.0:
            target_lap = float(w.get("target_lap_sec", 120.0))
            terms["fast_lap"] = float(w.get("fast_lap_bonus", 0.25)) * max(0.0, target_lap - last_lap_time)
        if off_track and float(w.get("off_track_lateral_penalty", 0.0)) > 0.0:
            terms["off_track_lat"] = -float(w.get("off_track_lateral_penalty", 0.0)) * max(0.0, lat_norm - 1.0)

        terms = {k: float(v) for k, v in terms.items() if abs(v) > 1e-12 and np.isfinite(v)}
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
        opts_in = dict(options or {})

        easy_grass = bool(opts_in.get("easy_grass", self.easy_grass))
        racing_line = bool(opts_in.get("racing_line", self.racing_line))
        use_abs = bool(opts_in.get("abs", self.use_abs))
        use_tc = bool(opts_in.get("tc", self.use_tc))
        steer_assist = bool(opts_in.get("steer_assist", self.steer_assist))
        allow_reverse = bool(opts_in.get("allow_reverse", self.allow_reverse))

        js_opts: dict[str, Any] = {
            "easy_grass": easy_grass,
            "racing_line": racing_line,
            "abs": use_abs,
            "tc": use_tc,
            "steer_assist": steer_assist,
            "allow_reverse": allow_reverse,
            "obs_mode": "base",
            "stuck_timeout_s": self.stuck_timeout_s,
            "grace_time_s": self.grace_time_s,
        }

        if "start_frac" in opts_in or "start_speed" in opts_in or "start_d" in opts_in:
            for k in ("start_frac", "start_s", "start_d", "start_speed"):
                if k in opts_in and opts_in[k] is not None:
                    js_opts[k] = float(opts_in[k])
        elif self.spawn_cfg.get("enabled", False) and self.np_random.random() < float(self.spawn_cfg.get("prob", 0.7)):
            lo, hi = self.spawn_cfg.get("start_frac_range", [0.0, 1.0])
            slo, shi = self.spawn_cfg.get("speed_range", [10.0, 55.0])
            lat_frac = float(self.spawn_cfg.get("lat_frac", 0.35))
            js_opts["start_frac"] = float(self.np_random.uniform(lo, hi))
            js_opts["start_speed"] = float(self.np_random.uniform(slo, shi))
            js_opts["start_d"] = float(self.np_random.uniform(-lat_frac, lat_frac) * 5.0)

        payload = page.evaluate(
            """([s, opts]) => {
                const a = window.__apx;
                if (a && a.opts) {
                    if (a.opts.ast) {
                        Object.assign(a.opts.ast, {
                            steer: opts.steer_assist ? 1 : 0,
                            brake: 0,
                            abs: opts.abs ? 1 : 0,
                            tc: opts.tc ? 1 : 0,
                            back: 0,
                            grass: opts.easy_grass ? 1 : 0
                        });
                    }
                    a.opts.line = !!opts.racing_line;
                }
                if (a && a.S && a.S.tc && typeof a.S.tc.easyGrass === 'function') {
                    a.S.tc.easyGrass(!!opts.easy_grass);
                }
                return window.reset(s, opts);
            }""",
            [js_seed, js_opts],
        )
        if isinstance(payload, dict) and "obs" in payload:
            raw_obs = payload["obs"]
            info = dict(payload.get("info") or {})
        else:
            raw_obs = payload
            info = {}

        self._step_count = 0
        self._prev_steer = 0.0
        self._prev_throttle = 0.0
        self._last_speed = float(info.get("speed", 0.0))

        info.setdefault("easy_grass", easy_grass)
        info.setdefault("racing_line", racing_line)
        info.setdefault("abs", use_abs)
        info.setdefault("tc", use_tc)
        info.setdefault("allow_reverse", allow_reverse)
        info.setdefault("action_mode", self.action_mode)
        info.setdefault("obs_mode", self.obs_mode)
        info.setdefault("rl_version", self.rl_version)

        obs = self._build_obs(raw_obs, info)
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
        info = dict(payload.get("info") or {})

        terminated = bool(payload.get("terminated", False))
        if self.terminate_on_off_track and bool(info.get("off_track", False)):
            terminated = True
        if self.terminate_lateral > 0.0:
            hw = max(float(info.get("half_w", 5.0)), 1.0)
            if abs(float(info.get("d", 0.0))) / hw > self.terminate_lateral:
                terminated = True
                info["lateral_terminated"] = True

        self._step_count += 1
        truncated = bool(payload.get("truncated", False) or self._step_count >= self.max_episode_steps)

        reward, terms = self._compute_reward(info, float(payload.get("reward", 0.0)), terminated, steer_cmd)

        # Update lagged state after computing reward (so d_steer uses previous step's steer).
        self._prev_steer = steer_cmd
        self._prev_throttle = thr_cmd
        self._last_speed = float(info.get("speed", 0.0))

        obs = self._build_obs(payload["obs"], info)
        info["steer_cmd"] = steer_cmd
        info["throttle_cmd"] = thr_cmd
        info["brake_cmd"] = brk_cmd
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
            cv2.rectangle(overlay, (10, 10), (580, box_h), (13, 17, 23), -1)
            cv2.addWeighted(overlay, 0.72, frame, 0.28, 0, frame)
            for idx, line in enumerate(hud_lines):
                cv2.putText(
                    frame,
                    line,
                    (20, 32 + idx * 22),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.54,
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

    parser = argparse.ArgumentParser(description="Smoke-test BrowserGPEnv (v6) with SB3 check_env.")
    parser.add_argument("--url", type=str, default=None, help="Game URL (overrides config.yaml)")
    parser.add_argument("--config", type=str, default=None, help="Path to config.yaml")
    parser.add_argument("--obs-mode", choices=["base", "rich"], default=None)
    parser.add_argument("--abs", dest="use_abs", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--tc", dest="use_tc", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--easy-grass", dest="easy_grass", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--racing-line", dest="racing_line", action=argparse.BooleanOptionalAction, default=None)
    args = parser.parse_args()

    env = BrowserGPEnv(
        url=args.url,
        config_path=args.config,
        obs_mode=args.obs_mode,
        use_abs=args.use_abs,
        use_tc=args.use_tc,
        easy_grass=args.easy_grass,
        racing_line=args.racing_line,
    )
    try:
        check_env(env, warn=True)
        obs, info = env.reset(seed=42)
        print(
            f"check_env passed! rl_version={env.rl_version} obs.shape={obs.shape} "
            f"obs_mode={env.obs_mode} action_mode={env.action_mode} "
            f"circuit={info.get('circuit')} abs={info.get('abs')} tc={info.get('tc')} "
            f"allow_reverse={info.get('allow_reverse')} easy_grass={info.get('easy_grass')}"
        )
    finally:
        env.close()
