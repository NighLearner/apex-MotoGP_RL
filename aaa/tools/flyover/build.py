"""Builds the film set for a circuit's fly-over in Blender and renders it.
The set is the game's own world (export.mjs), with whole scanned trees in place of the game's flat tree pictures, and
round it what really stands there (osm.py: the real buildings at their real heights, woods, water and roads from
OpenStreetMap). The game's sky lights it, and a camera starts high over the whole lap and comes down onto the start
straight. Without the map data, forest is put in clumps where the game has only open ground.

    Blender -b -P build.py -- <circuit> stills            four test pictures (out/<circuit>_still_N.jpg)
    Blender -b -P build.py -- <circuit> clip [seconds]    the film's frames (out/<circuit>_frames/f0001.jpg ...)
    with out/<circuit>_race.json beside the world (export.mjs makes it) the cars drive as they did in that race
    add  save  to keep the set as out/<circuit>.blend
Options by environment: SAMPLES (48), W and H (1920 x 1080), FPS (24), FILL=0 for no extra forest, ENGINE=EEVEE,
LAST=n to stop a clip after frame n, FIRST=n to start it at frame n, FRAMES=name for another frames folder (render.sh's drafts), BLUR=0 for no motion blur, DEVICE=CPU to draw on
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
LAST, BLUR, WOOD = env('LAST', 0), env('BLUR', 1), env('WOOD', 110000)  # WOOD: the most trees put in the real woods
HAZE, HAZE_TOP, MOUNT, SKY_STR, SUN_STR, EXPO = env('HAZE', 2.6e-5), env('HAZE_TOP', 1300.0), env('MOUNT', 1), env('SKY', 1.0), env('SUN', 4.0), env('EXPO', 0.2)
SECONDS = float(args[2]) if MODE == 'clip' and len(args) > 2 and args[2].replace('.', '').isdigit() else 8.0
meta = json.load(open(os.path.join(OUT, CIRCUIT + '.json')))
MOVING = os.path.exists(os.path.join(OUT, CIRCUIT + '_race.json')) and os.environ.get('CARS') != 'still'  # the cars drive (see "the cars in motion")
G = lambda p: Vector((p[0], -p[2], p[1]))  # a point in the game (y up) to Blender (z up)
random.seed(7)
say = lambda *a: print(*a, '| most memory so far', resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1048576, 'MB', flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, CIRCUIT + '.glb'))
world_objs = [o for o in scene.objects if o.type == 'MESH']
is_car = lambda o: o.name.startswith(('body', 'wheel_', 'steering_wheel', 'driver', 'helmet'))
# Two things the game can afford and a film cannot. Pure white roofs and walls burn out under a real sun: nothing painted
# is whiter than 0.55. And the world and its eleven cars bring 2 GB of 2048-pixel pictures, most of which no shot is
# close enough to need: they are halved, all but the road's, the verges', the pit's and the advert boards'.
small = set()
for m in bpy.data.materials:
    b = m.node_tree and next((n for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'), None)
    if b and not b.inputs['Base Color'].links:
        c = b.inputs['Base Color'].default_value
        if min(c[0], c[1], c[2]) > 0.55: k = 0.55 / max(c[0], c[1], c[2]); b.inputs['Base Color'].default_value = (c[0] * k, c[1] * k, c[2] * k, 1)
keep_sharp = ('road', 'grass', 'kerb', 'pit', 'adverts', 'wall')  # what the last shot passes close to
sharp = {n.image.name for o in world_objs if o.name.startswith(keep_sharp) for m in o.data.materials if m and m.node_tree for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeTexImage' and n.image}
for im in bpy.data.images:
    if im.size[0] > 1024 and im.name not in sharp: im.scale(1024, max(1, round(1024 * im.size[1] / im.size[0]))); small.add(im.name)
say('SET', len(world_objs), 'parts of the game world;', len(small), 'big pictures halved,', len(sharp), 'kept sharp')

# ── the ground, to stand new trees on, and the lap, to keep them off ──
ground = max(world_objs, key=lambda o: o.dimensions.x * o.dimensions.y)
line = [G(p) for p in meta['line']]; kd = KDTree(len(line))
for i, p in enumerate(line): kd.insert((p.x, p.y, 0), i)
kd.balance()
lap_dist = lambda x, y: kd.find((x, y, 0))[2]
step = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(min(max((v - a) / (b - a), 0.0), 1.0))
# The game puts made-up hills round every circuit, and its ground stops 420 m from the lap. For the film the hills are
# pressed flat from 200 m out (flat by 420 m), so the ground can carry on to the horizon as one level plain.
gm = ground.data; M = ground.matrix_world.copy(); ground.parent = None; gm.transform(M); ground.matrix_world = Matrix.Identity(4)
far = gm.attributes.new('far', 'FLOAT', 'POINT')
for v in gm.vertices:
    d = lap_dist(v.co.x, v.co.y); v.co.z *= 1 - step(200, 420, d); far.data[v.index].value = step(200, 520, d)
gm.update()
gx = [v.co.x for v in gm.vertices]; gy = [v.co.y for v in gm.vertices]; GX0, GX1, GY0, GY1 = min(gx), max(gx), min(gy), max(gy)
dg = bpy.context.evaluated_depsgraph_get(); bvh = BVHTree.FromObject(ground, dg)
def ground_z(x, y):
    if not (GX0 < x < GX1 and GY0 < y < GY1): return 0.0  # past the game's ground: the plain
    hit = bvh.ray_cast(Vector((x, y, 5000)), Vector((0, 0, -1)))
    return hit[0].z if hit[0] else 0.0
# the game's own far skyline and scattered blocks (more than 170 m from the lap) come out: the real town takes their place
gone = 0
for o in world_objs:
    if not o.name.startswith('building'): continue
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); seen = set(); kill = []
    for v0 in bm.verts:
        if v0.index in seen: continue
        isle = [v0]; seen.add(v0.index); k = 0
        while k < len(isle):
            for e in isle[k].link_edges:
                w = e.other_vert(isle[k])
                if w.index not in seen: seen.add(w.index); isle.append(w)
            k += 1
        c = o.matrix_world @ (sum((v.co for v in isle), Vector()) / len(isle))
        if lap_dist(c.x, c.y) > 170: kill += isle; gone += 1
    if kill: bmesh.ops.delete(bm, geom=kill, context='VERTS'); bm.to_mesh(o.data)
    bm.free()
say('GROUND pressed flat beyond 200 m;', gone, 'of the game\'s far blocks taken out')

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
    q = G((x, y, z)); spots[meta['kinds'][kind]].append((Vector((q.x, q.y, ground_z(q.x, q.y) + 0.15)), h * 0.95, -turn))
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
def ring_of(r):
    poly = [P2(q) for q in r]
    return poly[:-1] if len(poly) > 1 and poly[0] == poly[-1] else poly
lap_xy = [(p.x, p.y) for p in line[::6]]
def over_lap(poly):  # does the lap run through this outline?
    xs = [q[0] for q in poly]; ys = [q[1] for q in poly]; x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    return any(x0 < x < x1 and y0 < y < y1 and inside(poly, x, y) for x, y in lap_xy)
wood_mix = [('jacaranda_tree', 11, 19), ('island_tree_01', 8, 14), ('tree_small_02', 8, 13), ('fir_sapling_medium', 10, 17), ('island_tree_02', 6, 9)]
town_mix = [('island_tree_02', 5, 8), ('tree_small_02', 6, 10), ('island_tree_01', 6, 10)]
if real and real['woods']:
    # the real woods, filled with trees 8 m apart near the lap and 13 m apart further out, clear of the lap and of what the
    # game has built beside it; and garden and street trees dotted through the real housing
    added = 0
    for ring in real['woods']:
        poly = ring_of(ring)
        if len(poly) < 3: continue
        xs = [q[0] for q in poly]; ys = [q[1] for q in poly]; gap = 8.0 if lap_dist(sum(xs) / len(xs), sum(ys) / len(ys)) < 900 else 13.0; y = min(ys)
        while y < max(ys) and added < WOOD:
            x = min(xs)
            while x < max(xs):
                px, py = x + random.uniform(-gap * 0.4, gap * 0.4), y + random.uniform(-gap * 0.4, gap * 0.4); x += gap
                if lap_dist(px, py) < 62 or not inside(poly, px, py): continue
                name, lo, hi = random.choice(wood_mix); spots[name].append((Vector((px, py, ground_z(px, py) - 0.2)), random.uniform(lo, hi) * (1 if gap < 10 else 1.25), random.uniform(0, 6.283))); added += 1
            y += gap
    gardens = 0
    for a in real.get('land', []):
        if a['k'] != 'residential' or gardens > 30000: continue
        poly = ring_of(a['p'])
        if len(poly) < 3: continue
        xs = [q[0] for q in poly]; ys = [q[1] for q in poly]
        for _ in range(int((max(xs) - min(xs)) * (max(ys) - min(ys)) / 1100)):
            px, py = random.uniform(min(xs), max(xs)), random.uniform(min(ys), max(ys))
            if lap_dist(px, py) < 120 or not inside(poly, px, py): continue
            name, lo, hi = random.choice(town_mix); spots[name].append((Vector((px, py, ground_z(px, py) - 0.2)), random.uniform(lo, hi), random.uniform(0, 6.283))); gardens += 1
elif FILL:
    # with no map: more forest in clumps wherever the lap is more than 95 m away, leaving open fields between
    xs = [p.x for p in line]; ys = [p.y for p in line]; pad = 420; gap = 11.0
    y = min(ys) - pad
    while y < max(ys) + pad:
        x = min(xs) - pad
        while x < max(xs) + pad:
            px, py = x + random.uniform(-4.5, 4.5), y + random.uniform(-4.5, 4.5); x += gap
            if lap_dist(px, py) < 95: continue
            wood = noise.noise(Vector((px / 230, py / 230, 3.1))) + 0.35 * noise.noise(Vector((px / 60, py / 60, 9.7)))
            if wood < 0.08 or random.random() < 0.18: continue
            name, lo, hi = random.choice(wood_mix); spots[name].append((Vector((px, py, ground_z(px, py) - 0.2)), random.uniform(lo, hi), random.uniform(0, 6.283)))
        y += gap
total = 0
for name, sp in spots.items():
    if not sp: continue
    stand(load_tree(name), sp, 'stand_' + name); total += len(sp)
say('TREES', game_trees, 'where the game has them,', total - game_trees, 'more in the woods and gardens')

# ── the land: one colour recipe, worked out from where a point is, shared by the game's ground and the plain beyond ──
def ramp(nt, src, stops, constant=True):
    r = nt.nodes.new('ShaderNodeValToRGB'); cr = r.color_ramp; cr.interpolation = 'CONSTANT' if constant else 'LINEAR'
    cr.elements[0].position, cr.elements[0].color = stops[0][0], (*stops[0][1], 1); cr.elements[1].position, cr.elements[1].color = stops[-1][0], (*stops[-1][1], 1)
    for p, c in stops[1:-1]: e = cr.elements.new(p); e.color = (*c, 1)
    nt.links.new(src, r.inputs['Fac']); return r.outputs['Color']
def tex(nt, kind, pos, scale, **more):
    t = nt.nodes.new(kind); nt.links.new(pos, t.inputs['Vector']); t.inputs['Scale'].default_value = scale
    if kind == 'ShaderNodeTexVoronoi': t.voronoi_dimensions = '2D'
    else: t.noise_dimensions = '2D'
    for k, v in more.items(): t.inputs[k].default_value = v
    return t
def mix(nt, fac, a, b):
    m = nt.nodes.new('ShaderNodeMix'); m.data_type = 'RGBA'
    for sock, v in ((m.inputs[0], fac), (m.inputs[6], a), (m.inputs[7], b)):
        if hasattr(v, 'links'): nt.links.new(v, sock)
        else: sock.default_value = v
    return m.outputs[2]
def calc(nt, op, a, b=None):
    m = nt.nodes.new('ShaderNodeMath'); m.operation = op
    for sock, v in ((m.inputs[0], a), (m.inputs[1], b)):
        if v is None: continue
        if hasattr(v, 'links'): nt.links.new(v, sock)
        else: sock.default_value = v
    return m.outputs[0]
def rnd(nt, vor):  # one steady random number for each cell of a cell pattern
    s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(vor.outputs['Color'], s.inputs['Color']); return s.outputs['Red']
def mottle(nt, pos, colour, lo=0.8, hi=1.2):  # uneven patches, so no stretch of ground is one flat colour
    n1 = tex(nt, 'ShaderNodeTexNoise', pos, 1 / 55, Detail=4.0); n2 = tex(nt, 'ShaderNodeTexNoise', pos, 1 / 420, Detail=2.0)
    f = calc(nt, 'ADD', calc(nt, 'MULTIPLY', n1.outputs['Fac'], (hi - lo) * 0.6), calc(nt, 'MULTIPLY', n2.outputs['Fac'], (hi - lo) * 0.4)); f = calc(nt, 'ADD', f, lo)
    v = nt.nodes.new('ShaderNodeVectorMath'); v.operation = 'SCALE'; nt.links.new(colour, v.inputs[0]); nt.links.new(f, v.inputs['Scale']); return v.outputs['Vector']
xs = [p.x for p in line]; ys = [p.y for p in line]; PAD = real['pad'] if real else 420
DCX, DCY, DHX, DHY = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (max(xs) - min(xs)) / 2 + PAD, (max(ys) - min(ys)) / 2 + PAD  # the mapped area
# meadow is the colour of the game's own grass (its grass picture times the colour painted on the ground), so the two meet without a line
gmat = ground.data.materials[0]; g_bsdf = next(n for n in gmat.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'); g_old = g_bsdf.inputs['Base Color'].links[0].from_socket
MEADOW = (0.105, 0.15, 0.05)
try:
    att = ground.data.color_attributes['Color']; a = np.empty(len(att.data) * 4, 'f'); att.data.foreach_get('color', a); vc = a.reshape(-1, 4)[:, :3].mean(axis=0)
    gi = next(l.from_node.image for sock in g_old.node.inputs for l in sock.links if l.from_node.bl_idname == 'ShaderNodeTexImage')
    p = np.empty(gi.size[0] * gi.size[1] * 4, 'f'); gi.pixels.foreach_get(p); p = p.reshape(-1, 4)[::97, :3]; tc = np.where(p <= 0.04045, p / 12.92, ((p + 0.055) / 1.055) ** 2.4).mean(axis=0)
    game = tuple(float(v) for v in vc * tc); del p, a
    # The game's grass is a dull olive that suits a low camera. From the air a park is greener, so every material that
    # uses the grass picture (the ground and the verges) is lifted by the same amounts to this green.
    GREEN = (0.056, 0.092, 0.027); gain = tuple(min(7.0, t / max(m, 1e-4)) for t, m in zip(GREEN, game)); MEADOW = tuple(m * k for m, k in zip(game, gain))
    def uses(sock, depth=0):
        return depth < 5 and any(l.from_node.bl_idname == 'ShaderNodeTexImage' and l.from_node.image == gi or any(uses(i, depth + 1) for i in l.from_node.inputs) for l in sock.links)
    for m in bpy.data.materials:
        b = m.node_tree and next((n for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'), None)
        if not b or not b.inputs['Base Color'].links or not uses(b.inputs['Base Color']): continue
        v = m.node_tree.nodes.new('ShaderNodeVectorMath'); v.operation = 'MULTIPLY'; v.inputs[1].default_value = gain
        m.node_tree.links.new(b.inputs['Base Color'].links[0].from_socket, v.inputs[0]); m.node_tree.links.new(v.outputs['Vector'], b.inputs['Base Color'])
    g_old = g_bsdf.inputs['Base Color'].links[0].from_socket
except Exception as e: print('the game ground colour could not be read:', e)
say('MEADOW', [round(v, 3) for v in MEADOW])
def land(nt):
    """Inside the mapped area: meadow (the map's own fields, housing and woods are laid over it). Beyond it, to the
    horizon: a patchwork of fields, with towns and woods in drifts, as the plain north of Milan looks from the air."""
    pos = nt.nodes.new('ShaderNodeNewGeometry').outputs['Position']
    fields = ramp(nt, rnd(nt, tex(nt, 'ShaderNodeTexVoronoi', pos, 1 / 210)), [(0, (0.10, 0.16, 0.05)), (0.2, (0.15, 0.19, 0.07)), (0.38, (0.22, 0.2, 0.09)), (0.52, (0.3, 0.25, 0.12)), (0.66, (0.12, 0.18, 0.06)), (0.8, (0.19, 0.14, 0.09)), (1, (0.08, 0.13, 0.045))])
    town = ramp(nt, rnd(nt, tex(nt, 'ShaderNodeTexVoronoi', pos, 1 / 19)), [(0, (0.3, 0.14, 0.09)), (0.28, (0.26, 0.25, 0.24)), (0.42, (0.4, 0.36, 0.29)), (0.56, (0.1, 0.15, 0.055)), (0.74, (0.33, 0.16, 0.1)), (0.86, (0.11, 0.11, 0.12)), (1, (0.5, 0.48, 0.44))])
    is_town = ramp(nt, tex(nt, 'ShaderNodeTexNoise', pos, 1 / 2400, Detail=3.0).outputs['Fac'], [(0.44, (0, 0, 0)), (0.5, (1, 1, 1))], False)
    is_wood = ramp(nt, tex(nt, 'ShaderNodeTexNoise', pos, 1 / 800, Detail=4.0, Distortion=0.6).outputs['Fac'], [(0.6, (0, 0, 0)), (0.64, (1, 1, 1))], False)
    far_land = mix(nt, is_wood, mix(nt, is_town, fields, town), (0.04, 0.075, 0.028, 1))
    xyz = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(pos, xyz.inputs[0])
    dx = calc(nt, 'SUBTRACT', calc(nt, 'ABSOLUTE', calc(nt, 'SUBTRACT', xyz.outputs['X'], DCX)), DHX); dy = calc(nt, 'SUBTRACT', calc(nt, 'ABSOLUTE', calc(nt, 'SUBTRACT', xyz.outputs['Y'], DCY)), DHY)
    edge = calc(nt, 'ADD', calc(nt, 'MAXIMUM', dx, dy), calc(nt, 'MULTIPLY', calc(nt, 'SUBTRACT', tex(nt, 'ShaderNodeTexNoise', pos, 1 / 500, Detail=2.0).outputs['Fac'], 0.5), 420))
    outside = ramp(nt, calc(nt, 'ADD', calc(nt, 'DIVIDE', edge, 360), 0.5), [(0, (0, 0, 0)), (1, (1, 1, 1))], False)
    return mottle(nt, pos, mix(nt, outside, (*MEADOW, 1), far_land)), pos
# the game's ground: its own look by the lap, turning into the land recipe by 520 m out
nt = gmat.node_tree; bsdf, old = g_bsdf, g_old; col, _ = land(nt)
fa = nt.nodes.new('ShaderNodeAttribute'); fa.attribute_name = 'far'
nt.links.new(mix(nt, fa.outputs['Fac'], old, col), bsdf.inputs['Base Color'])
# the plain beyond, out to 70 km (the horizon), a hand's width under the game's ground
def flat(color, rough=0.8, metal=0.0, name='m'):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m
def add(name, bm, *mats):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    for m in mats: me.materials.append(m)
    return o
bm = bmesh.new(); mid = bm.verts.new((DCX, DCY, -0.1)); rim = [bm.verts.new((DCX + math_c * 70000, DCY + math_s * 70000, -0.1)) for math_c, math_s in ((math.cos(a * math.tau / 96), math.sin(a * math.tau / 96)) for a in range(96))]
for i in range(96): bm.faces.new((mid, rim[i], rim[(i + 1) % 96]))
pm = flat(MEADOW, 0.95, 0, 'plain'); col, _ = land(pm.node_tree); pm.node_tree.links.new(col, pm.node_tree.nodes['Principled BSDF'].inputs['Base Color']); add('plain', bm, pm)

# ── what really stands round the circuit: how the land is used, buildings, water, roads ──
def tinted(name, rough=0.9, windows=False):
    """A material that takes each face's own colour (the 'col' layer), so one material serves every field or every house."""
    m = flat((0.5, 0.5, 0.5), rough, 0, name); nt = m.node_tree; b = nt.nodes['Principled BSDF']
    at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'col'; geo = nt.nodes.new('ShaderNodeNewGeometry')
    if not windows: nt.links.new(mottle(nt, geo.outputs['Position'], at.outputs['Color'], 0.82, 1.18), b.inputs['Base Color']); return m
    # rows of dark windows: a brick pattern laid along each wall (across = along the wall, up = height); the "mortar" is the wall
    cr = nt.nodes.new('ShaderNodeVectorMath'); cr.operation = 'CROSS_PRODUCT'; nt.links.new(geo.outputs['Normal'], cr.inputs[0]); cr.inputs[1].default_value = (0, 0, 1)
    dt = nt.nodes.new('ShaderNodeVectorMath'); dt.operation = 'DOT_PRODUCT'; nt.links.new(geo.outputs['Position'], dt.inputs[0]); nt.links.new(cr.outputs['Vector'], dt.inputs[1])
    xyz = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(geo.outputs['Position'], xyz.inputs[0]); uv = nt.nodes.new('ShaderNodeCombineXYZ'); nt.links.new(dt.outputs['Value'], uv.inputs['X']); nt.links.new(xyz.outputs['Z'], uv.inputs['Y'])
    br = nt.nodes.new('ShaderNodeTexBrick'); br.offset = 0.0; br.inputs['Color1'].default_value = br.inputs['Color2'].default_value = (0.035, 0.045, 0.06, 1)
    br.inputs['Scale'].default_value = 1.0; br.inputs['Mortar Size'].default_value = 0.62; br.inputs['Mortar Smooth'].default_value = 0.0; br.inputs['Brick Width'].default_value = 2.7; br.inputs['Row Height'].default_value = 3.1
    nt.links.new(uv.outputs['Vector'], br.inputs['Vector']); nt.links.new(at.outputs['Color'], br.inputs['Mortar']); nt.links.new(br.outputs['Color'], b.inputs['Base Color'])
    nt.links.new(calc(nt, 'ADD', calc(nt, 'MULTIPLY', br.outputs['Fac'], 0.65), 0.2), b.inputs['Roughness'])  # glass shines, wall does not
    return m
def paint(face, layer, c):
    for lp in face.loops: lp[layer] = (c[0], c[1], c[2], 1)
vary = lambda c, k=0.12: tuple(min(1, max(0, v * random.uniform(1 - k, 1 + k))) for v in c)
if real:
    clear = 60  # nothing from the map this near the lap: there the game has its own stands, pits and walls
    # how the land is used, as flat patches a few centimetres over the ground
    LAND = {'residential': (0.17, 0.17, 0.125), 'industrial': (0.21, 0.21, 0.2), 'commercial': (0.22, 0.21, 0.2), 'retail': (0.22, 0.21, 0.2), 'railway': (0.17, 0.15, 0.14), 'meadow': MEADOW, 'grass': MEADOW,
            'park': tuple(v * 0.93 for v in MEADOW), 'pitch': (MEADOW[0] * 0.8, MEADOW[1] * 1.12, MEADOW[2] * 0.9), 'golf_course': (MEADOW[0] * 0.9, MEADOW[1] * 1.1, MEADOW[2]), 'sports_centre': (0.15, 0.17, 0.11), 'cemetery': (0.14, 0.16, 0.11), 'orchard': (0.07, 0.12, 0.04)}
    FIELDS = [(0.10, 0.16, 0.05), (0.15, 0.19, 0.07), (0.22, 0.2, 0.09), (0.3, 0.25, 0.12), (0.19, 0.14, 0.09), (0.12, 0.18, 0.06)]
    bm = bmesh.new(); layer = bm.loops.layers.color.new('col'); patches = 0
    def patch(poly, c, lift):
        global patches
        if len(poly) < 3 or over_lap(poly) or min(lap_dist(q[0], q[1]) for q in poly) < 230: return  # the hills by the lap are the game's
        try: f = bm.faces.new([bm.verts.new((q[0], q[1], ground_z(q[0], q[1]) + lift)) for q in poly]); paint(f, layer, c); patches += 1
        except ValueError: pass
    for a in real.get('land', []): patch(ring_of(a['p']), vary(random.choice(FIELDS) if a['k'] == 'farmland' else LAND.get(a['k'], MEADOW), 0.07), 0.03 if a['k'] in ('residential', 'park') else 0.06)
    for ring in real['woods']: patch(ring_of(ring), (0.04, 0.075, 0.028), 0.09)
    add('land', bm, tinted('land'))
    # buildings: walls in the colours of a Lombard town, and a roof that slopes up from the eaves (tiles) or lies flat (sheds, blocks)
    WALLS = [(0.74, 0.66, 0.5), (0.8, 0.62, 0.4), (0.82, 0.8, 0.74), (0.76, 0.56, 0.44), (0.7, 0.68, 0.62), (0.84, 0.74, 0.52), (0.62, 0.56, 0.48)]
    TILES = [(0.36, 0.14, 0.075), (0.3, 0.12, 0.07), (0.42, 0.19, 0.1), (0.27, 0.13, 0.09)]; FLATS = [(0.3, 0.3, 0.31), (0.4, 0.39, 0.37), (0.22, 0.23, 0.25), (0.5, 0.5, 0.5), (0.34, 0.28, 0.25)]
    HOMES = ('house', 'detached', 'residential', 'apartments', 'yes', 'church', 'semidetached_house', 'terrace', 'farm', 'farm_auxiliary', 'chapel', 'school', 'hotel', 'civic', 'public')
    bm = bmesh.new(); layer = bm.loops.layers.color.new('col'); made = 0
    for b in real['buildings']:
        poly = ring_of(b['p'])
        if len(poly) < 3 or b['k'] in ('grandstand', 'stadium') and min(lap_dist(q[0], q[1]) for q in poly) < 200: continue
        if min(lap_dist(q[0], q[1]) for q in poly) < clear: continue
        n = len(poly); area = abs(sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))) / 2
        around = sum(math.hypot(poly[(i + 1) % n][0] - poly[i][0], poly[(i + 1) % n][1] - poly[i][1]) for i in range(n))
        if area < 6 or around <= 0: continue
        z = min(ground_z(q[0], q[1]) for q in poly); half = 2 * area / around  # half the building's narrow width, near enough
        h = b['h'] or (random.uniform(6, 10) if area < 400 else random.uniform(7, 13)); sloped = b['k'] in HOMES and half < 9 and h < 26
        lo = [bm.verts.new((q[0], q[1], z - 1.0)) for q in poly]; hi = [bm.verts.new((q[0], q[1], z + h)) for q in poly]; wc = vary(random.choice(WALLS), 0.08); rc = vary(random.choice(TILES if sloped else FLATS), 0.1)
        try:
            roof = bm.faces.new(hi); roof.material_index = 1
            if roof.normal.z < 0: roof.normal_flip()
            for i in range(n): f = bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i])); paint(f, layer, wc)
        except ValueError: continue  # a broken outline
        t = half * 0.78 if sloped else min(0.5, half * 0.3)
        got = bmesh.ops.inset_region(bm, faces=[roof], thickness=t, use_even_offset=True, use_boundary=True)
        for v in roof.verts: v.co.z += t * 0.6 if sloped else -0.45  # a tiled roof rises to its ridge; a flat one sits inside a low wall
        paint(roof, layer, rc)
        for f in got['faces']: f.material_index = 1; paint(f, layer, rc if sloped else wc)
        made += 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); add('town', bm, tinted('wall', 0.85, True), tinted('roof', 0.75))
    # water lying a little above the ground it is on; roads and railways as grey ribbons
    bm = bmesh.new(); ponds = 0
    for ring in real['water']:
        poly = ring_of(ring)
        if len(poly) < 3 or min(lap_dist(q[0], q[1]) for q in poly) < clear: continue
        zs = [ground_z(q[0], q[1]) for q in poly]
        try: bm.faces.new([bm.verts.new((q[0], q[1], max(zs) + 0.14)) for q in poly]); ponds += 1
        except ValueError: pass
    add('water', bm, flat((0.03, 0.06, 0.06), 0.08, 0, 'water'))
    bm = bmesh.new(); roads = 0
    for r in real['roads']:
        pts = [P2(q) for q in r['p']]; prev = None; rail = r['k'] == 'rail'
        for i, q in enumerate(pts):
            a = pts[max(i - 1, 0)]; c = pts[min(i + 1, len(pts) - 1)]; d = Vector((c[0] - a[0], c[1] - a[1], 0))
            if d.length < 0.01 or lap_dist(q[0], q[1]) < clear: prev = None; continue
            d.normalize(); n = Vector((-d.y, d.x, 0)) * r['w'] / 2; z = ground_z(q[0], q[1]) + 0.2
            cur = (bm.verts.new((q[0] + n.x, q[1] + n.y, z)), bm.verts.new((q[0] - n.x, q[1] - n.y, z)))
            if prev: f = bm.faces.new((prev[0], prev[1], cur[1], cur[0])); f.material_index = 1 if rail else 0
            prev = cur
        roads += 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); add('roads', bm, flat((0.115, 0.115, 0.12), 0.9, 0, 'road'), flat((0.16, 0.13, 0.11), 0.95, 0, 'rail'))
    say('REAL', made, 'buildings,', patches, 'patches of land,', ponds, 'waters,', roads, 'roads and railways')

