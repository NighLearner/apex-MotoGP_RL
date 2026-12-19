"""Apex GP BrowserGPEnv modeled directly on TrackMania_AI-main_new/TrackmaniaEnv.py.

Key design copied from AndrasGBX's TrackMania AI:
  - Action space: Box([-1, -1], [1, 1]) -> [steer, gas_brake]
      action[1] > 0  -> throttle
      action[1] <= 0 -> brake only when gear >= 1 and moving forward (never reverses from rest)
  - Observation space (default 19 floats):
      [prev_action_buffer (2 * (obs_history + action_history)),
       speed_buffer       (obs_history + 1),
       contact_buffer     (obs_history + 1),
       lidar_buffer       (13 * (obs_history + 1))]
    with obs_history=0, action_history=2 -> 4 + 1 + 1 + 13 = 19 floats!
  - Left/right mirror flip augmentation toggled every reset():
      np.flip(lidar_13) and action[0] = -action[0]
  - Reward (simplified Fuchs et al., GT Sport RAL21):
      centerline_distance - penalty
      where penalty = (speed_norm ** 2) * wall_penalty_scale on contact
  - Termination:
      |heading_err| > max_heading_err (default pi/2 = 90°),
      stopped after stop_grace_s (default 5.0 s, speed < 1.0 m/s),
      or lap finished.

Requires AAA Physics Core 2 (`window.__apx_tm_version >= 1`, `window.getTrackData()`).
Run `python browser_env.py` to execute Gymnasium `check_env`.
"""

from __future__ import annotations

import math
import os
import random
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import gymnasium as gym
import numpy as np
import yaml
from gymnasium import spaces

from urllib.parse import parse_qs, urlparse

from TrackVisualizer import (
    TrackVisualizer,
    build_track_from_circuit_json,
    compute_lidar13_from_spline,
)

DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent / "config.yaml"


