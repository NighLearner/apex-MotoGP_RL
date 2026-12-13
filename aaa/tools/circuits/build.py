"""Turn the cached sources into public/circuits/<id>.json and index.json.

  python3 build.py             all circuits
  python3 build.py monza spa   only these (index.json is rebuilt from every file present)
  --dry          build and report, write nothing
  --noheights    do not ask the height servers (everything comes out flat)
  --tumwidth     with --realwidth: the database's edges even where traced/<id>-edges.json has the photo's
  --heights=car  take heights from the Formula 1 car lap instead of a height model (no open licence: see README)
  --shapes=a,b   only try these shapes (raceway, roads, raceway@lap, roads@lap, roads+jumps@lap, bacinger)

How a circuit is made (details in README.md):
  1. bacinger/f1-circuits gives a hand-drawn line of the current Formula 1 layout. It is the guide.
  2. The OpenStreetMap ways are joined into one loop by following that guide. That loop is the shape.
     If OpenStreetMap cannot close the lap, the guide itself becomes the shape.
  3. A lap of real Formula 1 car positions (OpenF1 and MultiViewer APIs) is laid over the shape. It is only used
     to find the racing direction and the start/finish line, and to measure how well shape and heights agree.
  4. Heights come from a public height model, smoothed along the lap; if they do not follow the heights the car
     reported, the circuit is written flat.
  5. Control points are placed closer together where the track bends more.
"""
import csv, heapq, json, math, os, re, statistics, sys, time, urllib.request
from circuits import CIRCUITS, FIA_WIDTH
from lib import *
import fetch

DS = 2.0                 # spacing of the dense working line, metres
SMOOTH_SIGMA = 4.0       # metres; first pass, only to read how tight each bend is
SMOOTH_MIN, SMOOTH_MAX, SHRINK = 3.5, 14.0, 0.5  # metres; see dense_smooth
ELEV_STEP = 20.0         # metres between height samples
ELEV_SIGMA = 35.0        # metres; height models have cells of 25-30 m with a few metres of noise
BELIEVE = 0.5            # heights are kept when their error is under this share of the spread of the real heights
PIT = re.compile(r'pit ?lane|\bpit$|circuitpit$|des stands|bokszutca|boxenstra|pitstraat', re.I)


class Skip(Exception):
    pass


# ---------- dense line helpers ----------

def gauss_closed(vals, sigma_steps):
    r = max(1, int(3 * sigma_steps))
    w = [math.exp(-0.5 * (q / sigma_steps) ** 2) for q in range(-r, r + 1)]
    tot, n = sum(w), len(vals)
    return [sum(w[q + r] * vals[(i + q) % n] for q in range(-r, r + 1)) / tot for i in range(n)]


def dense_smooth(P, smin=SMOOTH_MIN):
    """A smooth 2 m line from map points placed by hand.
    A curve is first run through the points, so a bend drawn with few points is round and not a row of corners.
    Then it is smoothed along its length: only over a few metres in tight corners (so a hairpin keeps its size),
    over more on fast bends and straights, where the hand-placed points would otherwise make the steering wobble."""
    D0 = resample(spline_through_sparse(P), step=DS)
    n, ds = len(D0), loop_len(D0) / len(D0)
    first = list(zip(gauss_closed([p[0] for p in D0], SMOOTH_SIGMA / ds), gauss_closed([p[1] for p in D0], SMOOTH_SIGMA / ds)))
    k = [abs(v) for v in curvature(first)]
    w = int(15 / ds)
    kmax = [max(k[(i + q) % n] for q in range(-w, w + 1)) for i in range(n)]
    # smoothing over sigma metres pulls a bend of radius R inwards by about sigma^2 / 2R; keep that under SHRINK
    sig = gauss_closed([min(SMOOTH_MAX, max(smin, math.sqrt(2 * SHRINK / max(kk, 1e-9)))) for kk in kmax], 8 / ds)
    out = []
    for i in range(n):
        s = sig[i] / ds
        r = int(3 * s) + 1
        tot = x = y = 0.0
        for q in range(-r, r + 1):
            g = math.exp(-0.5 * (q / s) ** 2)
            p = D0[(i + q) % n]
            tot += g
            x += g * p[0]
            y += g * p[1]
        out.append((x / tot, y / tot))
    return resample(out, step=DS)


def curvature(D):
    n, ds = len(D), loop_len(D) / len(D)
    th = [math.atan2(D[(i + 1) % n][1] - D[i - 1][1], D[(i + 1) % n][0] - D[i - 1][0]) for i in range(n)]
    k = []
    for i in range(n):
        d = th[(i + 1) % n] - th[i - 1]
        d = (d + math.pi) % (2 * math.pi) - math.pi
        k.append(d / (2 * ds))
    return k


def spline_through_sparse(P):
    """A smooth line through hand-drawn points that are far apart: centripetal Catmull-Rom.
    Long legs first get extra points near their ends, so a straight stays straight."""
    Q, n = [], len(P)
    for i in range(n):
        a, b = P[i], P[(i + 1) % n]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        prev = math.hypot(a[0] - P[i - 1][0], a[1] - P[i - 1][1])
        nxt = math.hypot(P[(i + 2) % n][0] - b[0], P[(i + 2) % n][1] - b[1])
        Q.append(a)
        cuts = []
        if L > 2.2 * prev:
            cuts.append(min(prev, L / 3) / L)
        if L > 2.2 * nxt:
            cuts.append(1 - min(nxt, L / 3) / L)
        for t in sorted(cuts):
            Q.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    out, n = [], len(Q)
    for i in range(n):
        p0, p1, p2, p3 = Q[i - 1], Q[i], Q[(i + 1) % n], Q[(i + 2) % n]
        t0 = 0.0
        t1 = t0 + math.hypot(p1[0] - p0[0], p1[1] - p0[1]) ** 0.5
        t2 = t1 + math.hypot(p2[0] - p1[0], p2[1] - p1[1]) ** 0.5
        t3 = t2 + math.hypot(p3[0] - p2[0], p3[1] - p2[1]) ** 0.5
        steps = max(2, int(math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 1.5))
        for j in range(steps):
            t = t1 + (t2 - t1) * j / steps
            pt = []
            for k in (0, 1):
                a1 = (t1 - t) / (t1 - t0) * p0[k] + (t - t0) / (t1 - t0) * p1[k]
                a2 = (t2 - t) / (t2 - t1) * p1[k] + (t - t1) / (t2 - t1) * p2[k]
                a3 = (t3 - t) / (t3 - t2) * p2[k] + (t - t2) / (t3 - t2) * p3[k]
                b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
                b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
                pt.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
            out.append(tuple(pt))
    return out


# ---------- OpenStreetMap: join the ways into one lap by following the guide ----------

