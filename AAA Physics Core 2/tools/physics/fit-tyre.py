# Fits TORCS's grip-by-load settings (mu, load factor min/max, operating load) to a friend's grip table
# (vehicle-physics-reference, section 2.1: peak mu falls from 2.19 at no load to 1.061 at 11,750 N on the rear tyre).
# TORCS: mu_eff(z) = mu * (lfMin + (lfMax - lfMin) * exp(lfK * z / opLoad)), lfK = ln((1 - lfMin) / (lfMax - lfMin));
# our port keeps lfMin <= 0.8 and lfMax >= 1.6 (src/torcs/wheel.js).   python3 tools/physics/fit-tyre.py
import math
rear = [(0, 2.19), (1175, 2.091), (2350, 1.985), (3525, 1.874), (4700, 1.759), (5875, 1.642), (7050, 1.523), (8225, 1.405), (9400, 1.287), (10575, 1.172), (11750, 1.061)]
front = [(z, 2.19 + (1.1148 - 2.19) * z / 9750) for z in range(0, 9751, 975)]  # only its two ends are given: taken as a straight line like the rear's
def model(z, mu, lmin, lmax, op):
    k = math.log((1 - lmin) / (lmax - lmin)); return mu * (lmin + (lmax - lmin) * math.exp(k * z / op))
def fit(pts):
    best = None
    for lmin10 in range(0, 81, 2):
        lmin = lmin10 / 100
        for lmax100 in range(160, 260, 4):
            lmax = lmax100 / 100
            for op in range(2000, 20001, 250):
                # mu set so the curve passes through the table at no load
                mu = pts[0][1] / lmax
                err = sum((model(z, mu, lmin, lmax, op) - m) ** 2 for z, m in pts if z <= 9400)
                if best is None or err < best[0]: best = (err, mu, lmin, lmax, op)
    return best
for name, pts in (('front', front), ('rear', rear)):
    err, mu, lmin, lmax, op = fit(pts)
    worst = max(abs(model(z, mu, lmin, lmax, op) - m) for z, m in pts if z <= 9400)
    print(f"{name}: mu {mu:.3f}  load factor min {lmin:.2f}  max {lmax:.2f}  operating load {op} N   worst miss up to 9,400 N: {worst:.3f}")
    print('   load  table  fitted:', ' '.join(f"{z}:{m:.2f}/{model(z, mu, lmin, lmax, op):.2f}" for z, m in pts[::2]))