def load_config(config_path: Optional[str | os.PathLike[str]] = None) -> Dict[str, Any]:
    path = Path(config_path) if config_path else DEFAULT_CONFIG_PATH
    with open(path, "r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def _wrap_pi(angle: float) -> float:
    return (angle + math.pi) % (2.0 * math.pi) - math.pi


class BrowserGPEnv(gym.Env):
    metadata = {"render_modes": ["rgb_array"], "render_fps": 15}

    def __init__(
        self,
        config_path: Optional[str | os.PathLike[str]] = None,
        url: Optional[str] = None,
        frame_skip: Optional[int] = None,
        max_steps: Optional[int] = None,
        headless: Optional[bool] = None,
        obs_history: Optional[int] = None,
        action_history: Optional[int] = None,
        flip_augmentation: Optional[bool] = None,
        use_gl_canvas: Optional[bool] = None,
        abs_enabled: Optional[bool] = None,
        tc_enabled: Optional[bool] = None,
        spawn_enabled: Optional[bool] = None,
        render_mode: Optional[str] = None,
        **_: Any,
    ):
        super().__init__()
        self.cfg = load_config(config_path)
        env_cfg = self.cfg.get("env", {})
        rew_cfg = self.cfg.get("reward", {})

        self.url: str = url or str(env_cfg.get("url", "http://localhost:3000/?circuit=monza&headless"))
        self.circuit: str = str(env_cfg.get("circuit", "monza"))
        self.frame_skip: int = int(frame_skip if frame_skip is not None else env_cfg.get("frame_skip", 4))
        self.max_steps: int = int(max_steps if max_steps is not None else env_cfg.get("max_steps", 3750))
        self.headless: bool = bool(headless if headless is not None else env_cfg.get("headless", True))
        self.timeout_ms: int = int(env_cfg.get("timeout_ms", 45000))
        self.use_gl_canvas: bool = bool(use_gl_canvas if use_gl_canvas is not None else env_cfg.get("use_gl_canvas", False))
        self.render_mode = render_mode

        # TrackMania observation configuration
        self.wall_number: int = int(env_cfg.get("wall_lasers", 13))
        self.obs_history: int = int(obs_history if obs_history is not None else env_cfg.get("obs_history", 0))
        self.action_history: int = int(action_history if action_history is not None else env_cfg.get("action_history", 2))
        self.obs_mode: str = str(env_cfg.get("obs_mode", "tm"))
        self.lidar_max_dist: float = float(env_cfg.get("lidar_max_dist", 250.0))
        self.lidar_scale: str = str(env_cfg.get("lidar_scale", "sqrt"))
        self.edge_margin: float = float(env_cfg.get("edge_margin", 0.6))

        # Augmentation & physics assists
        self.flip_augmentation: bool = bool(
            flip_augmentation if flip_augmentation is not None else env_cfg.get("flip_augmentation", True)
        )
        self.flip: bool = False
        self.abs_enabled: bool = bool(abs_enabled if abs_enabled is not None else env_cfg.get("abs", True))
        self.tc_enabled: bool = bool(tc_enabled if tc_enabled is not None else env_cfg.get("tc", True))
        self.steer_assist: bool = bool(env_cfg.get("steer_assist", False))
        self.easy_grass: bool = bool(env_cfg.get("easy_grass", True))
        self.racing_line: bool = bool(env_cfg.get("racing_line", True))
        self.allow_reverse: bool = bool(env_cfg.get("allow_reverse", False))
        self.steer_speed_damp: float = float(env_cfg.get("steer_speed_damp", 0.35))

        # Termination criteria (TrackMania defaults)
        self.max_heading_err_rad: float = math.radians(float(env_cfg.get("max_heading_err_deg", 90.0)))
        self.stop_grace_s: float = float(env_cfg.get("stop_grace_s", 5.0))
        self.stop_speed_ms: float = float(env_cfg.get("stop_speed_ms", 1.0))
        self.terminate_on_lap: bool = bool(env_cfg.get("terminate_on_lap", True))
        self.terminate_on_off_track: bool = bool(env_cfg.get("terminate_on_off_track", False))

        # Optional rolling spawn config (empty dict disables spawns cleanly)
        spawn_raw = dict(env_cfg.get("spawn", {}) or {})
        if spawn_enabled is not None:
            spawn_raw["enabled"] = bool(spawn_enabled)
        self.spawn_cfg: Dict[str, Any] = spawn_raw

        # Reward config (simplified Fuchs et al. / TrackmaniaEnv.py)
        self.reward_mode: str = str(rew_cfg.get("mode", "trackmania"))
        self.wall_penalty_scale: float = float(rew_cfg.get("wall_penalty_scale", 128.0))
        self.contact_source: str = str(rew_cfg.get("contact_source", "edge"))
        self.off_track_penalty: float = float(rew_cfg.get("off_track_penalty", 0.0))
        self.lap_bonus: float = float(rew_cfg.get("lap_bonus", 0.0))
        self.idle_penalty: float = float(rew_cfg.get("idle_penalty", 0.0))
        self.steer_smooth_penalty: float = float(rew_cfg.get("steer_smooth_penalty", 0.0))
        self.clip_penalty_max: float = float(rew_cfg.get("clip_penalty_max", 200.0))

        # Action space: [steer, gas_brake] in [-1, 1] (identical to TrackmaniaEnv.py)
        self.action_space = spaces.Box(
            low=np.array([-1.0, -1.0], dtype=np.float32),
            high=np.array([1.0, 1.0], dtype=np.float32),
            dtype=np.float32,
        )

        # Observation space layout (identical to TrackmaniaEnv.py)
        self.n_prev_actions = 2 * (self.obs_history + self.action_history)
        self.n_hist = self.obs_history + 1
        self.obs_dim = self.n_prev_actions + (self.wall_number + 2) * self.n_hist
        low = np.array([-1.0] * self.n_prev_actions + [0.0] * ((self.wall_number + 2) * self.n_hist), dtype=np.float32)
        high = np.array([1.0] * self.n_prev_actions + [1.0] * ((self.wall_number + 2) * self.n_hist), dtype=np.float32)
        self.observation_space = spaces.Box(low=low, high=high, dtype=np.float32)

        # Ring buffers (views into contiguous obs_buffer, matching TrackmaniaEnv.py)
        self.obs_buffer = np.zeros(self.obs_dim, dtype=np.float32)
        speed_end = self.n_prev_actions + self.n_hist
        contact_end = speed_end + self.n_hist
        self.prev_action_buffer = self.obs_buffer[: self.n_prev_actions]
        self.speed_buffer = self.obs_buffer[self.n_prev_actions : speed_end]
        self.wall_contact_buffer = self.obs_buffer[speed_end:contact_end]
        self.view_buffer = self.obs_buffer[contact_end:]

        # Episode tracking
        self._rng = random.Random()
        self._playwright = None
        self._browser = None
        self._context = None
        self._page = None
        self._track_data: Optional[dict] = None
        self._spline: Optional[dict] = None
        self._legacy_mode: bool = False
        self._legacy_race_t: float = 0.0
        self._legacy_warned: bool = False
        self.visualizer: Optional[TrackVisualizer] = None
        self.tm_version: int = 0

        self.step_count: int = 0
        self.episode_reward: float = 0.0
        self.episode_dist: float = 0.0
        self.episode_wall_hits: int = 0
        self.episode_off_tracks: int = 0
        self.episode_speed_sum: float = 0.0
        self.episode_max_speed: float = 0.0
        self.lap_time: Optional[float] = None
        self._last_info: Dict[str, Any] = {}
        self._prev_steer_sent: float = 0.0
        self._first_reset_done: bool = False

    def _ensure_browser(self):
        if self._page is not None:
            return self._page

        from playwright.sync_api import sync_playwright  # local import so py_compile works without playwright

        self._playwright = sync_playwright().start()
        args = [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
            "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding",
            "--disable-backgrounding-occluded-windows",
            "--mute-audio",
        ]
        if self.use_gl_canvas:
            args.extend(["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-webgl", "--enable-unsafe-swiftshader"])

        self._browser = self._playwright.chromium.launch(headless=self.headless, args=args)
        viewport = {"width": 800, "height": 450} if self.use_gl_canvas else {"width": 640, "height": 360}
        self._context = self._browser.new_context(viewport=viewport)
        self._page = self._context.new_page()
        self._page.set_default_timeout(self.timeout_ms)

        self._page.goto(self.url, wait_until="domcontentloaded", timeout=self.timeout_ms)
        self._page.wait_for_function(
            "() => typeof window.reset === 'function' && typeof window.step === 'function'",
            timeout=self.timeout_ms,
        )

        # Detect AAA Physics Core 2 native TrackMania bridge vs legacy Cloudflare Worker
        versions = self._page.evaluate(
            "() => ({ rl: window.__apx_rl_version || 0, tm: window.__apx_tm_version || 0, hasTrack: typeof window.getTrackData === 'function' })"
        )
        self.tm_version = int(versions.get("tm", 0))
        rl_ver = int(versions.get("rl", 0))

        if self.tm_version >= 1 and versions.get("hasTrack"):
            self._legacy_mode = False
            self._track_data = self._page.evaluate("() => window.getTrackData(2)")
            self._spline = None
        else:
            self._legacy_mode = True
            if not self._legacy_warned:
                self._legacy_warned = True
                print(
                    f"[RL_Training_6] Notice: {self.url} is running legacy physics core "
                    f"(rl_version={rl_ver}, tm_version={self.tm_version}). "
                    "Using Python-side 13-ray LiDAR + 3-dim pedal adapter automatically. "
                    "Deploy 'AAA Physics Core 2/' later for native JS LiDAR & rolling spawns.",
                    flush=True,
                )
            parsed = urlparse(self.url)
            q = parse_qs(parsed.query)
            circuit_id = (q.get("circuit") or [self.circuit])[0]
            circuit_json = self._page.evaluate(
                "async (cid) => { const r = await fetch(`/circuits/${cid}.json`); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); }",
                circuit_id,
            )
            self._track_data = build_track_from_circuit_json(circuit_json, edge_margin=self.edge_margin)
            self._spline = self._track_data.get("_spline")

        self.visualizer = TrackVisualizer(track_data=self._track_data)
        return self._page

    def _augment_legacy_info(self, info: Dict[str, Any], reset_time: bool = False) -> Dict[str, Any]:
        """Populate x, z, h, race_t, contact, and exact 13-ray LiDAR for legacy physics core."""
        if not self._legacy_mode or self._spline is None:
            return info
        if reset_time:
            self._legacy_race_t = 0.0
        else:
            sim_dt = float(info.get("sim_dt", self.frame_skip * 8 * 0.002))
            self._legacy_race_t += sim_dt
        if "race_t" not in info:
            info["race_t"] = self._legacy_race_t

        s_pos = float(info.get("s", 0.0))
        d_lat = float(info.get("d", 0.0))
        h_err = float(info.get("heading_err", 0.0))
        half_w = float(info.get("half_w", self._spline["halfW"]))
        lidar = compute_lidar13_from_spline(
            self._spline,
            s_pos=s_pos,
            d_lat=d_lat,
            heading_err=h_err,
            max_dist=self.lidar_max_dist,
            scale=self.lidar_scale,
        )
        info.update(lidar)
        edge_contact = abs(d_lat) > half_w + self.edge_margin
        info["edge_contact"] = edge_contact
        info["contact"] = bool(edge_contact or float(info.get("hit", 0.0)) > 0.05 or info.get("wall_contact", False))
        info.setdefault("circuit", self._track_data.get("circuit", self.circuit) if self._track_data else self.circuit)
        info["legacy_adapter"] = True
        return info

    def _to_js_action(self, steer_env: float, gas_brake: float, info: Dict[str, Any]) -> List[float]:
        """Native core takes 2-dim [steer, gas_brake]; legacy worker takes 3-dim signed [steer, thr, brk]."""
        if not self._legacy_mode:
            return [steer_env, gas_brake]
        speed = float(info.get("speed", abs(float(info.get("vx", 0.0)))))
        gear = int(info.get("gear", 1))
        if gas_brake > 0.0:
            thr = gas_brake
            brk = 0.0
        elif speed > 0.5 and gear >= 1:
            thr = 0.0
            brk = -gas_brake
        else:
            # Never engage reverse when stopped on legacy physics core
            thr = 0.0
            brk = 0.0
        return [steer_env, 2.0 * thr - 1.0, 2.0 * brk - 1.0]

    def get_track_data(self) -> Dict[str, Any]:
        self._ensure_browser()
        return self._track_data or {}

    def _build_reset_options(self) -> Dict[str, Any]:
        opts: Dict[str, Any] = {
            "obs_mode": self.obs_mode,
            "lidar_max_dist": self.lidar_max_dist,
            "lidar_scale": self.lidar_scale,
            "edge_margin": self.edge_margin,
            "abs": self.abs_enabled,
            "tc": self.tc_enabled,
            "steer_assist": self.steer_assist,
            "easy_grass": self.easy_grass,
            "racing_line": self.racing_line,
            "allow_reverse": self.allow_reverse,
            "grace_time_s": self.stop_grace_s,
            "stuck_timeout_s": 8.0,
        }
        sp = self.spawn_cfg or {}
        if sp.get("enabled") and self._rng.random() < float(sp.get("mid_lap_prob", 0.5)):
            opts["start_frac"] = self._rng.uniform(0.05, 0.90)
            opts["start_speed"] = self._rng.uniform(
                float(sp.get("min_speed_ms", 25.0)),
                float(sp.get("max_speed_ms", 55.0)),
            )
            half_w = float((self._track_data or {}).get("halfW", 5.0))
            lat_lim = half_w * float(sp.get("lateral_frac", 0.25))
            opts["start_d"] = self._rng.uniform(-lat_lim, lat_lim)
        return opts

    def _extract_contact(self, info: Dict[str, Any]) -> bool:
        if self.contact_source == "wall":
            return bool(info.get("wall_contact") or float(info.get("hit", 0.0)) > 0.05)
        if self.contact_source == "off_track":
            return bool(info.get("off_track") or info.get("wall_contact"))
        # Default "edge": drivable road edge + physical wall/hit (mirrors TrackMania's narrow boundary)
        return bool(info.get("contact") or info.get("edge_contact") or info.get("wall_contact"))

    def _push_obs(self, info: Dict[str, Any]) -> np.ndarray:
        lidar_raw = info.get("lidar_edge")
        if lidar_raw is None or len(lidar_raw) != self.wall_number:
            lidar = np.ones(self.wall_number, dtype=np.float32)
        else:
            lidar = np.clip(np.asarray(lidar_raw, dtype=np.float32), 0.0, 1.0)

        if self.flip:
            lidar = np.flip(lidar).copy()

        speed_norm = float(np.clip(float(info.get("speed", 0.0)) / 100.0, 0.0, 1.0))
        contact = 1.0 if self._extract_contact(info) else 0.0

        if self.n_hist > 1:
            self.view_buffer[: -self.wall_number] = self.view_buffer[self.wall_number :]
            self.speed_buffer[:-1] = self.speed_buffer[1:]
            self.wall_contact_buffer[:-1] = self.wall_contact_buffer[1:]

        self.view_buffer[-self.wall_number :] = lidar
        self.speed_buffer[-1] = speed_norm
        self.wall_contact_buffer[-1] = contact
        return self.obs_buffer.copy()

    def _push_action(self, action_norm: np.ndarray) -> None:
        if self.n_prev_actions >= 2:
            if self.n_prev_actions > 2:
                self.prev_action_buffer[:-2] = self.prev_action_buffer[2:]
            self.prev_action_buffer[-2:] = action_norm

    def _calc_reward(self, info: Dict[str, Any], steer_sent: float) -> float:
        ds = float(info.get("ds", 0.0))
        speed_norm = float(self.speed_buffer[-1])
        contact = bool(self.wall_contact_buffer[-1] > 0.5)
        off_track = bool(info.get("off_track", False))
        lap_done = bool(info.get("lap_completed", False))

        penalty = 0.0
        if contact:
            raw_pen = (speed_norm ** 2) * self.wall_penalty_scale
            penalty += min(raw_pen, self.clip_penalty_max) if self.clip_penalty_max > 0 else raw_pen

        if self.off_track_penalty > 0.0 and off_track:
            penalty += self.off_track_penalty
        if self.idle_penalty > 0.0 and float(info.get("speed", 0.0)) < 1.5:
            penalty += self.idle_penalty
        if self.steer_smooth_penalty > 0.0:
            penalty += abs(steer_sent - self._prev_steer_sent) * self.steer_smooth_penalty

        bonus = self.lap_bonus if lap_done else 0.0
        return float(ds - penalty + bonus)

    def reset(
        self,
        *,
        seed: Optional[int] = None,
        options: Optional[Dict[str, Any]] = None,
    ) -> Tuple[np.ndarray, Dict[str, Any]]:
        super().reset(seed=seed)
        if seed is not None:
            self._rng.seed(int(seed))

        page = self._ensure_browser()

        # TrackMania AI flip augmentation: mirror left/right every episode
        if self.flip_augmentation:
            if not self._first_reset_done:
                self.flip = False
            else:
                self.flip = not self.flip
        else:
            self.flip = False
        self._first_reset_done = True

        reset_opts = self._build_reset_options()
        if isinstance(options, dict):
            reset_opts.update(options)

        if self._legacy_mode:
            res = page.evaluate("([s]) => window.reset(s)", [int(seed or 0)])
        else:
            res = page.evaluate("([s, o]) => window.reset(s, o)", [int(seed or 0), reset_opts])
        info = self._augment_legacy_info(dict(res.get("info", {}) or {}), reset_time=True)

        # Reset buffers cleanly (TrackMania fills buffer with initial observation)
        self.obs_buffer.fill(0.0)
        for _ in range(self.n_hist):
            self._push_obs(info)

        self.step_count = 0
        self.episode_reward = 0.0
        self.episode_dist = 0.0
        self.episode_wall_hits = 0
        self.episode_off_tracks = 0
        self.episode_speed_sum = 0.0
        self.episode_max_speed = 0.0
        self.lap_time = None
        self._prev_steer_sent = 0.0
        self._last_info = dict(info)
        self._last_info["flip"] = self.flip
        if self.visualizer is not None:
            self.visualizer.reset_trail()

        return self.obs_buffer.copy(), dict(self._last_info)

    def step(self, action: np.ndarray) -> Tuple[np.ndarray, float, bool, bool, Dict[str, Any]]:
        page = self._ensure_browser()
        arr = np.asarray(action, dtype=np.float32).reshape(-1)
        if arr.shape[0] < 2:
            raise ValueError(f"Expected 2-dim action [steer, gas_brake], got shape {arr.shape}")
        act = np.clip(arr[:2], -1.0, 1.0).astype(np.float32)

        # Store unflipped policy action in observation buffer (matches TrackmaniaEnv.py)
        self._push_action(act)

        steer_env = float(-act[0] if self.flip else act[0])
        gas_brake = float(act[1])

        # Gentle speed-based steering damping so random exploration doesn't spin instantly at 300 km/h
        if self.steer_speed_damp > 0.0:
            sp_norm = float(self.speed_buffer[-1])
            steer_env *= max(0.35, 1.0 - self.steer_speed_damp * sp_norm)

        js_action = self._to_js_action(steer_env, gas_brake, self._last_info)
        res = page.evaluate("([a, t]) => window.step(a, t)", [js_action, self.frame_skip])
        info = self._augment_legacy_info(dict(res.get("info", {}) or {}), reset_time=False)

        obs = self._push_obs(info)
        reward = self._calc_reward(info, steer_env)
        self._prev_steer_sent = steer_env

        self.step_count += 1
        sp = float(info.get("speed", 0.0))
        self.episode_reward += reward
        self.episode_dist += float(info.get("ds", 0.0))
        self.episode_speed_sum += sp
        if sp > self.episode_max_speed:
            self.episode_max_speed = sp
        if bool(self.wall_contact_buffer[-1] > 0.5):
            self.episode_wall_hits += 1
        if bool(info.get("off_track", False)):
            self.episode_off_tracks += 1

        # TrackMania AI termination rules
        heading_err = abs(float(info.get("heading_err", 0.0)))
        race_t = float(info.get("race_t", 0.0))
        wrong_way = heading_err > self.max_heading_err_rad
        stopped = race_t > self.stop_grace_s and sp < self.stop_speed_ms
        lap_done = bool(info.get("lap_completed", False))
        js_terminated = bool(res.get("terminated", False))
        off_term = self.terminate_on_off_track and bool(info.get("off_track", False))

        terminated = bool(wrong_way or stopped or js_terminated or off_term or (self.terminate_on_lap and lap_done))
        truncated = bool(self.step_count >= self.max_steps and not terminated)

        if lap_done:
            self.lap_time = round(float(info.get("last_lap_time", race_t)), 3)

        info["flip"] = self.flip
        info["reward"] = reward
        info["wrong_way_tm"] = wrong_way
        info["stopped_tm"] = stopped
        info["wall_hits"] = self.episode_wall_hits
        info["episode_dist"] = self.episode_dist
        info["episode_avg_speed"] = self.episode_speed_sum / max(1, self.step_count)
        info["episode_max_speed"] = self.episode_max_speed
        info["lap_time"] = self.lap_time
        info["contact_used"] = bool(self.wall_contact_buffer[-1] > 0.5)
        self._last_info = dict(info)

        return obs, reward, terminated, truncated, info

    def render_lidar_frame(self, width: int = 800, height: int = 600) -> np.ndarray:
        """Render a crisp 2D top-down LiDAR frame using TrackVisualizer (works on CPU Kaggle!)."""
        if self.visualizer is None:
            self.visualizer = TrackVisualizer(track_data=self._track_data)
        info = self._last_info
        loc = (float(info.get("x", 0.0)), float(info.get("z", 0.0)))
        h = float(info.get("h", 0.0))
        rays_m = info.get("lidar_edge_m") or [0.0] * self.wall_number
        sp_kmh = float(info.get("speed", 0.0)) * 3.6
        hud = [
            f"Circuit: {info.get('circuit', self.circuit)} | Step: {self.step_count}",
            f"Speed: {sp_kmh:5.1f} km/h | Gear: {info.get('gear', 1)}",
            f"Dist: {self.episode_dist:6.1f} m | Rew: {self.episode_reward:7.1f}",
            f"WallHits: {self.episode_wall_hits} | OffTrack: {info.get('off_track_count', 0)}",
        ]
        if self.lap_time is not None:
            hud.append(f"LAP TIME: {self.lap_time:.3f} s")
        return self.visualizer.render_lidar_frame(
            location=loc,
            heading=h,
            rays_m=rays_m,
            hud_lines=hud,
            flip=self.flip,
            contact=bool(info.get("contact_used", False)),
            width=width,
            height=height,
        )

    def render(self) -> Optional[np.ndarray]:
        if self.use_gl_canvas and self._page is not None:
            import cv2  # type: ignore

            raw = self._page.screenshot(type="jpeg", quality=80)
            arr = np.frombuffer(raw, dtype=np.uint8)
            frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if frame is not None:
                return cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        bgr = self.render_lidar_frame()
        if bgr.ndim == 3 and bgr.shape[2] == 3:
            return bgr[:, :, ::-1].copy()
        return bgr

    def close(self) -> None:
        for attr, fn in (("_context", "close"), ("_browser", "close"), ("_playwright", "stop")):
            obj = getattr(self, attr, None)
            if obj is not None:
                try:
                    getattr(obj, fn)()
                except Exception:
                    pass
                setattr(self, attr, None)
        self._page = None


if __name__ == "__main__":
    from stable_baselines3.common.env_checker import check_env

    env = BrowserGPEnv()
    try:
        check_env(env, warn=True)
        print(
            f"check_env passed! obs_shape={env.observation_space.shape}, "
            f"obs_dtype={env.observation_space.dtype}, "
            f"action_shape={env.action_space.shape}, "
            f"tm_version={env.tm_version}"
        )
    finally:
        env.close()