def osm_graph(elements, frame, roads):
    lon0, lat0, mx, my = frame
    xy, adj, way_tags = {}, {}, {}

    def link(a, b, wid, fwd):
        L = math.hypot(xy[b][0] - xy[a][0], xy[b][1] - xy[a][1])
        adj.setdefault(a, {})[b] = (L, wid, fwd)
        adj.setdefault(b, {})[a] = (L, wid, not fwd)

    for w in elements:
        t = w.get('tags', {})
        if w['type'] != 'way' or t.get('sport') == 'karting' or t.get('area') == 'yes' or t.get('historic') == 'ruins':
            continue
        if t.get('highway') == 'raceway' and (any(PIT.search(t.get(k, '')) for k in ('name', 'name:en')) or t.get('raceway') == 'pit_lane'):
            continue
        if not roads and t.get('highway') != 'raceway':
            continue
        way_tags[w['id']] = t
        ids = w['nodes']
        for nid, g in zip(ids, w['geometry']):
            xy[nid] = ((g['lon'] - lon0) * mx, (g['lat'] - lat0) * my)
        for i in range(len(ids) - 1):
            a, b = ids[i], ids[i + 1]
            L = math.hypot(xy[b][0] - xy[a][0], xy[b][1] - xy[a][1])
            parts = max(1, math.ceil(L / 8.0))  # extra points on long legs, so snapping to points is enough
            prev = a
            for j in range(1, parts):
                nid = (w['id'], i, j)
                xy[nid] = (xy[a][0] + (xy[b][0] - xy[a][0]) * j / parts, xy[a][1] + (xy[b][1] - xy[a][1]) * j / parts)
                link(prev, nid, w['id'], True)
                prev = nid
            link(prev, b, w['id'], True)
    return xy, adj, way_tags


