"""Draw every shipped circuit top-down, north up, into sheet.svg (and sheet.png when a browser is found).

  python3 sheet.py                 the sheet of everything in public/circuits/
  python3 sheet.py --check monza   cache/check_monza.svg: the shape (black) over the Formula 1 position
                                   lap (red) and the bacinger line (blue dots), for looking closely

Each circuit is scaled to fill its own box, so sizes are not comparable; the bar under each is 500 m.
The line drawn is the game's own spline through the control points, so what you see is what the game builds.
"""
import json, math, os, subprocess, sys
from lib import CACHE, OUT, HERE
from build import game_spline

COLS, CELL_W, CELL_H, PAD, HEAD = 5, 440, 400, 34, 56
BROWSERS = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
            '/Applications/Chromium.app/Contents/MacOS/Chromium']


def to_png(svg, png, w, h):
    for b in BROWSERS:
        if os.path.exists(b):
            subprocess.run([b, '--headless=new', '--mute-audio', '--disable-gpu', '--hide-scrollbars', f'--window-size={w},{h}',
                            f'--screenshot={png}', 'file://' + svg], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
            return os.path.exists(png)
    return False


def fit(points, x0, y0, w, h):
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    s = min(w / (max(xs) - min(xs)), h / (max(ys) - min(ys)))
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    return (lambda p: (x0 + w / 2 + (p[0] - cx) * s, y0 + h / 2 + (p[1] - cy) * s)), s


def path(points, close=True):
    return 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in points) + (' Z' if close else '')


def sheet():
    index = json.load(open(os.path.join(OUT, 'index.json'), encoding='utf-8'))['circuits']
    rows = math.ceil(len(index) / COLS)
    W, H = COLS * CELL_W, rows * CELL_H + 70
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" font-family="Helvetica, Arial, sans-serif">',
         f'<rect width="{W}" height="{H}" fill="#fff"/>',
         f'<text x="{PAD}" y="34" font-size="20" font-weight="700" fill="#111">Circuit centre lines as the game builds them. North is up.</text>',
         f'<text x="{PAD}" y="56" font-size="13" fill="#555">Red bar = start/finish line, red arrow = racing direction, grey bar = 500 m. Each circuit fills its own box, so sizes do not compare. Numbers mark every kilometre of the lap.</text>']
    for n, e in enumerate(index):
        d = json.load(open(os.path.join(OUT, e['file']), encoding='utf-8'))
        x0, y0 = (n % COLS) * CELL_W, 70 + (n // COLS) * CELL_H
        # game axes: x east, z south. On the page y grows downwards, so (x, z) draws north-up as it is.
        line = game_spline(d['pts'], sub=8)
        f, s = fit(line, x0 + PAD, y0 + HEAD, CELL_W - 2 * PAD, CELL_H - HEAD - PAD - 16)
        P = [f(p) for p in line]
        o.append(f'<rect x="{x0 + 6}" y="{y0 + 6}" width="{CELL_W - 12}" height="{CELL_H - 12}" fill="none" stroke="#ddd"/>')
        o.append(f'<text x="{x0 + 20}" y="{y0 + 30}" font-size="17" font-weight="700" fill="#111">{e["name"]}</text>')
        flat = '' if d['heights'] == 'real' else ', flat'
        o.append(f'<text x="{x0 + 20}" y="{y0 + 48}" font-size="12" fill="#555">{d["lengthKm"]} km, {d["turns"]} turns, {d["direction"]}, rise {d["elevationChangeM"]} m{flat}</text>')
        o.append(f'<path d="{path(P)}" fill="none" stroke="#222" stroke-width="3" stroke-linejoin="round"/>')
        # kilometre marks
        acc, km = 0.0, 1
        for i in range(1, len(line)):
            acc += math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])
            if acc >= km * 1000:
                o.append(f'<circle cx="{P[i][0]:.1f}" cy="{P[i][1]:.1f}" r="3" fill="#fff" stroke="#888"/>')
                o.append(f'<text x="{P[i][0] + 6:.1f}" y="{P[i][1] - 5:.1f}" font-size="10" fill="#888">{km}</text>')
                km += 1
        # start/finish bar and direction arrow
        a, b = P[0], P[4]
        ux, uy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(ux, uy) or 1
        ux, uy = ux / L, uy / L
        o.append(f'<line x1="{a[0] - uy * 11:.1f}" y1="{a[1] + ux * 11:.1f}" x2="{a[0] + uy * 11:.1f}" y2="{a[1] - ux * 11:.1f}" stroke="#d00" stroke-width="4"/>')
        t = (a[0] + uy * 20, a[1] - ux * 20)
        tip = (t[0] + ux * 34, t[1] + uy * 34)
        o.append(f'<line x1="{t[0]:.1f}" y1="{t[1]:.1f}" x2="{tip[0]:.1f}" y2="{tip[1]:.1f}" stroke="#d00" stroke-width="2.5"/>')
        o.append(f'<path d="M{tip[0] + ux * 9:.1f},{tip[1] + uy * 9:.1f} L{tip[0] - uy * 6:.1f},{tip[1] + ux * 6:.1f} L{tip[0] + uy * 6:.1f},{tip[1] - ux * 6:.1f} Z" fill="#d00"/>')
        bx, by = x0 + 20, y0 + CELL_H - 22
        o.append(f'<line x1="{bx}" y1="{by}" x2="{bx + 500 * s:.1f}" y2="{by}" stroke="#999" stroke-width="3"/>')
        o.append(f'<text x="{bx + 500 * s + 6:.1f}" y="{by + 4}" font-size="10" fill="#888">500 m</text>')
    o.append('</svg>')
    svg = os.path.join(HERE, 'sheet.svg')
    open(svg, 'w', encoding='utf-8').write('\n'.join(o))
    png = os.path.join(HERE, 'sheet.png')
    print('wrote', svg, 'and', png if to_png(svg, png, W, H) else '(no browser found for the PNG)')


