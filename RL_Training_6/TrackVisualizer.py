"""TrackVisualizer adapted from TrackMania_AI-main_new/TrackVisualizer.py.

Supports:
1. TrackMania-compatible 2D image-based `lidar(location, heading)` fallback using track edges
   exported by `window.getTrackData()` in AAA Physics Core 2.
2. High-speed headless 2D bird's-eye rendering (`render_lidar_frame`) drawing the track edges,
   outer walls, centerline, car pose, heading arrow, and all 13 colored LiDAR rays + HUD telemetry.
   Works on Kaggle CPU without WebGL rendering overhead!
"""

from __future__ import annotations

import math
from typing import Iterable, Optional, Sequence, Tuple

import numpy as np

try:
    import cv2  # type: ignore
except ImportError:  # pragma: no cover - optional on minimal machines
    cv2 = None


def armin(tab: np.ndarray) -> int:
    nz = np.nonzero(tab)[0]
    if len(nz) != 0:
        return int(nz[0].item())
    return int(len(tab) - 1)


def rotate_image(image: np.ndarray, image_center: Tuple[int, int], angle: float) -> np.ndarray:
    if cv2 is None:
        return image
    rot_mat = cv2.getRotationMatrix2D(image_center, angle, 1.0)
    return cv2.warpAffine(image, rot_mat, (image.shape[1], image.shape[0]))