def add_jumps(xy, adj, reach=22.0):
    """Street circuits cross medians and squares where no road is mapped. Link map points on different ways
    that are close together, so the lap can step across; such a step costs far more than staying on a road."""
    cell, grid = reach, {}
    way = {n: next(iter(adj[n].values()))[1] for n in adj}
    for n in adj:
        grid.setdefault((int(xy[n][0] // cell), int(xy[n][1] // cell)), []).append(n)
    extra = []
    for n in adj:
        cx, cy = int(xy[n][0] // cell), int(xy[n][1] // cell)
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for m in grid.get((gx, gy), ()):
                    if way[m] != way[n] and m not in adj[n]:
                        L = math.hypot(xy[m][0] - xy[n][0], xy[m][1] - xy[n][1])
                        if L <= reach:
                            extra.append((n, m, L))
    for n, m, L in extra:
        adj[n][m] = (L, None, True)


def follow_guide(guide, xy, adj, spacing=60.0, reach=28.0, K=4):
    """The loop through the map graph that stays closest to the guide line.
    Marks along the guide each get a few nearby map points; the cheapest chain of paths between them wins."""
    near = Near(guide)
    off = {n: near.query(p, reach=2)[0] for n, p in xy.items()}
    cell, grid = 30.0, {}
    for n, p in xy.items():
        grid.setdefault((int(p[0] // cell), int(p[1] // cell)), []).append(n)
    marks = resample(guide, step=spacing)
    cands = []
    for i, m in enumerate(marks):
        cx, cy = int(m[0] // cell), int(m[1] // cell)
        per_way = {}
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for n in grid.get((gx, gy), ()):
                    d = math.hypot(xy[n][0] - m[0], xy[n][1] - m[1])
                    if d <= reach:
                        wid = next(iter(adj[n].values()))[1]
                        if wid not in per_way or d < per_way[wid][0]:
                            per_way[wid] = (d, n)
        best = sorted(per_way.values(), key=lambda t: t[0])[:K]
        if not best:
            raise Skip(f'no mapped track within {reach:.0f} m of the guide at mark {i} of {len(marks)}')
        cands.append(best)

    def edge_cost(a, b):
        o = (min(off[a], 60) + min(off[b], 60)) / 2
        L, wid, _ = adj[a][b]
        return (L if wid is not None else 4 * L + 20) * (1 + (o / 9.0) ** 2)

    def paths_from(src, targets, bound):
        dist, prev, heap, left = {src: 0.0}, {}, [(0.0, 0, src)], set(targets)
        tick = 0
        while heap and left:
            d, _, u = heapq.heappop(heap)
            if d > dist.get(u, 1e18):
                continue
            left.discard(u)
            if d > bound:
                break
            for v in adj[u]:
                nd = d + edge_cost(u, v)
                if nd < dist.get(v, 1e18):
                    dist[v], prev[v] = nd, u
                    tick += 1
                    heapq.heappush(heap, (nd, tick, v))
        return dist, prev

    n = len(marks)
    hop = []  # hop[i][a] = (dist, prev) from candidate a of mark i towards the candidates of mark i+1
    for i in range(n):
        nxt = [c[1] for c in cands[(i + 1) % n]]
        hop.append([paths_from(c[1], nxt, 14 * spacing) for c in cands[i]])
    best_total, best_chain = 1e18, None
    for s in range(len(cands[0])):
        cost = {s: 3 * cands[0][s][0]}
        back = []
        for i in range(n):
            nxt_c = cands[(i + 1) % n]
            new, bk = {}, {}
            for a, ca in cost.items():
                dist = hop[i][a][0]
                for b, (snap, node) in enumerate(nxt_c):
                    if i == n - 1 and b != s:
                        continue
                    if node in dist:
                        t = ca + dist[node] + (3 * snap if i < n - 1 else 0)
                        if t < new.get(b, 1e18):
                            new[b], bk[b] = t, a
            if not new:
                cost = None
                break
            cost = new
            back.append(bk)
        if cost and s in cost and cost[s] < best_total:
            chain, b = [s], s
            for i in range(n - 1, -1, -1):
                b = back[i][b]
                chain.append(b)
            best_total, best_chain = cost[s], chain[::-1]
    if best_chain is None:
        # say where the lap breaks: the first mark from which no candidate reaches the next mark
        for i in range(n):
            nxt = [c[1] for c in cands[(i + 1) % n]]
            if not any(t in hop[i][a][0] for a in range(len(cands[i])) for t in nxt):
                m = marks[i]
                raise Skip(f'mapped track is not connected near guide mark {i} of {n} ({m[0]:.0f}, {m[1]:.0f})')
        raise Skip('no closed lap found in the map data')
    path = []
    for i in range(n):
        a, b = best_chain[i], best_chain[i + 1]
        src, dst = cands[i][a][1], cands[(i + 1) % n][b][1]
        prev, leg, u = hop[i][a][1], [], dst
        while u != src:
            leg.append(u)
            u = prev[u]
        path.extend(reversed(leg))
    if len(set(path)) != len(path):
        raise Skip('the lap found in the map data doubles back on itself')
    fwd = [adj[path[i - 1]][path[i]] for i in range(len(path))]
    return path, fwd


def osm_centreline(c, guide, frame, roads, jumps=False):
    """(points, share of one-way tagged track driven the tagged way, share that is tagged as raceway)"""
    name = f"osm_{'roads' if roads else 'raceway'}_{c['id']}.json"
    if not os.path.exists(os.path.join(CACHE, name)):
        if not roads:
            raise Skip('no OpenStreetMap download in cache (run fetch.py)')
        fetch.fetch_roads(c, FEATS[c['bac']])
    xy, adj, tags = osm_graph(load_json(name)['elements'], frame, roads)
    if not adj:
        raise Skip('no raceway ways')
    if jumps:
        add_jumps(xy, adj)
    path, legs = follow_guide(guide, xy, adj)
    stepped = sum(l[0] for l in legs if l[1] is None)
    if stepped > 40:
        # a few steps across a median are fine; a lap that crosses a car park this way is a guess, not a map
        raise Skip(f'{stepped:.0f} m of the lap is not on any mapped road')
    legs = [l for l in legs if l[1] is not None]
    P = [xy[n] for n in path if not isinstance(n, tuple)]
    ow_f = sum(L for L, wid, f in legs if tags[wid].get('oneway') == 'yes' and f)
    ow_b = sum(L for L, wid, f in legs if tags[wid].get('oneway') == 'yes' and not f)
    race = sum(L for L, wid, f in legs if tags[wid].get('highway') == 'raceway') / sum(L for L, _, _ in legs)
    oneway = ow_f / (ow_f + ow_b) if ow_f + ow_b > 0.3 * loop_len(P) else None
    return P, oneway, race


# ---------- laying a reference lap over the shape ----------

def overlay(ref, D, closed_ref=True):
    """Fit the reference line (any rotation, shift and size, never mirrored) onto the dense loop D.
    Returns the fitted reference points, which way round it runs on D (+1 same order), and error figures."""
    M = 240
    A = resample(ref, n=M, closed=closed_ref)
    Dr = resample(D, n=M)
    best = None
    for dirn in (1, -1):
        Dd = Dr if dirn == 1 else Dr[::-1]
        for k in range(M):
            B = Dd[k:] + Dd[:k]
            f, rms, rot, s = fit_similarity(A, B)
            if best is None or rms < best[0]:
                best = (rms, dirn, f)
    rms, dirn, f = best
    near = Near(D, cell=40.0)
    R = resample(ref, step=5.0, closed=closed_ref)
    cur = [f(p) for p in R]
    for _ in range(25):
        tgt = []
        for p in cur:
            d, i, t = near.query(p, reach=6)
            a, b = D[i], D[(i + 1) % len(D)]
            tgt.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        g, rms, rot, s = fit_similarity(R, tgt)
        cur = [g(p) for p in R]
    devs = [near.query(p, reach=6)[0] for p in cur]
    dev = sorted(devs)
    worst = cur[devs.index(dev[-1])]
    d0, i0, t0 = near.query(g(ref[0]), reach=6)
    return dict(dirn=dirn, rms=rms, p95=dev[int(0.95 * len(dev))], max=dev[-1], rot=rot, scale=s,
                start=(i0 + t0), fitted=[g(p) for p in ref], f=g, worst=[round(worst[0]), round(worst[1])])


# ---------- heights ----------

def elevations(c, lonlat, dataset):
    """Heights for the points, asked on a grid of 0.0001 degrees (about 10 m) and kept in one cache file per
    circuit and data set, so small changes to the line do not ask the server again."""
    path = os.path.join(CACHE, f"elev_{c['id']}_{dataset}.json")
    have = json.load(open(path)) if os.path.exists(path) else {}
    keys = [f'{lat:.4f},{lon:.4f}' for lon, lat in lonlat]
    missing = sorted(set(k for k in keys if k not in have))
    for k in range(0, len(missing), 100):
        chunk = missing[k:k + 100]
        if dataset.startswith('ign'):
            url = ('https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?resource=ign_rge_alti_wld&zonly=true'
                   f'&lon={"|".join(q.split(",")[1] for q in chunk)}&lat={"|".join(q.split(",")[0] for q in chunk)}')
        else:
            url = f'https://api.opentopodata.org/v1/{dataset}?locations={"|".join(chunk)}&interpolation=bilinear'
        body = None
        for attempt in range(4):
            try:
                body = json.loads(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60).read())
                break
            except Exception:
                time.sleep(4 + 6 * attempt)
        time.sleep(1.1)  # the public server allows one request a second
        if dataset.startswith('ign'):
            vals = [None if v is None or v < -1000 else v for v in (body or {}).get('elevations', [])]
        else:
            vals = [r['elevation'] for r in body['results']] if body and body.get('status') == 'OK' else []
        if len(vals) != len(chunk):
            raise RuntimeError(f'{dataset}: no answer from the height server')
        have.update(zip(chunk, vals))
        json.dump(have, open(path, 'w'))
    return [have[k] for k in keys]


def lap_heights(c, D, frame, unreliable=()):
    """For each height data set that covers the circuit: smoothed heights for every point of the dense loop D."""
    n = len(D)
    step = max(1, round(ELEV_STEP / DS))
    idx = list(range(0, n - step // 2, step))
    lonlat = unproject([D[i] for i in idx], frame)
    res = {}
    for ds_name in c['dem']:
        try:
            h = elevations(c, lonlat, ds_name)
        except RuntimeError:
            continue
        if any(v is None for v in h):
            continue
        m = len(h)
        # In a tunnel or at a bridge the model shows the roof or the ground below: draw a straight ramp across instead.
        bad = [idx[j] in unreliable for j in range(m)]
        fixed = list(h)
        if any(bad) and not all(bad):
            for j in range(m):
                if bad[j]:
                    a = b = j
                    while bad[a % m]:
                        a -= 1
                    while bad[b % m]:
                        b += 1
                    fixed[j] = h[a % m] + (h[b % m] - h[a % m]) * (j - a) / (b - a)
        med = [statistics.median(fixed[(i + q) % m] for q in (-1, 0, 1)) for i in range(m)]
        sm = gauss_closed(med, ELEV_SIGMA / (step * DS))
        full = [0.0] * n
        for j in range(m):
            a, b = sm[j], sm[(j + 1) % m]
            span = (idx[(j + 1) % m] - idx[j]) % n or n
            for q in range(span):
                full[(idx[j] + q) % n] = a + (b - a) * q / span
        res[ds_name] = dict(h=full, raw=h, raw_range=max(h) - min(h), range=max(sm) - min(sm), patched=sum(bad) * step * DS,
                            rough=statistics.median(abs(fixed[i] - sm[i]) for i in range(m)))
    return res


# ---------- control points ----------

def control_points(D, H, tol=0.45, W=None):
    """Pick control points on the dense loop so the game's spline through them stays within `tol` metres of it."""
    n, ds = len(D), loop_len(D) / len(D)
    k = gauss_closed([abs(v) for v in curvature(D)], 5.0 / ds)
    # The spacing is half the bend's radius (about 30 degrees of turn between two points, so 15-25 m in normal corners and
    # 5-8 m in a hairpin): the game's spline is only smooth to first order, and wider steps make the steering jump
    # at each point. Finer still only if the spline would otherwise leave the line.
    best = None
    for factor, hmin in ((0.5, 4.5), (0.42, 4.5), (0.35, 4.0), (0.29, 4.0), (0.24, 3.5)):
        h = [min(45.0, max(hmin, factor / max(kk, 1e-6))) for kk in k]
        for _ in range(2):  # spacing may only grow slowly from one point to the next
            for i in range(2 * n):
                j = i % n
                h[j] = min(h[j], h[j - 1] + 0.3 * ds)
            for i in range(2 * n, 0, -1):
                j = i % n
                h[j] = min(h[j], h[(j + 1) % n] + 0.3 * ds)
        u = [0.0]
        for i in range(n):
            u.append(u[-1] + ds / h[i])
        count = max(8, round(u[-1]))
        pts, j = [], 0
        for q in range(count):
            target = u[-1] * q / count
            while u[j + 1] < target:
                j += 1
            f = (target - u[j]) / (u[j + 1] - u[j])
            a, b = D[j], D[(j + 1) % n]
            pts.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, H[j] + (H[(j + 1) % n] - H[j]) * f) + ((W[j] + (W[(j + 1) % n] - W[j]) * f,) if W else ()))
        dev = spline_dev(pts, D)
        if best is None or dev < best[1]:
            best = (pts, dev)
        if dev <= tol:
            break
    return best


def game_spline(pts, sub=16):
    """The same uniform Catmull-Rom the game uses in src/track.js."""
    n, out = len(pts), []
    cr = lambda a, b, c, d, t: 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
    for i in range(n):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
        for j in range(sub):
            t = j / sub
            out.append((cr(p0[0], p1[0], p2[0], p3[0], t), cr(p0[1], p1[1], p2[1], p3[1], t)))
    return out


def spline_dev(pts, D):
    near = Near(D, cell=40.0)
    return max(near.query(p, reach=4)[0] for p in game_spline(pts))


# ---------- one circuit ----------

def tum_line(c):
    rows = [list(map(float, r)) for r in csv.reader(open(os.path.join(CACHE, f"tum_{c['tum']}.csv"))) if not r[0].startswith('#')]
    return [(r[0], r[1]) for r in rows], statistics.median(r[2] + r[3] for r in rows)


def real_edges(c, q, D):
    """The road's real edges from the TUM file (measured on satellite pictures), placed on our loop D with the same
    fit as the centre line. Returns, for every sample of D, how far the left and the right edge are from it (metres)."""
    rows = [list(map(float, r)) for r in csv.reader(open(os.path.join(CACHE, f"tum_{c['tum']}.csv"))) if not r[0].startswith('#')]
    m, f = len(rows), q['f']
    edges = ([], [])
    for i, r in enumerate(rows):
        a, b = rows[i - 1], rows[(i + 1) % m]
        tx, ty = b[0] - a[0], b[1] - a[1]
        l = math.hypot(tx, ty)
        lx, ly = -ty / l, tx / l
        edges[0].append(f((r[0] - lx * r[2], r[1] - ly * r[2])))  # the file's right edge
        edges[1].append(f((r[0] + lx * r[3], r[1] + ly * r[3])))  # its left edge
    near = [Near(e, cell=30.0) for e in edges]
    n, dL, dR = len(D), [], []
    for i in range(n):
        a, b, p = D[i - 1], D[(i + 1) % n], D[i]
        tx, ty = b[0] - a[0], b[1] - a[1]
        l = math.hypot(tx, ty)
        lx, ly = -ty / l, tx / l
        side = []
        for k in (0, 1):
            d, j, t = near[k].query(p, reach=4)
            e0, e1 = edges[k][j], edges[k][(j + 1) % m]
            side.append((e0[0] + (e1[0] - e0[0]) * t - p[0]) * lx + (e0[1] + (e1[1] - e0[1]) * t - p[1]) * ly)  # + = left of our line
        dL.append(max(side)); dR.append(-min(side))
    sig = 8.0 / (loop_len(D) / n)
    return gauss_closed(dL, sig), gauss_closed(dR, sig)


SHAPES = {
    'raceway': ('OpenStreetMap ways tagged highway=raceway, joined along the bacinger/f1-circuits line of the current Formula 1 layout',
                'ODbL 1.0, © OpenStreetMap contributors'),
    'roads': ('OpenStreetMap raceway ways and public roads, joined along the bacinger/f1-circuits line of the current Formula 1 layout',
              'ODbL 1.0, © OpenStreetMap contributors'),
    'roads+jumps': ('OpenStreetMap raceway ways and public roads (with short steps across unmapped gaps), joined along the bacinger/f1-circuits line of the current Formula 1 layout',
                    'ODbL 1.0, © OpenStreetMap contributors'),
    'bacinger': ('bacinger/f1-circuits GeoJSON (hand-drawn line), smoothed', 'MIT, © Tomislav Bacinger'),
}
# A centre line and a racing line differ by up to about half the track width. Past these figures the shape is suspect.
GOOD_P95, GOOD_MAX, LIMIT_P95, LIMIT_MAX = 7.5, 16.0, 8.0, 16.0


def candidate(c, kind, guide, frame, lap_guide=None):
    if kind == 'bacinger':
        # hand-drawn points are further apart and a little rougher than map points, so corners get a wider brush
        return dense_smooth(guide, smin=4.5), None, None
    kind, _, by = kind.partition('@')
    if by == 'lap':
        # The hand-drawn guide did not lead to a good lap. Follow the Formula 1 position lap through the map instead.
        if lap_guide is None:
            raise Skip('no Formula 1 position lap to follow')
        guide = lap_guide
    raw, oneway, race = osm_centreline(c, guide, frame, roads=kind.startswith('roads'), jumps=kind.endswith('+jumps'))
    return dense_smooth(raw), oneway, race


def reference_laps(c):
    """Laps of Formula 1 car positions, newest source first: [(label, [(x, y)], [z] or None)]."""
    laps = []
    p = os.path.join(CACHE, f"f1lap_{c['id']}.json")
    if os.path.exists(p):
        d = json.load(open(p))
        laps.append((f"OpenF1 API, {d['year']} qualifying", list(zip(d['x'], d['y'])), d['z']))
    p = os.path.join(CACHE, f"mv_{c['mv']}_2025.json") if c['mv'] else None
    if p and os.path.exists(p):
        d = json.load(open(p))
        laps.append((f"MultiViewer API, {d['raceDate'][:4]} race", [(x / 10, y / 10) for x, y in zip(d['x'], d['y'])], None))
    return laps


def along(i, n):
    """Index on a loop of n points as a signed distance in metres from the start (negative = before it)."""
    return ((i + n / 2) % n - n / 2) * DS


def unreliable_height_spots(c, D, frame, reach):
    """Indexes of D that lie in a tunnel or on/under a bridge, where a height model sees the wrong surface."""
    lon0, lat0, mx, my = frame
    segs = []
    for kind in ('raceway', 'roads'):
        p = os.path.join(CACHE, f"osm_{kind}_{c['id']}.json")
        if not os.path.exists(p):
            continue
        for w in json.load(open(p))['elements']:
            t = w.get('tags', {})
            if t.get('tunnel') == 'yes' or t.get('bridge') in ('yes', 'viaduct'):
                P = [((g['lon'] - lon0) * mx, (g['lat'] - lat0) * my) for g in w['geometry']]
                segs += list(zip(P, P[1:]))
    bad = set()
    if segs:
        near = Near(D, cell=40.0)
        for a, b in segs:
            steps = int(math.hypot(b[0] - a[0], b[1] - a[1]) / 3) + 1
            for k in range(steps + 1):
                p = (a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps)
                d, i, _ = near.query(p, reach=1)
                if d <= reach:
                    for q in range(-4, 5):
                        bad.add((i + q) % len(D))
    return bad


def build(c):
    lonlat = FEATS[c['bac']]['geometry']['coordinates']
    lonlat = [(p[0], p[1]) for p in (lonlat[:-1] if lonlat[0] == lonlat[-1] else lonlat)]
    guide, frame = project(lonlat)
    rep = dict(id=c['id'], tried={})
    laps = reference_laps(c)
    ref = laps[0] if laps else None

    # Try the shapes in order of how much they are trusted.
    best, lap_guide = None, None
    if ref:
        lap_guide = resample(overlay(ref[1], dense_smooth(guide))['fitted'], step=15.0, closed=False)[:-1]
    forced = [a[9:].split(',') for a in sys.argv if a.startswith('--shapes=')]
    for kind in (forced[0] if forced else c.get('shapes', ('raceway', 'roads', 'raceway@lap', 'roads@lap', 'roads+jumps@lap', 'bacinger'))):
        try:
            D, oneway, race = candidate(c, kind, guide, frame, lap_guide)
        except Skip as e:
            rep['tried'][kind] = str(e)
            continue
        o = overlay(ref[1], D) if ref else None
        rep['tried'][kind] = dict(len=round(loop_len(D)), p95=round(o['p95'], 1), max=round(o['max'], 1)) if o else dict(len=round(loop_len(D)))
        score = lambda q: q['p95'] + 0.25 * q['max']
        if best is None or (o and score(o) < score(best[2])):
            best = (kind, D, o, oneway, race)
        # A lap made only of mapped race track is the centre line: take it as soon as it agrees.
        # Laps that use public roads are compared with the hand-drawn line and the closest one wins.
        if o is None or (kind.startswith('raceway') and o['p95'] <= GOOD_P95 and o['max'] <= GOOD_MAX):
            break
    if best is None:
        raise Skip('no shape could be built: ' + json.dumps(rep['tried']))
    kind, D, o, oneway, race = best
    source, licence = SHAPES[kind.partition('@')[0]]
    if kind.endswith('@lap'):
        source = source.replace('the bacinger/f1-circuits line of the current Formula 1 layout', 'a lap of Formula 1 car positions')
    rep.update(shape=kind, oneway=oneway, raceShare=race)
    near = Near(D, cell=40.0)
    gd = [near.query(p, reach=8)[0] for p in guide]
    rep.update(guideMax=max(gd), guideMed=statistics.median(gd))

    json.dump(dict(D=[[round(p[0], 2), round(p[1], 2)] for p in D], guide=guide, mv=o['fitted'] if o else []),
              open(os.path.join(CACHE, f"debug_{c['id']}.json"), 'w'))
    if o:
        rep.update(ref=ref[0], refRms=o['rms'], refP95=o['p95'], refMax=o['max'], refWorstAt=o['worst'], refRot=o['rot'], refScale=o['scale'], refDir=o['dirn'])
        if o['p95'] > LIMIT_P95 or o['max'] > LIMIT_MAX:
            raise Skip(f"shape disagrees with the Formula 1 position lap (95% within {o['p95']:.1f} m, worst {o['max']:.1f} m); tried {json.dumps(rep['tried'])}")
        # Three sources place the line within about 30 m of each other; the MultiViewer lap sits in the middle, so it is used when there is one.
        s_lap = laps[-1]
        so = o if s_lap is ref else overlay(s_lap[1], D)
        start, dirn = so['start'], o['dirn']
        rep['startFrom'] = 'first point and running order of a lap of Formula 1 car positions (' + s_lap[0] + ')'
    else:
        # no reference lap: trust the guide's first point and its drawing order
        start, dirn = near.query(guide[0])[1], 1
        rep['startFrom'] = 'bacinger first point and drawing order (not verified)'
    i0 = int(round(start)) % len(D)
    D = D[i0:] + D[:i0]
    if dirn < 0:
        D = [D[0]] + D[:0:-1]
    n = len(D)
    rep['winding'] = 'anticlockwise' if signed_area(D) > 0 else 'clockwise'
    rep['guideDirSame'] = (dirn == 1)

    # second opinions on the start line, the direction and the shape
    zcar = None
    for label, xy, z in laps:
        q = overlay(xy, D)
        tag = 'of' if label.startswith('OpenF1') else 'mv'
        rep.update({tag + 'Start': along(q['start'], n), tag + 'Dir': q['dirn'], tag + 'P95': q['p95'], tag + 'Max': q['max']})
        if z and zcar is None:
            # Formula 1 car height at every 20 m of our lap
            nr, seen = Near(D, cell=40.0), {}
            for p, zz in zip(q['fitted'], z):
                seen.setdefault(nr.query(p, reach=6)[1], zz)
            zref, zi = sorted(seen.items()), [0.0] * n
            for j in range(len(zref)):
                (ia, za), (ib, zb) = zref[j], zref[(j + 1) % len(zref)]
                span = (ib - ia) % n
                for k in range(span):
                    zi[(ia + k) % n] = za + (zb - za) * k / span
            zcar = gauss_closed(zi[::10], 1.5)
    width, wsrc = c.get('width', 12), 'estimate'
    if c['tum']:
        T, wmed = tum_line(c)
        q = overlay(T, D)
        rep.update(tumRms=q['rms'], tumMax=q['max'], tumDir=q['dirn'], tumStart=along(q['start'], n), tumWidth=wmed)
        if q['max'] < 12:  # an older layout in the TUM file does not describe this track's width
            width, wsrc = round(wmed * 2) / 2, 'TUMFTM/racetrack-database median'
    measured = width if wsrc != 'estimate' else None
    if c['id'] in FIA_WIDTH:  # the official figure wins; the satellite-measured one is kept beside it
        width, wsrc = FIA_WIDTH[c['id']][0], f"FIA list of licensed circuits ({FIA_WIDTH[c['id']][1]}), reference width"
    W = None
    tum_ok = bool(c['tum']) and q['max'] < 12 and not os.environ.get('NOTUM')   # NOTUM=1: a test, as if the edge database did not hold this circuit
    has_photo = c['id'] in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ground', 'sources.json')))
    if '--realwidth' in sys.argv and (tum_ok or has_photo):
        # The real width all round the lap: our line moves to the middle between the real edges and every point
        # carries the road's width there.
        # (a circuit the database does not hold, but with an aerial photo: the official width about the map's line, as
        # the first guess ground/road_edges.py starts from)
        dL, dR = real_edges(c, q, D) if tum_ok else ([width / 2] * n, [width / 2] * n)
        dense = {'D': D, 'dL': dL, 'dR': dR}   # the line the edges are measured from, kept for tools/circuits/ground/road_edges.py
        # Edges read off an aerial photo (traced/<id>-edges.json, written by ground/road_edges.py) replace the file's:
        # each is the distance from the same line D to the road's edge, a quarter metre outside the white line's middle.
        photo = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'traced', c['id'] + '-edges.json')
        photo = json.load(open(photo)) if os.path.exists(photo) and '--tumwidth' not in sys.argv else None
        if photo and photo['n'] == n:
            dL, dR = photo['dL'], photo['dR']
        else:
            if photo:
                print(f"{c['id']}: traced/{c['id']}-edges.json has {photo['n']} points, the line has {n}: the database's edges are used. Run ground/road_edges.py again.", file=sys.stderr)
            photo = None
        shift = []
        for i in range(n):
            a, b = D[i - 1], D[(i + 1) % n]
            tx, ty = b[0] - a[0], b[1] - a[1]
            l = math.hypot(tx, ty)
            o = (dL[i] - dR[i]) / 2
            shift.append((D[i][0] - ty / l * o, D[i][1] + tx / l * o))
        D, W = shift, [a + b for a, b in zip(dL, dR)]
        rep.update(realWidthMin=min(W), realWidthMax=max(W), realShiftMax=max(abs(a - b) / 2 for a, b in zip(dL, dR)))
        if tum_ok or photo:
            width, wsrc = round(statistics.median(W), 1), 'TUMFTM/racetrack-database (satellite-measured edges), real width at every point; this figure is the median'
        if photo:
            wsrc = 'white lines read off ' + photo['source'] + ' at every point (' + ('TUMFTM/racetrack-database' if tum_ok else 'the official width about the map line') + ' where no line shows); this figure is the median'

    # heights
    H, flat, hsrc = [0.0] * n, True, 'flat (no believable height data)'
    hs = {} if '--noheights' in sys.argv else lap_heights(c, D, frame, unreliable_height_spots(c, D, frame, 12.0 if kind == 'bacinger' else 6.0))
    rep['dem'] = {}
    for name, v in hs.items():
        info = dict(range=round(v['range'], 1), rawRange=round(v['raw_range'], 1), rough=round(v['rough'], 2), patched=v['patched'])
        if zcar:
            hh = v['h'][::10]
            off = statistics.median(a - b for a, b in zip(hh, zcar))
            d = [a - b - off for a, b in zip(hh, zcar)]
            mean = sum(zcar) / len(zcar)
            info.update(carRange=round(max(zcar) - min(zcar), 1), carStd=round(math.sqrt(sum((x - mean) ** 2 for x in zcar) / len(zcar)), 2),
                        carRms=round(math.sqrt(sum(x * x for x in d) / len(d)), 2), carMax=round(max(abs(x) for x in d), 1))
        rep['dem'][name] = info
    usable = [k for k in c['dem'] if k in hs]
    if usable:
        pick = min(usable, key=lambda k: rep['dem'][k].get('carRms', usable.index(k)))
        info = rep['dem'][pick]
        rep['demPick'] = pick
        # Believable = it follows the height the Formula 1 cars reported along the lap: the error is small next to
        # the hills themselves and the total rise is within a quarter. Without a car lap to compare with, the model
        # is taken as it is.
        if 'carRms' not in info or (info['carRms'] <= BELIEVE * info['carStd'] and abs(info['range'] - info['carRange']) <= 0.25 * info['carRange']):
            H = hs[pick]['h']
            lo = min(H)
            H = [v - lo for v in H]
            flat = False
            hsrc = ('IGN RGE ALTI (data.geopf.fr)' if pick.startswith('ign') else f'opentopodata.org {pick}') + ', smoothed along the lap'
    if '--heights=car' in sys.argv and zcar:
        # Not the default: these heights come from Formula 1's own timing feed, which has no open licence.
        zi = [zcar[(i // 10) % len(zcar)] + (zcar[(i // 10 + 1) % len(zcar)] - zcar[(i // 10) % len(zcar)]) * (i % 10) / 10 for i in range(n)]
        H, flat, hsrc = [v - min(zi) for v in zi], False, 'height reported by a Formula 1 car over one lap (' + laps[0][0] + '), smoothed'
        rep['demPick'] = 'car'
    rep.update(flat=flat, heightSource=hsrc, carRange=round(max(zcar) - min(zcar), 1) if zcar else None)

    pts, dev = control_points(D, H, W=W)
    rep.update(splineDev=dev, n=len(pts))
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    if W:
        if photo:
            cx, cy = photo['origin']   # the map's origin stays where it was when the edges were read, so nothing traced in game metres moves
        os.makedirs(os.path.join(CACHE, 'ground'), exist_ok=True)
        json.dump({'origin': [cx, cy], **dense}, open(os.path.join(CACHE, 'ground', c['id'] + '-dense.json'), 'w'))
    lo = min(p[2] for p in pts)
    # the game's z axis points south
    out_pts = [[round(p[0] - cx, 2), round(-(p[1] - cy), 2), round(p[2] - lo, 2)] + ([round(p[3], 2)] if W else []) for p in pts]
    start_ll = unproject([D[0]], frame)[0]
    doc = {
        'id': c['id'], 'name': c['name'], 'fullName': c['fullName'], 'country': c['country'], 'countryCode': c['cc'],
        'city': c['city'], 'lengthKm': c['lengthKm'], 'turns': c['turns'], 'direction': c['direction'],
        'firstGrandPrix': c['firstGP'], 'width': width, 'widthSource': wsrc, **({'widthMeasured': measured} if measured else {}),
        'elevationChangeM': round(max(p[2] for p in out_pts) - min(p[2] for p in out_pts), 1),
        'heights': 'flat' if flat else 'real',
        'startLonLat': [round(start_ll[0], 6), round(start_ll[1], 6)],
        'pts': out_pts,
        'source': source + '. Heights: ' + hsrc + '. Start/finish line and direction: ' + rep['startFrom'] + '.',
        'sourceLicence': licence + ('; road width: LGPL-3.0, TUMFTM/racetrack-database' if W and tum_ok else '') + ('' if flat else ('; heights: Licence Ouverte 2.0, IGN' if rep.get('demPick', '').startswith('ign') else '; heights: no open licence (Formula 1 timing data via OpenF1)' if rep.get('demPick') == 'car' else '; heights: open elevation model served by opentopodata.org')),
    }
    if c.get('figureEight'):
        doc['figureEight'] = True
    if c['id'] in TUNNELS:
        doc['tunnels'] = TUNNELS[c['id']]
    scn = real_scene(c, D, frame, cx, cy)
    if scn:
        doc['scene'] = scn
        doc['sourceLicence'] += '; buildings, woods, land use and roads beside the circuit: ODbL, OpenStreetMap contributors' + ('; tree cover: CC BY 4.0, ESA WorldCover 2021' if 'trees' in scn else '')
        rep['scene'] = {k: len(v) for k, v in scn.items() if isinstance(v, list)}
    traced = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'traced', c['id'] + '.json')
    if os.path.exists(traced):  # kerbs and paint traced by hand from an aerial photo (traced/<id>.json says which)
        t = json.load(open(traced))
        if 'kerbs' in t:  # (a circuit with nothing traced by hand keeps the game's own rule for where kerbs go)
            doc['kerbs'], doc['paint'], doc['paved'] = t.get('kerbs', []), t.get('paint', []), t.get('paved', [])
        if t.get('sides'): doc['sides'] = t['sides']
        if t.get('kerbColours'): doc['kerbColours'] = t['kerbColours']
        if t.get('kerbBlock'): doc['kerbBlock'] = t['kerbBlock']
        src = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ground', 'sources.json'))).get(c['id'])
        if src: doc['sourceLicence'] += '; ' + src['licenceLine']
    gravel = real_gravel(c, D, frame, cx, cy)
    if gravel:
        doc['gravel'] = gravel
        doc['sourceLicence'] += '; gravel traps: ODbL, OpenStreetMap contributors'
        rep['gravelAreas'] = len(gravel)
    return doc, rep


def simplify(P, tol, closed):
    # Douglas-Peucker: drop points that lie within `tol` metres of the line through their neighbours
    if len(P) < 4:
        return P
    def dp(a, b):
        (ax, ay), (bx, by) = P[a], P[b]
        L = math.hypot(bx - ax, by - ay) or 1e-9
        k, best = -1, tol
        for i in range(a + 1, b):
            d = abs((bx - ax) * (ay - P[i][1]) - (ax - P[i][0]) * (by - ay)) / L
            if d > best:
                k, best = i, d
        return [P[a]] if k < 0 else dp(a, k) + dp(k, b)
    if closed:
        m = max(range(len(P)), key=lambda i: (P[i][0] - P[0][0]) ** 2 + (P[i][1] - P[0][1]) ** 2)
        return dp(0, m) + dp(m, len(P) - 1) + [P[-1]]
    return dp(0, len(P) - 1) + [P[-1]]


def osm_height(t, kind):
    for k in ('height', 'building:height'):
        try:
            return round(float(str(t[k]).split()[0].replace(',', '.')), 1)
        except (KeyError, ValueError):
            pass
    try:
        return round(float(t['building:levels']) * 3.2 + 1, 1)
    except (KeyError, ValueError):
        return 0


# What stands round the circuit, from OpenStreetMap (cache/osm_scene_<id>.json, an Overpass answer with geometry, plus the
# race roads in cache/osm_gravel_<id>.json), in the game's coordinates:
#   buildings [{p: outline, h: metres (0 = not mapped), k: kind}]  within 450 m of the lap (grandstands included, k 'grandstand')
#   woods     [outline]                                           any part within 450 m
#   land      [{p: outline, k: grass | farmland | meadow | residential | industrial | parking | pitch | park ...}]  within 450 m
#   lines     [{p: points, k: road kind or 'raceway', w: metres wide}]  roads and the other race roads (the old banked oval, the
#             junior circuit) within 450 m, leaving out whatever runs along this lap
#   coast     [points]  the coastline as mapped, any that the map has near the lap; the sea lies to the RIGHT of each line's direction
#             in the map (x east, y north), which in the game's x, z (z south) is the side the normal (-dz, dx) points to
def real_scene(c, D, frame, cx, cy, reach=450):
    f = os.path.join(CACHE, f"osm_scene_{c['id']}.json")
    if not os.path.exists(f):
        return None
    lon0, lat0, mx, my = frame
    near = Near(D, cell=60.0)
    to = lambda q: ((q['lon'] - lon0) * mx, (q['lat'] - lat0) * my)
    game = lambda P: [[round(x - cx, 1), round(-(y - cy), 1)] for x, y in P]
    dmin = lambda P: min(near.query(p, reach=1 + int(reach // 60))[0] for p in P[::max(1, len(P) // 40)] + [P[-1]])
    els, seen = [], set()
    for path in (f, os.path.join(CACHE, f"osm_scene2_{c['id']}.json"), os.path.join(CACHE, f"osm_gravel_{c['id']}.json")):
        if os.path.exists(path):
            for e in json.load(open(path))['elements']:
                if (e['type'], e['id']) not in seen:
                    seen.add((e['type'], e['id']))
                    els.append(e)
    out = dict(buildings=[], woods=[], land=[], lines=[], coast=[])
    LAND = ('grass', 'farmland', 'meadow', 'residential', 'industrial', 'commercial', 'retail', 'orchard', 'cemetery', 'railway')
    ROADW = {'motorway': 14, 'trunk': 12, 'primary': 9, 'secondary': 8, 'tertiary': 7, 'residential': 5.5, 'unclassified': 5.5, 'living_street': 5, 'service': 4, 'track': 3,
             'raceway': 10, 'pedestrian': 4, 'cycleway': 2.5, 'footway': 2, 'path': 1.8, 'bridleway': 2}
    for e in els:
        t = e.get('tags', {})
        rings = [e['geometry']] if e.get('geometry') else [m['geometry'] for m in e.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
        for g in rings:
            P = [to(q) for q in g]
            closed = len(g) > 3 and g[0] == g[-1]
            if len(P) < 2:
                continue
            if t.get('natural') == 'coastline':   # the sea is on the right of the way's direction; kept whole and in order, however far it lies
                out['coast'].append(game(simplify(P, 1.0, closed)))
                continue
            d = dmin(P)
            if d > reach:
                continue
            if 'building' in t and closed:
                out['buildings'].append(dict(p=game(simplify(P[:-1], 0.4, True)), h=osm_height(t, t['building']), k=t['building']))
            elif closed and (t.get('natural') == 'wood' or t.get('landuse') == 'forest'):
                out['woods'].append(game(simplify(P[:-1], 2.0, True)))
            elif closed and t.get('amenity') == 'parking':
                out['land'].append(dict(p=game(simplify(P[:-1], 0.6, True)), k='parking'))
            elif closed and (t.get('leisure') == 'track' or t.get('sport') == 'karting' or t.get('highway') == 'raceway' or t.get('area:highway')):
                out['land'].append(dict(p=game(simplify(P[:-1], 0.4, True)), k='paved'))
            elif closed and t.get('natural') in ('scrub', 'heath', 'grassland'):
                out['land'].append(dict(p=game(simplify(P[:-1], 1.0, True)), k=t['natural']))
            elif closed and (t.get('landuse') in LAND or t.get('leisure') in ('pitch', 'golf_course', 'sports_centre', 'garden')):
                out['land'].append(dict(p=game(simplify(P[:-1], 1.0, True)), k=t.get('landuse') or t.get('leisure')))
            elif t.get('highway') in ROADW and not closed:
                # a race road that runs along this lap is this lap: keep only what lies away from it
                if t['highway'] == 'raceway' and sum(1 for p in P if near.query(p, reach=1)[0] < 9) > 0.5 * len(P):
                    continue
                out['lines'].append(dict(p=game(simplify(P, 0.5, False)), k=t['highway'], w=ROADW[t['highway']]))
    # tree cover (treecover.py): the grid of 10 m squares turned into the game's x, z (x = x0 + col * dx, z = z0 + row * dz)
    tc = os.path.join(CACHE, f"treecover_{c['id']}.json")
    if os.path.exists(tc):
        g = json.load(open(tc))
        out['trees'] = dict(x0=round((g['lon0'] - lon0) * mx - cx, 2), z0=round(-((g['lat0'] - lat0) * my - cy), 2), dx=round(g['dlon'] * mx, 4), dz=round(-g['dlat'] * my, 4),
                            cols=g['cols'], rows=g['rows'], bits=g['bits'], source=g['source'])
    return {k: v for k, v in out.items() if v}


# The gravel traps beside the lap as mapped in OpenStreetMap (natural=sand / shingle, or a gravel or sand surface), in the
# game's coordinates (x east, z south, metres from the middle of the circuit), each a closed outline. Only areas that come
# within 40 m of the lap are kept. Reads cache/osm_gravel_<id>.json (an Overpass answer with geometry); none = no list.
def real_gravel(c, D, frame, cx, cy):
    f = os.path.join(CACHE, f"osm_gravel_{c['id']}.json")
    if not os.path.exists(f):
        return None
    lon0, lat0, mx, my = frame
    near, out = Near(D, cell=40.0), []
    for e in json.load(open(f))['elements']:
        t, g = e.get('tags', {}), e.get('geometry')
        if not g or len(g) < 4 or g[0] != g[-1] or 'highway' in t:
            continue
        if not (t.get('natural') in ('sand', 'shingle') or t.get('surface') in ('gravel', 'sand', 'fine_gravel', 'pebblestone')):
            continue
        P = [((q['lon'] - lon0) * mx, (q['lat'] - lat0) * my) for q in g[:-1]]
        if min(near.query(p, reach=2)[0] for p in P) > 40:
            continue
        out.append([[round(x - cx, 1), round(-(y - cy), 1)] for x, y in P])
    return out


# Covered stretches of a lap, in metres from the start, read off the map's tunnel ways (Monaco: Boulevard Louis II under the hotel).
TUNNELS = {'monaco': [[1491, 1853]]}


def write_doc(doc):
    os.makedirs(OUT, exist_ok=True)
    head = {k: v for k, v in doc.items() if k not in ('pts', 'gravel', 'scene', 'kerbs', 'paint', 'paved', 'sides')}
    body = json.dumps(head, ensure_ascii=False, indent=1)[:-2]
    rows = ',\n  '.join(json.dumps(p) for p in doc['pts'])
    gravel = (',\n "gravel": [\n  ' + ',\n  '.join(json.dumps(a, separators=(',', ':')) for a in doc['gravel']) + '\n ]') if doc.get('gravel') else ''
    scene = (',\n "scene": {\n' + ',\n'.join(f'  "{k}": ' + (json.dumps(v, separators=(',', ':')) if isinstance(v, dict) else '[\n   ' + ',\n   '.join(json.dumps(a, separators=(',', ':')) for a in v) + '\n  ]') for k, v in doc['scene'].items()) + '\n }') if doc.get('scene') else ''
    with open(os.path.join(OUT, doc['id'] + '.json'), 'w', encoding='utf-8') as f:
        small = ''.join(f',\n "{k}": ' + json.dumps(doc[k], separators=(',', ':')) for k in ('kerbs', 'paint', 'paved', 'sides') if doc.get(k))
        f.write(body + ',\n "pts": [\n  ' + rows + '\n ]' + small + gravel + scene + '\n}\n')


def main():
    global FEATS
    FEATS = {f['properties']['id']: f for f in load_json('bacinger_f1-circuits.geojson')['features']}
    want = set(a for a in sys.argv[1:] if not a.startswith('-'))
    dry = '--dry' in sys.argv
    reports_path = os.path.join(CACHE, 'build_report.json')
    reports = json.load(open(reports_path)) if os.path.exists(reports_path) else {}
    for c in CIRCUITS:
        if want and c['id'] not in want:
            continue
        try:
            doc, rep = build(c)
            if not dry:
                write_doc(doc)
            rep['shipped'] = True
        except Skip as e:
            rep = dict(id=c['id'], shipped=False, why=str(e))
            p = os.path.join(OUT, c['id'] + '.json')
            if os.path.exists(p) and not dry:
                os.remove(p)
        reports[c['id']] = rep
        print(json.dumps({k: (round(v, 2) if isinstance(v, float) else v) for k, v in rep.items()}, ensure_ascii=False))
    json.dump(reports, open(reports_path, 'w'), indent=1, default=float)
    if not dry:
        index = []
        for c in CIRCUITS:
            p = os.path.join(OUT, c['id'] + '.json')
            if os.path.exists(p):
                d = json.load(open(p, encoding='utf-8'))
                index.append({k: d[k] for k in ('id', 'name', 'fullName', 'country', 'countryCode', 'city', 'lengthKm', 'turns', 'direction', 'firstGrandPrix', 'elevationChangeM', 'heights', 'startLonLat')} | {'file': c['id'] + '.json'})
        # made-up circuits (oval.mjs) are not in CIRCUITS: keep the rows they put in the index themselves
        try:
            index += [c for c in json.load(open(os.path.join(OUT, 'index.json'), encoding='utf-8'))['circuits'] if c.get('made') and os.path.exists(os.path.join(OUT, c['file']))]
        except (OSError, ValueError, KeyError):
            pass
        json.dump({'circuits': index}, open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