# ── far hills and mountains to the north (the Alps stand behind Monza): three jagged screens, for the skyline only ──
if MOUNT:
    bm = bmesh.new(); layer = bm.loops.layers.color.new('col')
    for dist, top, seed, c in ((17000, 620, 3.3, (0.06, 0.09, 0.06)), (36000, 2300, 7.7, (0.1, 0.12, 0.13)), (62000, 3900, 12.1, (0.2, 0.22, 0.25))):
        prev = None
        for i in range(361):
            a = math.radians(-95 + 190 * i / 360); u = i / 360; lift = math.sin(math.pi * u) ** 0.6
            h = top * lift * (0.35 + 0.65 * abs(noise.noise(Vector((u * 9, seed, 0))) * 1.6 + 0.35 * noise.noise(Vector((u * 40, seed, 5))) + 0.12 * noise.noise(Vector((u * 150, seed, 9)))))
            cur = (bm.verts.new((DCX + math.sin(a) * dist, DCY + math.cos(a) * dist, -60)), bm.verts.new((DCX + math.sin(a) * dist, DCY + math.cos(a) * dist, max(h, 5))))
            if prev: f = bm.faces.new((prev[0], cur[0], cur[1], prev[1])); paint(f, layer, c)
            prev = cur
    add('mountains', bm, tinted('mountain', 1.0))