class TrackVisualizer:
    VIEW_WIDTH = 200
    VIEW_HEIGHT = 200
    VIEW_CENTER = (VIEW_WIDTH // 2, VIEW_HEIGHT // 2)
    MAX_DISTANCE = math.hypot(VIEW_HEIGHT, VIEW_WIDTH) / 2
    CONTACT_THRESHOLD = 0.035

    # Exact 13 angles matching AAA Physics Core 2 (left +90° -> center 0° -> right -90°)
    RAY_ANGLES_DEG = (90, 75, 60, 45, 30, 15, 0, -15, -30, -45, -60, -75, -90)
    RAY_ANGLES_RAD = tuple(math.radians(a) for a in RAY_ANGLES_DEG)

    def __init__(self, track_data: Optional[dict] = None, map_array: Optional[np.ndarray] = None):
        """Initialize from `window.getTrackData()` dict or TrackMania `[rx, rz, lx, lz]` array."""
        self.track_data = track_data or {}
        self.circuit = str(self.track_data.get("circuit", "track"))
        self.black_threshold = [55, 55, 55]

        if map_array is not None:
            edges = np.asarray(map_array, dtype=np.float32)
        elif "edges" in self.track_data and len(self.track_data["edges"]) > 0:
            edges = np.asarray(self.track_data["edges"], dtype=np.float32)
        else:
            edges = np.zeros((0, 4), dtype=np.float32)

        walls_raw = self.track_data.get("walls")
        center_raw = self.track_data.get("center")
        self.edges = edges
        self.walls = np.asarray(walls_raw, dtype=np.float32) if walls_raw else np.zeros((0, 4), dtype=np.float32)
        if center_raw:
            self.center = np.asarray(center_raw, dtype=np.float32)
        elif len(edges) > 0:
            self.center = edges.reshape((-1, 2, 2)).mean(axis=1)
        else:
            self.center = np.zeros((0, 2), dtype=np.float32)

        self.track_img: Optional[np.ndarray] = None
        self.min_x = 0
        self.min_z = 0
        self.max_x = 1
        self.max_z = 1
        self._trail: list[Tuple[float, float]] = []

        if len(edges) > 0:
            self._init_bounds()
            if cv2 is not None:
                self._set_axis_lidar()
                self._build_track_raster()

    def _init_bounds(self) -> None:
        xs = self.edges[:, [0, 2]]
        zs = self.edges[:, [1, 3]]
        if len(self.walls) > 0:
            xs = np.concatenate([xs, self.walls[:, [0, 2]]], axis=0)
            zs = np.concatenate([zs, self.walls[:, [1, 3]]], axis=0)
        pad = max(self.VIEW_WIDTH // 2, 60)
        self.min_x = int(math.floor(float(np.min(xs)))) - pad
        self.max_x = int(math.ceil(float(np.max(xs)))) + pad
        self.min_z = int(math.floor(float(np.min(zs)))) - pad
        self.max_z = int(math.ceil(float(np.max(zs)))) + pad

    def _build_track_raster(self) -> None:
        """Rasterize road edges in black on white (matches TrackMania_AI-main_new)."""
        w = max(1, int(self.max_x - self.min_x))
        h = max(1, int(self.max_z - self.min_z))
        # Guard against huge memory allocation on very large tracks
        if w * h > 36_000_000:
            self.track_img = None
            return
        img = np.ones((h, w, 3), dtype=np.uint8) * 255
        e = self.edges
        n = len(e)
        for i in range(n):
            cp0 = e[i]
            cp1 = e[(i + 1) % n]
            rx0, rz0 = int(cp0[0]) - self.min_x, int(cp0[1]) - self.min_z
            rx1, rz1 = int(cp1[0]) - self.min_x, int(cp1[1]) - self.min_z
            lx0, lz0 = int(cp0[2]) - self.min_x, int(cp0[3]) - self.min_z
            lx1, lz1 = int(cp1[2]) - self.min_x, int(cp1[3]) - self.min_z
            cv2.line(img, (rx0, rz0), (rx1, rz1), color=(0, 0, 0), thickness=2)
            cv2.line(img, (lx0, lz0), (lx1, lz1), color=(0, 0, 0), thickness=2)
        self.track_img = img

    def _set_axis_lidar(self) -> None:
        list_ax_x = []
        list_ax_y = []
        cx, cy = self.VIEW_CENTER[1], self.VIEW_CENTER[0]
        for angle in range(90, 280, 15):
            axis_x = []
            axis_y = []
            dx = math.cos(math.radians(angle))
            dy = math.sin(math.radians(angle))
            dist = 0
            while True:
                nx = int(cx + dist * dx)
                ny = int(cy + dist * dy)
                if nx <= 0 or ny <= 0 or ny >= self.VIEW_WIDTH - 1 or nx >= self.VIEW_HEIGHT - 1:
                    list_ax_x.append(np.array(axis_x, dtype=np.int32))
                    list_ax_y.append(np.array(axis_y, dtype=np.int32))
                    break
                axis_x.append(nx)
                axis_y.append(ny)
                dist += 1
        self.list_axis_x = list_ax_x
        self.list_axis_y = list_ax_y

    def lidar_13(self, img: np.ndarray, show: bool = False) -> np.ndarray:
        distances = []
        for axis_x, axis_y in zip(self.list_axis_x, self.list_axis_y):
            hits = np.all(img[axis_x, axis_y] < self.black_threshold, axis=1)
            index = armin(hits)
            if show and cv2 is not None:
                cv2.line(img, self.VIEW_CENTER, (int(axis_y[index]), int(axis_x[index])), (255, 255, 0), 1)
            distances.append(np.float32(index))
        return np.array(distances, dtype=np.float32)

    def lidar(self, location: Sequence[float], theta: float, show: bool = False) -> np.ndarray:
        """TrackMania-compatible raster LiDAR fallback (normalized by MAX_DISTANCE)."""
        if cv2 is None or self.track_img is None:
            return np.ones(len(self.RAY_ANGLES_DEG), dtype=np.float32)
        x = int(location[0]) - self.min_x
        z = int(location[1]) - self.min_z
        hw, hh = self.VIEW_WIDTH // 2, self.VIEW_HEIGHT // 2
        if z - hh < 0 or x - hw < 0 or z + hh > self.track_img.shape[0] or x + hw > self.track_img.shape[1]:
            return np.zeros(len(self.RAY_ANGLES_DEG), dtype=np.float32)
        crop = self.track_img[z - hh : z + hh, x - hw : x + hw, :].copy()
        rot = rotate_image(crop, self.VIEW_CENTER, math.degrees(theta + math.pi / 2))
        return self.lidar_13(rot, show=show) / self.MAX_DISTANCE

    def reset_trail(self) -> None:
        self._trail.clear()

    def render_lidar_frame(
        self,
        location: Sequence[float],
        heading: float,
        rays_m: Sequence[float],
        hud_lines: Optional[Iterable[str]] = None,
        flip: bool = False,
        contact: bool = False,
        width: int = 800,
        height: int = 600,
        view_range_m: float = 130.0,
    ) -> np.ndarray:
        """Render a crisp 2D top-down BGR frame centered on the car (no WebGL required!).

        Also draws a minimap of the whole circuit in the top-right corner and optional HUD text.
        """
        if cv2 is None:
            return np.zeros((height, width, 3), dtype=np.uint8)

        frame = np.full((height, width, 3), (24, 28, 34), dtype=np.uint8)
        cx_px, cy_px = width // 2, int(height * 0.62)
        scale = min(width, height) / (2.0 * view_range_m)

        px, pz = float(location[0]), float(location[1])
        self._trail.append((px, pz))
        if len(self._trail) > 400:
            self._trail.pop(0)

        # Rotate world so car's heading always points straight UP on screen
        sin_h = math.sin(heading)
        cos_h = math.cos(heading)
        # Forward unit vector = (sin_h, cos_h), Right unit vector = (-cos_h, sin_h)
        def to_screen(wx: float, wz: float) -> Tuple[int, int]:
            dx = wx - px
            dz = wz - pz
            fwd = dx * sin_h + dz * cos_h
            right = -dx * cos_h + dz * sin_h
            sx = int(round(cx_px + right * scale))
            sy = int(round(cy_px - fwd * scale))
            return sx, sy

        # Draw local window of outer walls, asphalt polygon, and centerline
        def draw_loop(pts_rx: np.ndarray, pts_rz: np.ndarray, pts_lx: np.ndarray, pts_lz: np.ndarray, edge_col, wall_only=False):
            n = len(pts_rx)
            if n < 2:
                return
            dist2 = (pts_rx - px) ** 2 + (pts_rz - pz) ** 2
            max_r2 = (view_range_m * 2.2) ** 2
            mask = dist2 < max_r2
            idxs = np.nonzero(mask)[0]
            for i in idxs:
                j = (i + 1) % n
                r0 = to_screen(float(pts_rx[i]), float(pts_rz[i]))
                r1 = to_screen(float(pts_rx[j]), float(pts_rz[j]))
                l0 = to_screen(float(pts_lx[i]), float(pts_lz[i]))
                l1 = to_screen(float(pts_lx[j]), float(pts_lz[j]))
                if not wall_only:
                    poly = np.array([r0, r1, l1, l0], dtype=np.int32)
                    cv2.fillConvexPoly(frame, poly, (52, 56, 62))
                cv2.line(frame, r0, r1, edge_col, 2, lineType=cv2.LINE_AA)
                cv2.line(frame, l0, l1, edge_col, 2, lineType=cv2.LINE_AA)

        if len(self.edges) > 0:
            draw_loop(self.edges[:, 0], self.edges[:, 1], self.edges[:, 2], self.edges[:, 3], (225, 230, 235), wall_only=False)
        if len(self.walls) > 0:
            draw_loop(self.walls[:, 0], self.walls[:, 1], self.walls[:, 2], self.walls[:, 3], (90, 95, 195), wall_only=True)

        # Draw recent trail
        if len(self._trail) >= 2:
            pts = np.array([to_screen(tx, tz) for tx, tz in self._trail[-180:]], dtype=np.int32)
            cv2.polylines(frame, [pts], False, (80, 190, 255), 2, lineType=cv2.LINE_AA)

        # Draw 13 LiDAR rays (left +90° -> center 0° -> right -90° in car frame)
        for ang_deg, dist_m in zip(self.RAY_ANGLES_DEG, rays_m):
            d = min(float(dist_m), view_range_m * 1.4)
            # In screen coordinates, car heading is UP (-y), left is (-x), right is (+x)
            rad = math.radians(ang_deg)
            ex = int(round(cx_px - math.sin(rad) * d * scale))
            ey = int(round(cy_px - math.cos(rad) * d * scale))
            t = max(0.0, min(1.0, float(dist_m) / 60.0))
            col = (40, int(60 + 190 * t), int(255 * (1.0 - t * 0.6)))
            cv2.line(frame, (cx_px, cy_px), (ex, ey), col, 2, lineType=cv2.LINE_AA)
            cv2.circle(frame, (ex, ey), 3, col, -1, lineType=cv2.LINE_AA)

        # Draw car triangle
        car_col = (50, 60, 255) if contact else (0, 235, 160)
        tri = np.array([[cx_px, cy_px - 11], [cx_px - 6, cy_px + 9], [cx_px + 6, cy_px + 9]], dtype=np.int32)
        cv2.fillConvexPoly(frame, tri, car_col)
        cv2.polylines(frame, [tri], True, (255, 255, 255), 1, lineType=cv2.LINE_AA)

        # Draw minimap in top-right corner
        if len(self.center) > 2:
            mw, mh = 180, 140
            ox, oy = width - mw - 16, 16
            cv2.rectangle(frame, (ox, oy), (ox + mw, oy + mh), (15, 18, 22), -1)
            cv2.rectangle(frame, (ox, oy), (ox + mw, oy + mh), (70, 78, 90), 1)
            mn_x, mx_x = float(np.min(self.center[:, 0])), float(np.max(self.center[:, 0]))
            mn_z, mx_z = float(np.min(self.center[:, 1])), float(np.max(self.center[:, 1]))
            span = max(mx_x - mn_x, mx_z - mn_z, 1.0)
            ms = min(mw - 20, mh - 20) / span
            mid_x = (mn_x + mx_x) * 0.5
            mid_z = (mn_z + mx_z) * 0.5
            mcx, mcy = ox + mw * 0.5, oy + mh * 0.5
            mpts = np.stack([mcx + (self.center[:, 0] - mid_x) * ms, mcy - (self.center[:, 1] - mid_z) * ms], axis=1).astype(np.int32)
            cv2.polylines(frame, [mpts], True, (160, 170, 185), 2, lineType=cv2.LINE_AA)
            cpx = int(round(mcx + (px - mid_x) * ms))
            cpy = int(round(mcy - (pz - mid_z) * ms))
            cv2.circle(frame, (cpx, cpy), 4, (0, 235, 160), -1, lineType=cv2.LINE_AA)

        # HUD panel top-left
        lines = list(hud_lines) if hud_lines else []
        if flip:
            lines.append("MIRROR FLIP: ON")
        if contact:
            lines.append("CONTACT!")
        if lines:
            box_h = 18 + 22 * len(lines)
            cv2.rectangle(frame, (12, 12), (340, 12 + box_h), (15, 18, 22), -1)
            cv2.rectangle(frame, (12, 12), (340, 12 + box_h), (70, 78, 90), 1)
            for idx, text in enumerate(lines):
                col = (80, 90, 255) if text == "CONTACT!" else (235, 240, 245)
                cv2.putText(frame, text, (22, 34 + idx * 22), cv2.FONT_HERSHEY_SIMPLEX, 0.55, col, 1, cv2.LINE_AA)

        return frame


def _wrap_pi(angle: float) -> float:
    return (angle + math.pi) % (2.0 * math.pi) - math.pi


def build_track_from_circuit_json(circuit_json: dict, edge_margin: float = 0.6) -> dict:
    """Build a TrackMania-compatible track_data dict from AAA-physics-core's /circuits/<name>.json.

    Matches AAA Physics Core 2's src/track.js Catmull-Rom spline and ~2 m uniform resampling so
    Python-side 13-ray analytical LiDAR matches native JS LiDAR when running against a legacy
    Cloudflare Worker (rl_version=0, tm_version=0).
    """
    pts = circuit_json.get("pts") or []
    n_pts = len(pts)
    if n_pts < 4:
        raise ValueError(f"Circuit JSON has too few points ({n_pts})")

    def cr(a: float, b: float, c: float, d: float, t: float) -> float:
        return 0.5 * (
            2.0 * b
            + (c - a) * t
            + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t
            + (3.0 * b - a - 3.0 * c + d) * t * t * t
        )

    dense_x: list[float] = []
    dense_z: list[float] = []
    for i in range(n_pts):
        p0 = pts[(i - 1) % n_pts]
        p1 = pts[i]
        p2 = pts[(i + 1) % n_pts]
        p3 = pts[(i + 2) % n_pts]
        for j in range(32):
            t = j / 32.0
            dense_x.append(cr(p0[0], p1[0], p2[0], p3[0], t))
            dense_z.append(cr(p0[1], p1[1], p2[1], p3[1], t))

    m = len(dense_x)
    cum = [0.0] * (m + 1)
    for i in range(1, m + 1):
        ax, az = dense_x[i - 1], dense_z[i - 1]
        bx, bz = dense_x[i % m], dense_z[i % m]
        cum[i] = cum[i - 1] + math.hypot(bx - ax, bz - az)

    length = cum[m]
    N = max(16, int(round(length / 2.0)))
    ds = length / N
    half_w = float(circuit_json.get("width", 10.0)) * 0.5
    edge_w = half_w + float(edge_margin)

    tx_arr = [0.0] * N
    tz_arr = [0.0] * N
    cx_arr = [0.0] * N
    cz_arr = [0.0] * N
    j = 0
    for i in range(N):
        s = i * ds
        while j + 1 < m and cum[j + 1] < s:
            j += 1
        span = max(1e-9, cum[j + 1] - cum[j])
        f = (s - cum[j]) / span
        a = j
        b = (j + 1) % m
        cx_arr[i] = dense_x[a] + (dense_x[b] - dense_x[a]) * f
        cz_arr[i] = dense_z[a] + (dense_z[b] - dense_z[a]) * f

    nx_arr = [0.0] * N
    nz_arr = [0.0] * N
    th_arr = [0.0] * N
    for i in range(N):
        a = (i - 1) % N
        b = (i + 1) % N
        dx = cx_arr[b] - cx_arr[a]
        dz = cz_arr[b] - cz_arr[a]
        l = max(1e-9, math.hypot(dx, dz))
        tx_arr[i] = dx / l
        tz_arr[i] = dz / l
        nx_arr[i] = tz_arr[i]   # driver's left
        nz_arr[i] = -tx_arr[i]
        th_arr[i] = math.atan2(dx, dz)

    stride = 2
    edges = []
    walls = []
    center = []
    edge_l_pts = []
    edge_r_pts = []
    for i in range(N):
        lx = cx_arr[i] + nx_arr[i] * edge_w
        lz = cz_arr[i] + nz_arr[i] * edge_w
        rx = cx_arr[i] - nx_arr[i] * edge_w
        rz = cz_arr[i] - nz_arr[i] * edge_w
        edge_l_pts.append([lx, lz])
        edge_r_pts.append([rx, rz])
        if i % stride == 0:
            edges.append([rx, rz, lx, lz])
            walls.append([rx, rz, lx, lz])
            center.append([cx_arr[i], cz_arr[i]])

    return {
        "circuit": str(circuit_json.get("id", "track")),
        "name": str(circuit_json.get("name", "Track")),
        "length": float(length),
        "halfW": float(half_w),
        "edgeMargin": float(edge_margin),
        "ds": float(ds * stride),
        "N": len(edges),
        "lidar_angles_deg": list(TrackVisualizer.RAY_ANGLES_DEG),
        "edges": edges,
        "walls": walls,
        "center": center,
        "_spline": {
            "N": N,
            "ds": float(ds),
            "len": float(length),
            "halfW": float(half_w),
            "edgeW": float(edge_w),
            "x": np.asarray(cx_arr, dtype=np.float32),
            "z": np.asarray(cz_arr, dtype=np.float32),
            "nx": np.asarray(nx_arr, dtype=np.float32),
            "nz": np.asarray(nz_arr, dtype=np.float32),
            "th": np.asarray(th_arr, dtype=np.float32),
            "edgeL": np.asarray(edge_l_pts, dtype=np.float32),
            "edgeR": np.asarray(edge_r_pts, dtype=np.float32),
        },
    }


def compute_lidar13_from_spline(
    spline: dict,
    s_pos: float,
    d_lat: float,
    heading_err: float,
    max_dist: float = 250.0,
    scale: str = "sqrt",
) -> dict:
    """Compute exact 13-ray analytical LiDAR distances in Python using track_data['_spline'].

    Returns dict with x, z, h, lidar_edge, lidar_edge_m, lidar_wall, lidar_wall_m.
    """
    N = int(spline["N"])
    ds = float(spline["ds"])
    length = float(spline["len"])
    edge_w = float(spline["edgeW"])
    s_mod = (float(s_pos) % length + length) % length
    idx = int(round(s_mod / ds)) % N

    nx = float(spline["nx"][idx])
    nz = float(spline["nz"][idx])
    px = float(spline["x"][idx]) + nx * float(d_lat)
    pz = float(spline["z"][idx]) + nz * float(d_lat)
    h = float(spline["th"][idx]) + _wrap_pi(float(heading_err))

    # Window matching AAA Physics Core 2 (stride=2 for speed)
    stride = 2
    back_steps = max(20, int(round(60.0 / ds)))
    fwd_steps = max(120, int(math.ceil(max_dist / ds)) + 30)
    qs = np.arange(-back_steps, fwd_steps, stride, dtype=np.int32)
    i0 = (idx + qs) % N
    i1 = (i0 + stride) % N

    edge_l = spline["edgeL"]
    edge_r = spline["edgeR"]
    seg_a = np.concatenate([edge_l[i0], edge_r[i0]], axis=0)
    seg_b = np.concatenate([edge_l[i1], edge_r[i1]], axis=0)
    seg_s = seg_b - seg_a  # (M, 2)

    angles = h + np.asarray(TrackVisualizer.RAY_ANGLES_RAD, dtype=np.float32)
    dirs = np.stack([np.sin(angles), np.cos(angles)], axis=1)  # (13, 2)

    p = np.array([px, pz], dtype=np.float32)
    qp = seg_a - p[None, :]  # (M, 2)
    den = dirs[:, 0:1] * seg_s[None, :, 1] - dirs[:, 1:2] * seg_s[None, :, 0]
    valid = np.abs(den) > 1e-7
    safe_den = np.where(valid, den, 1.0)
    num_t = qp[:, 0] * seg_s[:, 1] - qp[:, 1] * seg_s[:, 0]
    num_u = qp[None, :, 0] * dirs[:, 1:2] - qp[None, :, 1] * dirs[:, 0:1]

    t = np.where(valid, num_t[None, :] / safe_den, max_dist)
    u = np.where(valid, num_u / safe_den, -1.0)
    hit = valid & (t >= 0.0) & (t < max_dist) & (u >= 0.0) & (u <= 1.0)
    dists = np.min(np.where(hit, t, max_dist), axis=1).astype(np.float32)

    # Outward-ray zeroing when already beyond the road edge (matches AAA Physics Core 2)
    out_left = d_lat > edge_w
    out_right = d_lat < -edge_w
    if out_left or out_right:
        dot_n = dirs[:, 0] * nx + dirs[:, 1] * nz
        if out_left:
            dists = np.where(dot_n >= -1e-4, 0.0, dists)
        if out_right:
            dists = np.where(dot_n <= 1e-4, 0.0, dists)

    ratio = np.clip(dists / max_dist, 0.0, 1.0)
    normed = ratio if scale == "linear" else np.sqrt(ratio)
    edge_m = [float(v) for v in dists]
    edge_norm = [float(v) for v in normed]
    return {
        "x": px,
        "z": pz,
        "h": h,
        "lidar_edge_m": edge_m,
        "lidar_edge": edge_norm,
        "lidar_wall_m": edge_m,
        "lidar_wall": edge_norm,
    }