def check(cid, size=2000, box=None):
    d = json.load(open(os.path.join(CACHE, f'debug_{cid}.json')))
    flip = lambda p: (p[0], -p[1])  # debug data is x east, y north
    frame = [flip(p) for p in d['D']] if not box else [(box[0], -box[1]), (box[2], -box[3])]
    f, s = fit(frame, 30, 30, size - 60, size - 60)
    D = [f(flip(p)) for p in d['D']]
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">', f'<rect width="{size}" height="{size}" fill="#fff"/>',
         f'<path d="{path(D)}" fill="none" stroke="#000" stroke-width="{max(1.5, min(12 * s, 2 * s + 1)):.1f}" opacity="0.75"/>']
    if d['mv']:
        o.append(f'<path d="{path([f(flip(p)) for p in d["mv"]], False)}" fill="none" stroke="#e00" stroke-width="1.5"/>')
    for p in d['guide']:
        x, y = f(flip(p))
        o.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3" fill="#06c"/>')
    for q in d.get('pts', []):
        x, y = f(flip(q))
        o.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.5" fill="none" stroke="#0a0"/>')
    o.append(f'<circle cx="{D[0][0]:.1f}" cy="{D[0][1]:.1f}" r="9" fill="none" stroke="#e00" stroke-width="3"/>')
    o.append(f'<line x1="30" y1="{size - 14}" x2="{30 + 50 * s:.1f}" y2="{size - 14}" stroke="#090" stroke-width="4"/><text x="{36 + 50 * s:.1f}" y="{size - 9}" font-size="14">50 m</text>')
    o.append('</svg>')
    tag = '' if not box else '_zoom'
    svg = os.path.join(CACHE, f'check_{cid}{tag}.svg')
    open(svg, 'w').write('\n'.join(o))
    png = svg[:-3] + 'png'
    print('wrote', svg, png if to_png(svg, png, size, size) else '')


if __name__ == '__main__':
    if '--check' in sys.argv:
        box = [a for a in sys.argv if a.startswith('--box=')]
        box = [float(v) for v in box[0][6:].split(',')] if box else None
        for cid in sys.argv[sys.argv.index('--check') + 1:]:
            if not cid.startswith('--'):
                check(cid, box=box)
    else:
        sheet()