# ── haze: a layer of slightly misty air over the whole plain, so far things fade as they do in life ──
if HAZE > 0:
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=(170000, 170000, HAZE_TOP + 80), verts=bm.verts); bmesh.ops.translate(bm, vec=(DCX, DCY, (HAZE_TOP - 80) / 2), verts=bm.verts)
    hm = bpy.data.materials.new('haze'); hm.use_nodes = True; nt = hm.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); sc = nt.nodes.new('ShaderNodeVolumeScatter')
    sc.inputs['Color'].default_value = (0.82, 0.88, 1.0, 1); sc.inputs['Density'].default_value = HAZE; sc.inputs['Anisotropy'].default_value = 0.45; nt.links.new(sc.outputs['Volume'], out.inputs['Volume'])
    add('haze', bm, hm).visible_shadow = False

# ── light: a clear-horizon photographed sky (Poly Haven, CC0) turned so its sun sits where the game's sun is, and a sun lamp there ──
SKY = os.path.join(HERE, 'cache', 'sky_4k.hdr')
if not os.path.exists(SKY): SKY = os.path.join(AAA, 'public', 'assets', 'sky', 'sky_2k.hdr')
img = bpy.data.images.load(SKY); sw, sh = img.size; px = np.empty(sw * sh * 4, 'f'); img.pixels.foreach_get(px); lum = px.reshape(sh, sw, 4)[:, :, :3].sum(axis=2); del px
row, colm = np.unravel_index(int(np.argmax(lum)), lum.shape); del lum
sky_az, sky_el = (0.5 - (colm + 0.5) / sw) * math.tau, ((row + 0.5) / sh - 0.5) * math.pi
sd = G(meta['sun']).normalized(); want_az = math.atan2(sd.y, sd.x)
world = bpy.data.worlds.new('sky'); world.use_nodes = True; nt = world.node_tree; bg = nt.nodes['Background']
tex_e = nt.nodes.new('ShaderNodeTexEnvironment'); tex_e.image = img; tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, 0, sky_az - want_az)
cap = nt.nodes.new('ShaderNodeVectorMath'); cap.operation = 'MINIMUM'; cap.inputs[1].default_value = (40, 40, 40)  # the sun's disc is left to the lamp, which draws cleaner shadows
nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], tex_e.inputs['Vector']); nt.links.new(tex_e.outputs['Color'], cap.inputs[0]); nt.links.new(cap.outputs['Vector'], bg.inputs['Color'])
bg.inputs['Strength'].default_value = SKY_STR; scene.world = world
sdir = Vector((math.cos(want_az) * math.cos(sky_el), math.sin(want_az) * math.cos(sky_el), math.sin(sky_el)))
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); scene.collection.objects.link(sun)
sun.data.energy = SUN_STR; sun.data.angle = math.radians(0.9); sun.data.color = (1.0, 0.94, 0.85); sun.rotation_euler = sdir.to_track_quat('Z', 'Y').to_euler()
say('SKY', os.path.basename(SKY), 'sun', round(math.degrees(sky_el)), 'degrees up')
# the cars: the game lights them a little from inside so their shaded side is never black; real light needs none of that
for o in scene.objects:
    if o.type != 'MESH' or not is_car(o): continue
    for m in o.data.materials:
        b = m and m.node_tree and next((n for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled'), None)
        if b and not b.inputs['Emission Color'].links: b.inputs['Emission Strength'].default_value = 0.0

# ── the camera: from high over the whole lap, round and down, to just behind the cars on the grid ──
C = Vector((sum(p.x for p in line) / len(line), sum(p.y for p in line) / len(line), 0)); R = max((Vector((p.x, p.y, 0)) - C).length for p in line)
S = line[0]; f = (line[2] - line[0]); f.z = 0; f.normalize(); side = Vector((-f.y, f.x, 0))
base = S.z
away = (S - f * 400 - C); away.z = 0; th = math.atan2(away.y, away.x) - math.radians(105)
ring = lambda deg, r, h: C + Vector((math.cos(th + math.radians(deg)) * r, math.sin(th + math.radians(deg)) * r, base + h))
cams = [ring(0, R * 1.3, R * 0.62), ring(52, R * 1.08, R * 0.4), ring(104, R * 0.8, R * 0.2), S - f * 330 + Vector((0, 0, 58)), S - f * 110 + Vector((0, 0, 4.4))]  # the last two are over the road's middle, so the stands stay to the sides
looks = [C + Vector((0, 0, base)), C + Vector((0, 0, base)), C.lerp(S, 0.55) + Vector((0, 0, base * 0.45)), S - f * 20 + Vector((0, 0, 2)), S + f * 60 + Vector((0, 0, 2.5))]
def along(keys, t):  # a smooth curve through the key points, t from 0 to 1
    n = len(keys) - 1; u = min(max(t, 0), 1) * n; i = min(int(u), n - 1); u -= i
    p0, p1, p2, p3 = keys[max(i - 1, 0)], keys[i], keys[i + 1], keys[min(i + 2, n)]
    return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
cam.data.lens = 26; cam.data.clip_start = 0.5; cam.data.clip_end = 200000
aim = bpy.data.objects.new('aim', None); scene.collection.objects.link(aim)
tr = cam.constraints.new('TRACK_TO'); tr.target = aim; tr.track_axis = 'TRACK_NEGATIVE_Z'; tr.up_axis = 'UP_Y'
ease = lambda t: (lambda e: e * 0.85 + t * 0.15)(t * t * (3 - 2 * t))  # a gentle start, and a slow glide to the stop
if MOVING:
    # With the cars racing the film does not come to rest behind a grid: it drops onto the straight and runs along it at
    # about the cars' own speed, so the group it has caught stays in the picture as it pulls slowly away.
    cams[3:] = [S - f * 250 + Vector((0, 0, 34)), S - f * 85 + Vector((0, 0, 5.0))]; looks[3:] = [S - f * 60 + Vector((0, 0, 2)), S + f * 140 + Vector((0, 0, 1.5))]
    ease = lambda t: (lambda e: e * 0.45 + t * 0.55)(t * t * (3 - 2 * t))
def pose(t, frame=None):
    cam.location = along(cams, ease(t)); aim.location = along(looks, ease(t))
    if frame is not None: cam.keyframe_insert('location', frame=frame); aim.keyframe_insert('location', frame=frame)

# ── the cars in motion: where each one was in a real race in the game (export.mjs), played back ──
# The race file holds every car 60 times a second. The film's 8 seconds are laid over it so that the fourth car crosses
# the line RACE_AT seconds into the film (8.15, just after its end: that car and the one behind it come past the camera
# about a second before the end and are a few car lengths ahead of it at the last frame, the leaders further up the road).
# CARS=still leaves them parked on the grid.
RACE = os.path.join(OUT, CIRCUIT + '_race.json'); race = json.load(open(RACE)) if os.path.exists(RACE) and os.environ.get('CARS') != 'still' else None
car_at = None
if race:
    roots = {}
    for o in world_objs:
        if o.name.startswith('body'):
            r = o
            while r.parent: r = r.parent
            roots[r.name] = r
    roots = list(roots.values()); F = race['frames']; n = len(race['cars']); half = race['len'] / 2
    # which recorded car is which model: each was saved standing on the grid, where the recording starts it
    who = []
    for c in race['cars']:
        p = Vector((c['at'][0], -c['at'][1], 0)); who.append(min(roots, key=lambda r: (Vector((r.matrix_world.translation.x, r.matrix_world.translation.y, 0)) - p).length))
    crossed = sorted(next((k for k in range(1, len(F)) if F[k - 1][c * 8 + 7] - F[k][c * 8 + 7] > half), 10 ** 9) for c in range(n))  # the frame each car first crosses the line
    start = (crossed[min(3, n - 1)] / race['fps'] - env('RACE_AT', 8.15)) if crossed[min(3, n - 1)] < 10 ** 9 else 0.0
    from mathutils import Quaternion
    def car_at(sec):  # put every car where it was `sec` seconds into the film
        u = min(max((start + sec) * race['fps'], 0), len(F) - 1.001); k = int(u); u -= k; a, b = F[k], F[k + 1]
        for c, root in enumerate(who):
            i = c * 8; p = Vector(a[i:i + 3]).lerp(Vector(b[i:i + 3]), u)
            q = Quaternion((a[i + 6], a[i + 3], -a[i + 5], a[i + 4])).slerp(Quaternion((b[i + 6], b[i + 3], -b[i + 5], b[i + 4])), u)  # three.js (x, y, z, w), y up -> Blender (w, x, -z, y)
            root.rotation_mode = 'QUATERNION'; root.location = (p.x, -p.z, p.y); root.rotation_quaternion = q
    say('RACE', n, 'cars moving; the film starts', round(race['from'] + start, 1), 's into the race; models matched', len(set(r.name for r in who)), 'of', n)

# ── how it is drawn ──
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = W, H, 100
scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 95
if ENGINE == 'CYCLES':
    scene.render.engine = 'CYCLES'; cy = scene.cycles; cy.samples = SAMPLES; cy.use_denoising = True; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.03
    cy.max_bounces = 6; cy.transparent_max_bounces = 16; cy.sample_clamp_indirect = 8; cy.volume_bounces = 0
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
scene.view_settings.exposure = EXPO

tris = sum(len(m.polygons) for m in bpy.data.meshes); px = sum(i.size[0] * i.size[1] for i in bpy.data.images)
say('READY to draw:', len(bpy.data.meshes), 'meshes,', round(tris / 1e6, 2), 'M faces,', len(bpy.data.images), 'pictures,', round(px * 4 / 1048576), 'MB of picture if 8-bit')
if 'save' in args: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, CIRCUIT + '.blend'))
if MODE == 'stills':
    for n, t in enumerate([float(v) for v in os.environ['AT'].split(',')] if os.environ.get('AT') else [0.0, 0.3, 0.6, 0.85, 1.0]):
        pose(t)
        if car_at: car_at(t * SECONDS)  # the cars as they are at that moment of the film (the camera eases, the clock does not)
        scene.render.filepath = os.path.join(OUT, f'{CIRCUIT}_still_{n}.jpg'); bpy.ops.render.render(write_still=True); say('STILL', n)
else:
    frames = round(SECONDS * FPS); scene.render.fps = FPS; scene.frame_start, scene.frame_end = max(1, env('FIRST', 1)), min(frames, LAST or frames)
    for k in range(frames):
        pose(k / (frames - 1), k + 1)
        if car_at:
            car_at(k / FPS)
            for r in who: r.keyframe_insert('location', frame=k + 1); r.keyframe_insert('rotation_quaternion', frame=k + 1)
    scene.render.use_motion_blur = bool(BLUR); scene.render.motion_blur_shutter = 0.2 * FPS / 24  # the same blur in real time at any frame rate (a draft has half the frames)
    scene.render.use_overwrite = False  # run again after a stop and it carries on from the last finished frame
    scene.render.filepath = os.path.join(OUT, CIRCUIT + '_' + os.environ.get('FRAMES', 'frames'), 'f'); bpy.ops.render.render(animation=True)
print('DONE')
