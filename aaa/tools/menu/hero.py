# The landing page's picture from Gourav's Gemini picture (tools/menu/hero/gemini-garage.webp): Gemini's sparkle mark
# painted out, the car cut out as its own layer (OpenCV GrabCut, started from a box round the car), and the car's place
# in the garage layer filled in, so the two can move a little apart (src/landing.js).
#   /opt/homebrew/bin/python3.13 tools/menu/hero.py <out folder>
import sys, json, cv2, numpy as np
out = sys.argv[1].rstrip('/') + '/'
src = cv2.imread('tools/menu/hero/gemini-garage.webp'); H, W = src.shape[:2]
# Gemini's mark, bottom right
mark = np.zeros((H, W), np.uint8); cv2.circle(mark, (int(W * 0.9555), int(H * 0.9245)), 26, 255, -1)
img = cv2.inpaint(src, mark, 9, cv2.INPAINT_TELEA)
# the car: a box round it, the floor below the tyres marked as surely background (the reflections stay in the garage)
box = (int(W * 0.475), int(H * 0.405), int(W * 0.47), int(H * 0.37))
m = np.full((H, W), cv2.GC_BGD, np.uint8); x, y, w, h = box; m[y:y + h, x:x + w] = cv2.GC_PR_BGD
core = [(0.60, 0.55, 0.88, 0.68), (0.52, 0.48, 0.60, 0.58), (0.62, 0.46, 0.72, 0.52)] # the nose, the body and sidepod, the engine cover: surely car
for a, b, c, d in core: m[int(H * b):int(H * d), int(W * a):int(W * c)] = cv2.GC_FGD
bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
cv2.grabCut(img, m, None, bgd, fgd, 8, cv2.GC_INIT_WITH_MASK)
car = np.where((m == cv2.GC_FGD) | (m == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
# keep the biggest piece, fill its holes, soften the edge by a pixel and a half
n, lab, st, _ = cv2.connectedComponentsWithStats(car); car = np.where(lab == 1 + np.argmax(st[1:, cv2.CC_STAT_AREA]), 255, 0).astype(np.uint8)
car = cv2.morphologyEx(car, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
alpha = cv2.GaussianBlur(car, (0, 0), 1.2)
# the garage layer: the car's place filled from round it (hidden under the car but for a few pixels at its edges)
fill = cv2.dilate(car, np.ones((25, 25), np.uint8))
garage = cv2.inpaint(img, fill, 15, cv2.INPAINT_TELEA)
ys, xs = np.nonzero(alpha > 4); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
rgba = np.dstack([img, alpha])[y0:y1, x0:x1]
cv2.imwrite(out + 'landing-garage.png', garage); cv2.imwrite(out + 'landing-car.png', rgba); cv2.imwrite(out + 'landing-clean.png', img)
cv2.imwrite(out + 'check-mask.jpg', np.where(alpha[..., None] > 127, img, (img * 0.25).astype(np.uint8)))
json.dump({'frame': [W, H], 'car': [int(x0), int(y0), int(x1 - x0), int(y1 - y0)]}, open(out + 'landing.json', 'w'))
print('car box', x0, y0, x1 - x0, y1 - y0, 'of', W, H)
