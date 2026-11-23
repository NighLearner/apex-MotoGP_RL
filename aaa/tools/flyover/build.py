"""Builds the film set for a circuit's fly-over in Blender and renders it.
The set is the game's own world (export.mjs), with whole scanned trees in place of the game's flat tree pictures, and
round it what really stands there (osm.py: the real buildings at their real heights, woods, water and roads from
OpenStreetMap). The game's sky lights it, and a camera starts high over the whole lap and comes down onto the start
straight. Without the map data, forest is put in clumps where the game has only open ground.

    Blender -b -P build.py -- <circuit> stills            four test pictures (out/<circuit>_still_N.jpg)
    Blender -b -P build.py -- <circuit> clip [seconds]    the film's frames (out/<circuit>_frames/f0001.jpg ...)
    add  save  to keep the set as out/<circuit>.blend
Options by environment: SAMPLES (48), W and H (1920 x 1080), FPS (24), FILL=0 for no extra forest, ENGINE=EEVEE,
LAST=n to stop a clip after frame n, FIRST=n to start it at frame n, BLUR=0 for no motion blur, DEVICE=CPU to draw on
the processor (about 5 GB; the graphics card took 12 GB and more on this Mac), THREADS=n processor threads.
"""
import bpy, bmesh, sys, os, json, math, random, resource
import numpy as np
from mathutils import Vector, Matrix, noise
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
CIRCUIT, MODE = args[0], args[1]
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'out'); AAA = os.path.dirname(os.path.dirname(HERE))
env = lambda k, d: type(d)(os.environ.get(k, d))
SAMPLES, W, H, FPS, FILL, ENGINE = env('SAMPLES', 48), env('W', 1920), env('H', 1080), env('FPS', 24), env('FILL', 1), env('ENGINE', 'CYCLES')
LAST, BLUR, WOOD = env('LAST', 0), env('BLUR', 1), env('WOOD', 42000)  # WOOD: the most trees put in the real woods
SECONDS = float(args[2]) if MODE == 'clip' and len(args) > 2 and args[2].replace('.', '').isdigit() else 8.0
meta = json.load(open(os.path.join(OUT, CIRCUIT + '.json')))
G = lambda p: Vector((p[0], -p[2], p[1]))  # a point in the game (y up) to Blender (z up)
random.seed(7)
say = lambda *a: print(*a, '| most memory so far', resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1048576, 'MB', flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, CIRCUIT + '.glb'))
world_objs = [o for o in scene.objects if o.type == 'MESH']
say('SET', len(world_objs), 'parts of the game world')

# ── the ground, to stand new trees on, and the lap, to keep them off ──
ground = max(world_objs, key=lambda o: o.dimensions.x * o.dimensions.y)
dg = bpy.context.evaluated_depsgraph_get(); bvh = BVHTree.FromObject(ground, dg)
def ground_z(x, y):
    hit = bvh.ray_cast(ground.matrix_world.inverted() @ Vector((x, y, 5000)), Vector((0, 0, -1)))
    return (ground.matrix_world @ hit[0]).z if hit[0] else None
line = [G(p) for p in meta['line']]; kd = KDTree(len(line))
for i, p in enumerate(line): kd.insert((p.x, p.y, 0), i)
kd.balance()
lap_dist = lambda x, y: kd.find((x, y, 0))[2]

# ── trees: each scanned tree once (foot at the middle, one metre tall), then stood wherever a tree goes ──
CACHE = os.path.join(AAA, 'tools', 'trees', 'cache')
def load_tree(name):
    # the light copy made by light_trees.py (the seven full scans together took Blender past 18 GB)
    path = os.path.join(CACHE, name, name + '_film.blend')
    if not os.path.exists(path): sys.exit('no ' + path + ': run light_trees.py for ' + name + ' first')
    with bpy.data.libraries.load(path) as (src, dst): dst.objects = ['tree_' + name]
    keep = dst.objects[0]; scene.collection.objects.link(keep)
    return keep
