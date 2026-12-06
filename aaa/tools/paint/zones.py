# For each car file: every material with a picture, how many triangles and how much real surface it covers, which top
# nodes use it, and for the paint materials the colours that cover the most real surface (not the most picture).
#   /opt/homebrew/bin/python3.13 tools/paint/zones.py public/cars/*.glb     (the table PAINT_ZONES in src/paint.js comes from this)
import sys, json, struct, io, numpy as np
from PIL import Image
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
for f in sys.argv[1:]:
    b = open(f, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); bin_ = b[20 + n + 8:]
    car = f.split('/')[-1][:-4]
    def acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]; dt = np.dtype(CT[a['componentType']]); k = NC[a['type']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride', 0) or dt.itemsize * k
        raw = np.frombuffer(bin_, np.uint8, count=stride * (a['count'] - 1) + dt.itemsize * k, offset=off)
        if stride == dt.itemsize * k: v = raw.view(dt).reshape(a['count'], k)
        else: v = np.lib.stride_tricks.as_strided(raw, (a['count'], dt.itemsize * k), (stride, 1)).copy().view(dt).reshape(a['count'], k)
        v = v.astype(np.float64)
        if a.get('normalized'): v /= np.iinfo(dt).max
        return v
    def img(mi):
        p = j['materials'][mi].get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if not p: return None
        t = j['textures'][p['index']]; s = t.get('source', t.get('extensions', {}).get('EXT_texture_webp', {}).get('source'))
        bv = j['bufferViews'][j['images'][s]['bufferView']]; o = bv.get('byteOffset', 0)
        return Image.open(io.BytesIO(bin_[o:o + bv['byteLength']])), bv['byteLength'], p.get('texCoord', 0), t.get('extensions', {}), p.get('extensions', {})
    # which top node (child of the scene root's children) each mesh sits under
    owner = {}
    def walk(ni, top):
        nd = j['nodes'][ni]; top = top or nd.get('name', '?')
        if 'mesh' in nd: owner.setdefault(nd['mesh'], set()).add(top)
        for c in nd.get('children', []): walk(c, top if top in ('body', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR', 'steering_wheel', 'driver', 'helmet') else None)
    for r in j['scenes'][0]['nodes']: walk(r, None)
    stat = {}
    for mi_, m in enumerate(j['meshes']):
        for p in m['primitives']:
            mat = p.get('material');
            if mat is None: continue
            pos = acc(p['attributes']['POSITION']); idx = acc(p['indices']).astype(int).ravel() if 'indices' in p else np.arange(len(pos))
            tri = idx.reshape(-1, 3); a, b2, c = pos[tri[:, 0]], pos[tri[:, 1]], pos[tri[:, 2]]; area = 0.5 * np.linalg.norm(np.cross(b2 - a, c - a), axis=1)
            s = stat.setdefault(mat, {'tris': 0, 'area': 0.0, 'nodes': set(), 'uv': [], 'w': []}); s['tris'] += len(tri); s['area'] += area.sum(); s['nodes'] |= owner.get(mi_, set())
            if 'TEXCOORD_0' in p['attributes']: uv = acc(p['attributes']['TEXCOORD_0']); s['uv'].append((uv[tri[:, 0]] + uv[tri[:, 1]] + uv[tri[:, 2]]) / 3); s['w'].append(area)
    print('==', car)
    for mi, m in enumerate(j['materials']):
        if mi not in stat: continue
        s = stat[mi]; im = img(mi); pb = m.get('pbrMetallicRoughness', {})
        name = m['name']; paint = any(k in name.lower() for k in ('paint', 'chasis', 'chassis')) or name.lower().endswith('_color')
        if not im and not paint and not any(k in name.lower() for k in ('decal', 'number')): continue
        size = f"{im[0].size[0]}x{im[0].size[1]} {im[1] // 1024} KB" if im else 'no picture'
        print(f"   {name:28s} {s['tris']:7d} tris {s['area']:7.2f} area  {m.get('alphaMode', 'OPAQUE'):6s} {size:18s} factor {pb.get('baseColorFactor')} metal {pb.get('metallicFactor', 1)} rough {pb.get('roughnessFactor', 1)} nodes {sorted(s['nodes'])}" + (f" texext {im[3]} {im[4]}" if im and (im[3].keys() - {'EXT_texture_webp'} or im[4]) else ''))
        if paint and im and s['uv']:
            px = np.asarray(im[0].convert('RGB')); h, w, _ = px.shape; uv = np.concatenate(s['uv']); wt = np.concatenate(s['w'])
            x = np.clip((uv[:, 0] % 1) * w, 0, w - 1).astype(int); y = np.clip((uv[:, 1] % 1) * h, 0, h - 1).astype(int); col = px[y, x].astype(int)
            q = (col // 24); key = q[:, 0] * 10000 + q[:, 1] * 100 + q[:, 2]; tot = wt.sum(); rows = []
            for k in np.unique(key):
                sel = key == k; share = wt[sel].sum() / tot
                if share > 0.012: rows.append((share, tuple(int(v) for v in np.average(col[sel], axis=0, weights=wt[sel]))))
            rows.sort(reverse=True)
            print('        by real surface: ' + '  '.join(f"#{r:02x}{g:02x}{b_:02x} {sh * 100:.0f}%" for sh, (r, g, b_) in rows[:8]), f"| uv range u {uv[:, 0].min():.2f}..{uv[:, 0].max():.2f} v {uv[:, 1].min():.2f}..{uv[:, 1].max():.2f}")
