"""Shared helpers: cached downloads and small geometry functions (standard library only)."""
import json, math, os, time, urllib.request, urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'circuits'))
UA = 'circuit-fetch/1.0'


def cached(name, url, data=None, tries=4, pause=0.0, ok=None):
    """Return the bytes of `url`, downloading only if cache/<name> is missing."""
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, name)
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return open(path, 'rb').read()
    err = None
    for k in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={'User-Agent': UA})
            body = urllib.request.urlopen(req, timeout=90).read()
            if ok and not ok(body):
                raise ValueError('unexpected reply')
            with open(path, 'wb') as f:
                f.write(body)
            if pause:
                time.sleep(pause)
            return body
        except Exception as e:  # rate limits and timeouts: wait and retry
            err = e
            time.sleep(3 + 5 * k)
    raise RuntimeError(f'{name}: {err}')


def project(lonlat, lon0=None, lat0=None):
    """Longitude/latitude -> local metres, x east and y north, around (lon0, lat0)."""
    if lon0 is None:
        lon0 = sum(p[0] for p in lonlat) / len(lonlat)
        lat0 = sum(p[1] for p in lonlat) / len(lonlat)
    # WGS84 metres per degree at latitude lat0
    phi = math.radians(lat0)
    my = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi)
    mx = 111412.84 * math.cos(phi) - 93.5 * math.cos(3 * phi) + 0.118 * math.cos(5 * phi)
    return [((p[0] - lon0) * mx, (p[1] - lat0) * my) for p in lonlat], (lon0, lat0, mx, my)


def unproject(xy, frame):
    lon0, lat0, mx, my = frame
    return [(lon0 + p[0] / mx, lat0 + p[1] / my) for p in xy]


def loop_len(P):
    return sum(math.hypot(P[(i + 1) % len(P)][0] - P[i][0], P[(i + 1) % len(P)][1] - P[i][1]) for i in range(len(P)))


def signed_area(P):
    """> 0 = counter-clockwise when x is east and y is north."""
    return 0.5 * sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))


def resample(P, step=None, n=None, closed=True):
    """Points at equal distance along a polyline (linear interpolation)."""
    Q = list(P) + ([P[0]] if closed else [])
    cum = [0.0]
    for a, b in zip(Q, Q[1:]):
        cum.append(cum[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    L = cum[-1]
    if n is None:
        n = max(3, round(L / step))
    out, j = [], 0
    m = n if closed else n - 1
    for i in range(n):
        s = L * i / m
        while j < len(cum) - 2 and cum[j + 1] < s:
            j += 1
        d = cum[j + 1] - cum[j]
        f = (s - cum[j]) / d if d > 0 else 0
        out.append(tuple(Q[j][k] + (Q[j + 1][k] - Q[j][k]) * f for k in range(len(Q[j]))))
    return out


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    d2 = dx * dx + dy * dy
    t = 0 if d2 == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d2))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t


class Near:
    """Nearest-point lookup against a closed polyline, using a coarse grid."""

    def __init__(self, P, cell=60.0, closed=True):
        self.P, self.cell, self.grid = P, cell, {}
        self.n = len(P) if closed else len(P) - 1
        for i in range(self.n):
            a, b = P[i], P[(i + 1) % len(P)]
            steps = int(math.hypot(b[0] - a[0], b[1] - a[1]) / (cell / 2)) + 1
            for k in range(steps + 1):
                key = (int((a[0] + (b[0] - a[0]) * k / steps) // cell), int((a[1] + (b[1] - a[1]) * k / steps) // cell))
                self.grid.setdefault(key, set()).add(i)

    def query(self, p, reach=3):
        """(distance, segment index, position 0..1 on that segment); distance is inf if nothing is near."""
        cx, cy = int(p[0] // self.cell), int(p[1] // self.cell)
        best = (float('inf'), -1, 0.0)
        for r in range(reach + 1):
            for gx in range(cx - r, cx + r + 1):
                for gy in range(cy - r, cy + r + 1):
                    if max(abs(gx - cx), abs(gy - cy)) != r:
                        continue
                    for i in self.grid.get((gx, gy), ()):
                        d, t = seg_dist(p, self.P[i], self.P[(i + 1) % len(self.P)])
                        if d < best[0]:
                            best = (d, i, t)
            if best[0] < r * self.cell:
                break
        return best


def fit_similarity(A, B, scale=True):
    """Rotation + uniform scale + shift that best maps points A onto points B (least squares).
    Returns (function, rms error, rotation in degrees, scale)."""
    n = len(A)
    ax, ay = sum(p[0] for p in A) / n, sum(p[1] for p in A) / n
    bx, by = sum(p[0] for p in B) / n, sum(p[1] for p in B) / n
    sxx = sxy = saa = 0.0
    for p, q in zip(A, B):
        px, py, qx, qy = p[0] - ax, p[1] - ay, q[0] - bx, q[1] - by
        sxx += px * qx + py * qy
        sxy += px * qy - py * qx
        saa += px * px + py * py
    th = math.atan2(sxy, sxx)
    s = math.hypot(sxx, sxy) / saa if scale else 1.0
    c, sn = math.cos(th) * s, math.sin(th) * s

    def f(p):
        px, py = p[0] - ax, p[1] - ay
        return (bx + c * px - sn * py, by + sn * px + c * py)
    rms = math.sqrt(sum((f(p)[0] - q[0]) ** 2 + (f(p)[1] - q[1]) ** 2 for p, q in zip(A, B)) / n)
    return f, rms, math.degrees(th), s


def load_json(name):
    return json.load(open(os.path.join(CACHE, name), encoding='utf-8'))
