# The landing page's picture, in five layers Gemini made from Gourav's garage picture (tools/menu/hero/layer-*.webp, same
# 2000x1125 frame, already transparent around each thing): the track seen through the door, the empty garage with the
# doorway cut out, the tool chest, the tyre rack and the car. Each is cropped to what it covers and given a depth;
# src/landing.js moves nearer layers further with the pointer. Gemini's mark is painted out of the garage.
#   /opt/homebrew/bin/python3.13 tools/menu/hero.py   (writes public/menu/landing-*.webp and src/landing.json)
import json, subprocess, tempfile, cv2, numpy as np
SRC, OUT = 'tools/menu/hero/', 'public/menu/'
# far to near; depth = how far the layer moves with the pointer, as a share of the frame's width
# Everything standing on the garage floor moves with the garage (moving them apart made the car float); only the track,
# far behind the door, moves differently.
LAYERS = [('track', -0.006), ('garage', 0.004), ('tools', 0.004), ('tyres', 0.004), ('car', 0.004)]
DOOR_PAD = 90 # the track is only seen through the doorway: keep this much around it, for the movement
out = []
for name, depth in LAYERS:
    im = cv2.imread(f'{SRC}layer-{name}.webp', cv2.IMREAD_UNCHANGED)
    H, W = im.shape[:2]
    if im.shape[2] == 3: im = np.dstack([im, np.full((H, W), 255, np.uint8)])
    mark = np.zeros((H, W), np.uint8); cv2.circle(mark, (int(W * 0.9555), int(H * 0.9245)), 26, 255, -1) # Gemini's sparkle, in every layer
    if name == 'garage': im[..., :3] = cv2.inpaint(np.ascontiguousarray(im[..., :3]), mark, 9, cv2.INPAINT_TELEA)
    elif name != 'track': im[..., 3][mark > 0] = 0
    if name == 'track':
        g = cv2.imread(f'{SRC}layer-garage.webp', cv2.IMREAD_UNCHANGED)[..., 3] < 250
        ys, xs = np.nonzero(g); box = [xs.min() - DOOR_PAD, ys.min() - DOOR_PAD, xs.max() + DOOR_PAD, ys.max() + DOOR_PAD]
    else:
        # the picture's compression leaves faint specks of alpha across the whole frame: keep alpha only near the thing itself
        # (its solid parts and their larger pieces, grown by 40 px so soft edges and the car's shadow stay)
        n, lab, st, _ = cv2.connectedComponentsWithStats((im[..., 3] > 64).astype(np.uint8))
        solid = np.isin(lab, [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] > 400]).astype(np.uint8)
        im[..., 3][cv2.dilate(solid, np.ones((81, 81), np.uint8)) == 0] = 0
        ys, xs = np.nonzero(im[..., 3]); box = [xs.min(), ys.min(), xs.max() + 1, ys.max() + 1]
    x0, y0, x1, y1 = max(0, box[0]), max(0, box[1]), min(W, box[2]), min(H, box[3])
    tmp = tempfile.mktemp(suffix='.png'); cv2.imwrite(tmp, im[y0:y1, x0:x1])
    subprocess.run(['cwebp', '-quiet', '-q', '84', '-alpha_q', '90', tmp, '-o', f'{OUT}landing-{name}.webp'], check=True)
    out.append({'name': name, 'box': [int(x0), int(y0), int(x1 - x0), int(y1 - y0)], 'depth': depth})
    print(name, out[-1]['box'])
json.dump({'frame': [W, H], 'layers': out}, open('src/landing.json', 'w'))