def stand(tree, spots, name):
    """spots = [(place, height in metres, turn)]: one flat square for each, and the tree shown standing on every square."""
    bm = bmesh.new()
    for p, h, turn in spots:
        c, s = math.cos(turn) * h / 2, math.sin(turn) * h / 2
        bm.faces.new([bm.verts.new((p.x + a * c - b * s, p.y + a * s + b * c, p.z)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    holder = bpy.data.objects.new(name, me); scene.collection.objects.link(holder)
    holder.instance_type = 'FACES'; holder.use_instance_faces_scale = True; holder.instance_faces_scale = 1.0; holder.show_instancer_for_render = False; holder.show_instancer_for_viewport = False
    tree.parent = holder; tree.location = (0, 0, 0)
    return holder

spots = {k: [] for k in meta['kinds']}
for x, y, z, h, w, kind, turn in meta['trees']:
    spots[meta['kinds'][kind]].append((G((x, y + 0.15, z)), h * 0.95, -turn))
game_trees = sum(len(v) for v in spots.values())
REAL = os.path.join(OUT, CIRCUIT + '_osm.json'); real = json.load(open(REAL)) if os.path.exists(REAL) else None
P2 = lambda q: (q[0], -q[1])  # the map data is in the game's x and z
def inside(poly, x, y):
    n = len(poly); hit = False; j = n - 1
    for i in range(n):
        xi, yi = poly[i]; xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: hit = not hit
        j = i
    return hit
wood_mix = [('jacaranda_tree', 11, 19), ('island_tree_01', 8, 14), ('tree_small_02', 8, 13), ('fir_sapling_medium', 10, 17), ('island_tree_02', 6, 9)]
if real and real['woods']:
    # the real woods, filled with trees about 8 m apart, clear of the lap and of what the game has built beside it
    added = 0
    for ring in real['woods']:
        poly = [P2(q) for q in ring]; xs = [q[0] for q in poly]; ys = [q[1] for q in poly]; y = min(ys)
        while y < max(ys) and added < WOOD:
            x = min(xs)
            while x < max(xs):
                px, py = x + random.uniform(-3, 3), y + random.uniform(-3, 3); x += 8.0
                if lap_dist(px, py) < 62 or not inside(poly, px, py): continue
                z = ground_z(px, py)
                if z is None: continue
                name, lo, hi = random.choice(wood_mix); spots[name].append((Vector((px, py, z - 0.2)), random.uniform(lo, hi), random.uniform(0, 6.283))); added += 1
            y += 8.0
elif FILL:
    # more forest in clumps wherever the lap is more than 95 m away (nearer than that the game has placed its own trees,
    # stands and buildings), leaving open fields between
    xs = [p.x for p in line]; ys = [p.y for p in line]; pad = 420; step = 11.0
    mix = wood_mix
    y = min(ys) - pad
    while y < max(ys) + pad:
        x = min(xs) - pad
        while x < max(xs) + pad:
            px, py = x + random.uniform(-4.5, 4.5), y + random.uniform(-4.5, 4.5); x += step
            if lap_dist(px, py) < 95: continue
            wood = noise.noise(Vector((px / 230, py / 230, 3.1))) + 0.35 * noise.noise(Vector((px / 60, py / 60, 9.7)))
            if wood < 0.08 or random.random() < 0.18: continue
            z = ground_z(px, py)
            if z is None: continue
            name, lo, hi = random.choice(mix); spots[name].append((Vector((px, py, z - 0.2)), random.uniform(lo, hi), random.uniform(0, 6.283)))
        y += step
total = 0
for name, sp in spots.items():
    if not sp: continue
    stand(load_tree(name), sp, 'stand_' + name); total += len(sp)
say('TREES', game_trees, 'where the game has them,', total - game_trees, 'more in the woods')

# ── what really stands round the circuit: buildings, water, roads ──
def flat(color, rough=0.8, metal=0.0, name='m'):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m
def walls(color, name):
    # a wall with rows of dark windows: a brick pattern whose "bricks" are the windows and whose "mortar" is the wall
    m = flat(color, 0.85, 0, name); nt = m.node_tree; b = nt.nodes['Principled BSDF']
    co = nt.nodes.new('ShaderNodeTexCoord'); br = nt.nodes.new('ShaderNodeTexBrick'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (math.radians(90), 0, 0)
    br.inputs['Color1'].default_value = br.inputs['Color2'].default_value = (0.05, 0.07, 0.1, 1); br.inputs['Mortar'].default_value = (*color, 1)
    br.inputs['Scale'].default_value = 1.0; br.inputs['Mortar Size'].default_value = 0.55; br.inputs['Brick Width'].default_value = 2.6; br.inputs['Row Height'].default_value = 3.2; br.offset = 0.0
    nt.links.new(co.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], br.inputs['Vector']); nt.links.new(br.outputs['Color'], b.inputs['Base Color'])
    return m
if real:
    W_COL = [(0.78, 0.72, 0.6), (0.82, 0.66, 0.46), (0.86, 0.84, 0.8), (0.72, 0.58, 0.5), (0.66, 0.66, 0.64)]
    mats = [walls(c, f'wall{i}') for i, c in enumerate(W_COL)] + [flat((0.52, 0.24, 0.16), 0.8, 0, 'roof_tile'), flat((0.36, 0.37, 0.39), 0.7, 0, 'roof_grey')]
    bm = bmesh.new(); made = 0; clear = meta['halfW'] + 16
    for b in real['buildings']:
        poly = [P2(q) for q in b['p']]
        if poly[0] == poly[-1]: poly = poly[:-1]
        if len(poly) < 3: continue
        cx = sum(q[0] for q in poly) / len(poly); cy = sum(q[1] for q in poly) / len(poly)
        if min(lap_dist(q[0], q[1]) for q in poly) < clear: continue  # on the lap or inside its barriers: the game has its own
        z = ground_z(cx, cy)
        if z is None: continue
        h = b['h'] or random.uniform(6, 11); lo = [bm.verts.new((q[0], q[1], z - 2.0)) for q in poly]; hi = [bm.verts.new((q[0], q[1], z + h)) for q in poly]; wm = random.randrange(len(W_COL))
        try:
            roof = bm.faces.new(hi); roof.material_index = len(W_COL) + (0 if b['k'] in ('house', 'detached', 'residential', 'apartments', 'yes', 'church') and h < 22 else 1)
            if roof.normal.z < 0: roof.normal_flip()
            for i in range(len(poly)): f = bm.faces.new((lo[i], lo[(i + 1) % len(poly)], hi[(i + 1) % len(poly)], hi[i])); f.material_index = wm
        except ValueError: continue  # a broken outline
        made += 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new('town'); bm.to_mesh(me); bm.free()
    town = bpy.data.objects.new('town', me); scene.collection.objects.link(town)
    for m in mats: me.materials.append(m)
    # water lying a little above the ground it is on; roads as grey ribbons
    bm = bmesh.new(); ponds = 0
    for ring in real['water']:
        poly = [P2(q) for q in ring]
        if poly[0] == poly[-1]: poly = poly[:-1]
        if len(poly) < 3 or min(lap_dist(q[0], q[1]) for q in poly) < clear: continue
        zs = [ground_z(q[0], q[1]) for q in poly]
        if any(v is None for v in zs): continue
        try: bm.faces.new([bm.verts.new((q[0], q[1], max(zs) + 0.12)) for q in poly]); ponds += 1
        except ValueError: pass
    me = bpy.data.meshes.new('water'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('water', me); scene.collection.objects.link(o); me.materials.append(flat((0.05, 0.13, 0.17), 0.06, 0, 'water'))
    bm = bmesh.new(); roads = 0
    for r in real['roads']:
        pts = [P2(q) for q in r['p']]; prev = None
        for i, q in enumerate(pts):
            a = pts[max(i - 1, 0)]; c = pts[min(i + 1, len(pts) - 1)]; d = Vector((c[0] - a[0], c[1] - a[1], 0))
            if d.length < 0.01 or lap_dist(q[0], q[1]) < clear: prev = None; continue
            d.normalize(); n = Vector((-d.y, d.x, 0)) * r['w'] / 2; z = ground_z(q[0], q[1])
            if z is None: prev = None; continue
            cur = (bm.verts.new((q[0] + n.x, q[1] + n.y, z + 0.18)), bm.verts.new((q[0] - n.x, q[1] - n.y, z + 0.18)))
            if prev: bm.faces.new((prev[0], prev[1], cur[1], cur[0]))
            prev = cur
        roads += 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new('roads'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('roads', me); scene.collection.objects.link(o); me.materials.append(flat((0.2, 0.2, 0.21), 0.9, 0, 'road'))
    say('REAL', made, 'buildings,', ponds, 'waters,', roads, 'roads')

# ── light: the game's own sky, and a sun lamp where the game's sun is ──
world = bpy.data.worlds.new('sky'); world.use_nodes = True; nt = world.node_tree; bg = nt.nodes['Background']
tex = nt.nodes.new('ShaderNodeTexEnvironment'); tex.image = bpy.data.images.load(os.path.join(AAA, 'public', 'assets', 'sky', 'sky_2k.hdr'))
nt.links.new(tex.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 0.9; scene.world = world
sd = G(meta['sun']).normalized(); sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); scene.collection.objects.link(sun)
sun.data.energy = 3.2; sun.data.angle = math.radians(1.2); sun.data.color = (1.0, 0.95, 0.87); sun.rotation_euler = sd.to_track_quat('Z', 'Y').to_euler()

# ── the camera: from high over the whole lap, round and down, onto the start straight ──
C = Vector((sum(p.x for p in line) / len(line), sum(p.y for p in line) / len(line), 0)); R = max((Vector((p.x, p.y, 0)) - C).length for p in line)
S = line[0]; f = (line[2] - line[0]); f.z = 0; f.normalize(); side = Vector((-f.y, f.x, 0))
base = S.z
away = (S - f * 400 - C); away.z = 0; th = math.atan2(away.y, away.x) - math.radians(105)
ring = lambda deg, r, h: C + Vector((math.cos(th + math.radians(deg)) * r, math.sin(th + math.radians(deg)) * r, base + h))
cams = [ring(0, R * 1.3, R * 0.62), ring(52, R * 1.08, R * 0.4), ring(104, R * 0.8, R * 0.2), S - f * 300 + Vector((0, 0, 60)), S - f * 80 + Vector((0, 0, 8.5))]  # the last two are over the road's middle, so the stands stay to the sides
looks = [C + Vector((0, 0, base)), C + Vector((0, 0, base)), C.lerp(S, 0.55) + Vector((0, 0, base * 0.45)), S + f * 70 + Vector((0, 0, 3)), S + f * 170 + Vector((0, 0, 4))]
def along(keys, t):  # a smooth curve through the key points, t from 0 to 1
    n = len(keys) - 1; u = min(max(t, 0), 1) * n; i = min(int(u), n - 1); u -= i
    p0, p1, p2, p3 = keys[max(i - 1, 0)], keys[i], keys[i + 1], keys[min(i + 2, n)]
    return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
cam.data.lens = 26; cam.data.clip_start = 0.5; cam.data.clip_end = 30000
aim = bpy.data.objects.new('aim', None); scene.collection.objects.link(aim)
tr = cam.constraints.new('TRACK_TO'); tr.target = aim; tr.track_axis = 'TRACK_NEGATIVE_Z'; tr.up_axis = 'UP_Y'
ease = lambda t: t * t * (3 - 2 * t) * 0.6 + t * 0.4  # a gentle start and stop
def pose(t, frame=None):
    cam.location = along(cams, ease(t)); aim.location = along(looks, ease(t))
    if frame is not None: cam.keyframe_insert('location', frame=frame); aim.keyframe_insert('location', frame=frame)

# ── how it is drawn ──
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = W, H, 100
scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 94
if ENGINE == 'CYCLES':
    scene.render.engine = 'CYCLES'; cy = scene.cycles; cy.samples = SAMPLES; cy.use_denoising = True; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.03
    cy.max_bounces = 6; cy.transparent_max_bounces = 16; cy.sample_clamp_indirect = 8
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'; prefs.get_devices()
        if os.environ.get('METALRT'): prefs.metalrt = os.environ['METALRT']; print('metalrt', prefs.metalrt)
        if os.environ.get('DEVICE') == 'CPU': raise RuntimeError('asked for the CPU')
        for d in prefs.devices: d.use = d.type == 'METAL'
        cy.device = 'GPU'
    except Exception as e: print('no GPU:', e); cy.device = 'CPU'
    scene.render.use_persistent_data = True
    if env('THREADS', 0): scene.render.threads_mode = 'FIXED'; scene.render.threads = env('THREADS', 0)
else:
    scene.render.engine = 'BLENDER_EEVEE'
try: scene.view_settings.look = 'AgX - Medium High Contrast'
except Exception: pass

tris = sum(len(m.polygons) for m in bpy.data.meshes); px = sum(i.size[0] * i.size[1] for i in bpy.data.images)
say('READY to draw:', len(bpy.data.meshes), 'meshes,', round(tris / 1e6, 2), 'M faces,', len(bpy.data.images), 'pictures,', round(px * 4 / 1048576), 'MB of picture if 8-bit; biggest', sorted(((i.size[0], i.size[1], i.is_float, i.name[:24]) for i in bpy.data.images), reverse=True)[:6])
if 'save' in args: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, CIRCUIT + '.blend'))
if MODE == 'stills':
    for n, t in enumerate([0.0, 0.42, 0.78, 1.0]):
        pose(t); scene.render.filepath = os.path.join(OUT, f'{CIRCUIT}_still_{n}.jpg'); bpy.ops.render.render(write_still=True); say('STILL', n)
else:
    frames = round(SECONDS * FPS); scene.render.fps = FPS; scene.frame_start, scene.frame_end = max(1, env('FIRST', 1)), min(frames, LAST or frames)
    for k in range(frames): pose(k / (frames - 1), k + 1)
    scene.render.use_motion_blur = bool(BLUR); scene.render.motion_blur_shutter = 0.35
    scene.render.use_overwrite = False  # run again after a stop and it carries on from the last finished frame
    scene.render.filepath = os.path.join(OUT, CIRCUIT + '_frames', 'f'); bpy.ops.render.render(animation=True)
print('DONE')
