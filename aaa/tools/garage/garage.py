# The main menu's pit garage, built by code and rendered to still pictures the game draws behind its own car.
#   Blender -b -P garage.py -- <outDir> [plate|ref|pano|all]
# plate = the empty garage as the menu's camera sees it (the car is there only as its shadow on the floor)
# ref   = the same with a grey car, for lining the game's car up against
# pano  = the garage all round from where the car stands, for the paint's reflections and light
# Env: W, H (plate size), SAMPLES, CHEST, RACK (Tripo .glb props), CAR (.glb), CAM="x,y,z,tx,ty,tz,fov" in the game's own
# axes (x right, y up, z towards the camera's side; the car stands at 0,0,0), HEAD (car heading, degrees).
import bpy, sys, os, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]; MODE = argv[1] if len(argv) > 1 else 'plate'
E = os.environ.get
W, H, SAMPLES = int(E('W', 2880)), int(E('H', 1200)), int(E('SAMPLES', 96))
CAM = [float(v) for v in E('CAM', '-1.5,1.5,8.9,0.25,0.5,0,38').split(',')]
HEAD = float(E('HEAD', -34))
SKY = E('SKY', os.path.expanduser('~/Documents/repos/f1-teams/assets/polyhaven/sky_clear_4k.hdr'))

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6
# VIEW=game writes plain light values (the game's own film curve and glow are applied when it draws the picture)
if E('VIEW', 'game') == 'game': sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
else: sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
sc.view_settings.exposure = float(E('EV', 0.0))

# the game's axes to Blender's: game (x, y, z) is Blender (x, -z, y)
def G(x, y, z): return Vector((x, -z, y))

def mat(name, colour, rough=0.6, metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit: b.inputs['Emission Color'].default_value = (*colour, 1); b.inputs['Emission Strength'].default_value = emit
    return m

def box(name, lo, hi, m, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object; o.name = name
    o.scale = (hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); o.location = ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2)
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2
    o.data.materials.append(m); return o

def cyl(name, a, b, r, m, n=20):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=n, radius=r, depth=d.length, location=(a + b) / 2)
    o = bpy.context.object; o.name = name; o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); o.data.materials.append(m)
    bpy.ops.object.shade_smooth(); return o

# ---- materials
def floor_mat():
    m = bpy.data.materials.new('floor'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexCoord')
    n1 = nt.nodes.new('ShaderNodeTexNoise'); n1.inputs['Scale'].default_value = 0.35; n1.inputs['Detail'].default_value = 8; n1.inputs['Roughness'].default_value = 0.62
    n2 = nt.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 9; n2.inputs['Detail'].default_value = 6
    n3 = nt.nodes.new('ShaderNodeTexNoise'); n3.inputs['Scale'].default_value = 140; n3.inputs['Detail'].default_value = 3
    for n in (n1, n2, n3): nt.links.new(tc.outputs['Object'], n.inputs['Vector'])
    ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = 0.3; ramp.color_ramp.elements[0].color = (0.20, 0.205, 0.21, 1)
    ramp.color_ramp.elements[1].position = 0.75; ramp.color_ramp.elements[1].color = (0.36, 0.365, 0.37, 1)
    nt.links.new(n1.outputs['Fac'], ramp.inputs['Fac'])
    mix = nt.nodes.new('ShaderNodeMixRGB'); mix.blend_type = 'MULTIPLY'; mix.inputs['Fac'].default_value = 0.35
    nt.links.new(ramp.outputs['Color'], mix.inputs[1]); nt.links.new(n2.outputs['Color'], mix.inputs[2])
    # floor joints every 4 m
    br = nt.nodes.new('ShaderNodeTexBrick'); br.offset = 0; br.inputs['Scale'].default_value = 1; br.inputs['Mortar Size'].default_value = 0.004
    br.inputs['Brick Width'].default_value = 4; br.inputs['Row Height'].default_value = 4; br.inputs['Color1'].default_value = (1, 1, 1, 1); br.inputs['Color2'].default_value = (1, 1, 1, 1); br.inputs['Mortar'].default_value = (0.25, 0.25, 0.25, 1)
    nt.links.new(tc.outputs['Object'], br.inputs['Vector'])
    mj = nt.nodes.new('ShaderNodeMixRGB'); mj.blend_type = 'MULTIPLY'; mj.inputs['Fac'].default_value = 1
    nt.links.new(mix.outputs['Color'], mj.inputs[1]); nt.links.new(br.outputs['Color'], mj.inputs[2])
    nt.links.new(mj.outputs['Color'], b.inputs['Base Color'])
    rr = nt.nodes.new('ShaderNodeMapRange'); rr.inputs['To Min'].default_value = 0.16; rr.inputs['To Max'].default_value = 0.42
    nt.links.new(n2.outputs['Fac'], rr.inputs['Value']); nt.links.new(rr.outputs['Result'], b.inputs['Roughness'])
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.06; bump.inputs['Distance'].default_value = 0.01
    nt.links.new(n3.outputs['Fac'], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m

def block_mat(side=False):
    m = bpy.data.materials.new('block'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexCoord')
    br = nt.nodes.new('ShaderNodeTexBrick'); br.inputs['Scale'].default_value = 1; br.inputs['Mortar Size'].default_value = 0.008; br.inputs['Mortar Smooth'].default_value = 0.6
    br.inputs['Brick Width'].default_value = 0.44; br.inputs['Row Height'].default_value = 0.215
    br.inputs['Color1'].default_value = (0.74, 0.74, 0.72, 1); br.inputs['Color2'].default_value = (0.69, 0.69, 0.675, 1); br.inputs['Mortar'].default_value = (0.5, 0.5, 0.49, 1)
    mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (math.radians(90), 0, math.radians(90) if side else 0)
    nt.links.new(tc.outputs['Generated' if False else 'Object'], mp.inputs['Vector'])
    nt.links.new(mp.outputs['Vector'], br.inputs['Vector'])
    no = nt.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = 60; no.inputs['Detail'].default_value = 4
    nt.links.new(tc.outputs['Object'], no.inputs['Vector'])
    nt.links.new(br.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.62
    add = nt.nodes.new('ShaderNodeMath'); add.operation = 'ADD'
    sc2 = nt.nodes.new('ShaderNodeMath'); sc2.operation = 'MULTIPLY'; sc2.inputs[1].default_value = 0.25
    nt.links.new(no.outputs['Fac'], sc2.inputs[0]); nt.links.new(br.outputs['Fac'], add.inputs[0]); nt.links.new(sc2.outputs[0], add.inputs[1])
    inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; nt.links.new(add.outputs[0], inv.inputs[1])
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.5; bump.inputs['Distance'].default_value = 0.006
    nt.links.new(inv.outputs[0], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m

FLOOR, BLOCK, BLOCK_S = floor_mat(), block_mat(), block_mat(True)
NIGHT = E('MOOD', 'day') == 'night'  # MOOD=night: the menu's garage after dark (dark walls, a wet floor, hard lamps, a cool rim, red accents, haze)
if NIGHT:
    for m in (BLOCK, BLOCK_S):
        br = next(n for n in m.node_tree.nodes if n.type == 'TEX_BRICK')
        br.inputs['Color1'].default_value = (0.055, 0.06, 0.07, 1); br.inputs['Color2'].default_value = (0.045, 0.05, 0.058, 1); br.inputs['Mortar'].default_value = (0.03, 0.032, 0.036, 1)
    ft = FLOOR.node_tree
    ramp = next(n for n in ft.nodes if n.type == 'VALTORGB'); ramp.color_ramp.elements[0].color = (0.035, 0.037, 0.04, 1); ramp.color_ramp.elements[1].color = (0.07, 0.072, 0.078, 1)
    rr = next(n for n in ft.nodes if n.type == 'MAP_RANGE'); rr.inputs['To Min'].default_value = 0.14; rr.inputs['To Max'].default_value = 0.34
STEEL = mat('steel', (0.55, 0.56, 0.58), 0.35, 1); DARK = mat('dark', (0.035, 0.037, 0.04), 0.5); GREY = mat('grey', (0.3, 0.31, 0.32), 0.5)
WHITE = mat('white', (0.8, 0.8, 0.8), 0.5); DOOR = mat('door', (0.72, 0.73, 0.74), 0.38, 0.6); RED = mat('red', (0.55, 0.02, 0.02), 0.3)
YEL = mat('yellow', (0.9, 0.62, 0.02), 0.45); LAMP = mat('lamp', (1.0, 0.97, 0.92), 0.4, 0, float(E('LAMPS', 60))); RUBBER = mat('rubber', (0.02, 0.02, 0.022), 0.75)
ASPH = mat('asphalt', (0.105, 0.105, 0.11), 0.8); PIT = mat('pit', (0.33, 0.33, 0.335), 0.7); CONC = mat('conc', (0.52, 0.52, 0.5), 0.8); GRASS = mat('grass', (0.09, 0.2, 0.04), 0.9)
SEAT = mat('seat', (0.16, 0.2, 0.3), 0.6); CEIL = mat('ceil', (0.46, 0.46, 0.45), 0.7)
if NIGHT: CEIL = mat('ceil', (0.03, 0.032, 0.036), 0.7); LAMP.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = float(E('LAMPS', 1.2))

# ---- the room. Blender: x across, y out through the door (+), z up. The car stands at 0,0.
X0, X1, Y0, Y1, HT = -7.0, 7.0, -11.5, 7.0, 4.6
DX0, DX1, DH = -3.5, 3.9, 3.4
box('floor', (X0 - 1, Y0 - 1, -0.2), (X1 + 1, Y1 + 0.2, 0), FLOOR)
box('wall-back', (X0, Y0 - 0.3, 0), (X1, Y0, HT), BLOCK); box('wall-l', (X0 - 0.3, Y0, 0), (X0, Y1, HT), BLOCK_S); box('wall-r', (X1, Y0, 0), (X1 + 0.3, Y1, HT), BLOCK_S)
box('wall-fl', (X0, Y1, 0), (DX0, Y1 + 0.3, HT), BLOCK); box('wall-fr', (DX1, Y1, 0), (X1, Y1 + 0.3, HT), BLOCK); box('wall-ft', (DX0, Y1, DH), (DX1, Y1 + 0.3, HT), BLOCK)
box('ceiling', (X0, Y0, HT), (X1, Y1 + 0.3, HT + 0.3), CEIL)
for y in (-7.5, -4.0, -0.5, 3.0, 6.3): box('beam', (X0, y - 0.09, HT - 0.42), (X1, y + 0.09, HT), GREY)
# the roller door, rolled up: housing, the last slats hanging, guide rails
box('door-box', (DX0 - 0.2, Y1 - 0.62, DH + 0.02), (DX1 + 0.2, Y1 - 0.02, DH + 0.62), DOOR, 0.02)
for i in range(4): box('slat', (DX0, Y1 - 0.11 - i * 0.004, DH - 0.14 * (i + 1) + 0.01), (DX1, Y1 - 0.07, DH - 0.14 * i), DOOR, 0.008)
for x in (DX0 - 0.09, DX1 + 0.01): box('rail', (x, Y1 - 0.14, 0), (x + 0.08, Y1 - 0.04, DH), STEEL)
# strip lights, cable tray, conduit
for y in (-6.0, -2.2, 1.6, 5.0):
    for x in (-4.2, 0.2, 4.6):
        box('lamp-body', (x - 0.78, y - 0.1, HT - 0.52), (x + 0.78, y + 0.1, HT - 0.45), WHITE); box('lamp', (x - 0.74, y - 0.07, HT - 0.545), (x + 0.74, y + 0.07, HT - 0.52), LAMP)
box('tray', (X0 + 0.5, Y0, HT - 0.75), (X0 + 0.85, Y1, HT - 0.7), STEEL)
cyl('conduit', (X0 + 0.04, Y0, 2.6), (X0 + 0.04, Y1, 2.6), 0.022, STEEL); cyl('conduit', (X1 - 0.04, Y0, 2.75), (X1 - 0.04, Y1, 2.75), 0.022, STEEL)
for y in (-5.5, -1.0, 3.6):
    box('socket', (X0, y, 1.15), (X0 + 0.1, y + 0.34, 1.6), GREY, 0.01); cyl('drop', (X0 + 0.04, y + 0.17, 1.6), (X0 + 0.04, y + 0.17, 2.6), 0.018, STEEL)
    box('socket', (X1 - 0.1, y + 1.2, 1.2), (X1, y + 1.5, 1.55), GREY, 0.01)
# fire points, air bottles, a hose reel
for (x, y) in ((X0 + 0.16, 5.4), (X1 - 0.16, -2.6)):
    cyl('ext', (x, y, 0.72), (x, y, 1.28), 0.075, RED); cyl('ext-top', (x, y, 1.28), (x, y, 1.36), 0.03, DARK)
for i in range(3): cyl('bottle', (X0 + 0.34 + i * 0.26, 6.55, 0), (X0 + 0.34 + i * 0.26, 6.55, 1.45), 0.115, GREY); cyl('bottle-n', (X0 + 0.34 + i * 0.26, 6.55, 1.45), (X0 + 0.34 + i * 0.26, 6.55, 1.6), 0.03, STEEL)
cyl('reel', (X0 + 0.05, 2.2, 2.15), (X0 + 0.3, 2.2, 2.15), 0.24, YEL, 32); cyl('hose', (X0 + 0.2, 2.2, 1.92), (X0 + 0.2, 2.2, 1.2), 0.014, DARK)
# floor marks: the bay's edge lines and the door's hazard strip
for x in (-3.0, 3.0): box('bay', (x - 0.05, -6, 0), (x + 0.05, Y1, 0.002), YEL)
box('sill', (DX0, Y1 - 0.02, 0), (DX1, Y1 + 0.32, 0.004), YEL)
PANEL = mat('panel', (0.045, 0.048, 0.055), 0.35); TRIM = mat('trim', (0.86, 0.6, 0.02), 0.4)
for (xa, xb, y) in ((X0 + 0.02, DX0 - 0.25, Y1 - 0.06), (DX1 + 0.25, X1 - 0.02, Y1 - 0.06)):
    box('panel', (xa, y - 0.04, 0.02), (xb, y, 2.5), PANEL, 0.004); box('panel-trim', (xa, y - 0.05, 2.5), (xb, y, 2.58), TRIM)
box('panel-r', (X1 - 0.06, -8, 0.02), (X1 - 0.02, Y1 - 0.1, 2.5), PANEL); box('panel-r-trim', (X1 - 0.07, -8, 2.5), (X1 - 0.02, Y1 - 0.1, 2.58), TRIM)
box('panel-l', (X0 + 0.02, -8, 0.02), (X0 + 0.06, Y1 - 0.1, 2.5), PANEL); box('panel-l-trim', (X0 + 0.02, -8, 2.5), (X0 + 0.07, Y1 - 0.1, 2.58), TRIM)
SCREEN = mat('screen', (0.02, 0.07, 0.16), 0.2, 0, 1.2)
for (x, y) in ((4.6, 6.75), (-6.0, 6.75)):
    box('tv', (x - 0.62, y - 0.05, 1.55), (x + 0.62, y, 2.28), DARK, 0.01); box('tv-pic', (x - 0.58, y - 0.056, 1.59), (x + 0.58, y - 0.05, 2.24), SCREEN)
if not NIGHT: box('mat', (-1.5, -2.6, 0), (1.9, 3.0, 0.006), mat('matt', (0.06, 0.06, 0.065), 0.75))
# a pit trolley and a stack of wheels in tyre blankets, built plainly (the Tripo props do the detailed work)
box('cart', (-6.4, -3.6, 0.16), (-5.5, -2.0, 0.95), DARK, 0.03); box('cart-top', (-6.42, -3.62, 0.95), (-5.48, -1.98, 0.99), STEEL, 0.01)
for (x, y) in ((-6.3, -3.5), (-5.6, -3.5), (-6.3, -2.1), (-5.6, -2.1)): cyl('castor', (x - 0.03, y, 0.08), (x + 0.03, y, 0.08), 0.08, RUBBER)

# ---- outside: pit lane, pit wall and fence, track, grass, a grandstand
box('pitlane', (-90, Y1 + 0.2, -0.2), (90, 21, 0), PIT)
box('line-w', (-90, 9.4, 0), (90, 9.55, 0.003), WHITE); box('line-w2', (-90, 19.2, 0), (90, 19.35, 0.003), WHITE)
box('pitwall', (-90, 21, 0), (90, 21.35, 1.05), CONC)
for x in range(-88, 90, 4): cyl('post', (x, 21.18, 1.05), (x, 21.18, 3.6), 0.045, STEEL, 8)
for z in (1.6, 2.2, 2.8, 3.4): cyl('wire', (-90, 21.18, z), (90, 21.18, z), 0.012, STEEL, 6)
box('track', (-140, 21.35, -0.2), (140, 36, -0.02), ASPH); box('verge', (-140, 36, -0.2), (140, 46, 0), GRASS); box('wall2', (-140, 38.4, 0), (140, 38.7, 1.1), CONC)
import random; random.seed(4)
for x0 in (-64, -18, 28):
    for r in range(9):
        box('stand', (x0, 52 + r * 0.85, 0), (x0 + 40, 52.85 + r * 0.85, 1.2 + r * 0.45), CONC)
        for i in range(40): box('seat', (x0 + i + 0.12, 52.1 + r * 0.85, 1.2 + r * 0.45), (x0 + i + 0.88, 52.55 + r * 0.85, 1.55 + r * 0.45), random.choice((SEAT, SEAT, SEAT, GREY, RED, WHITE)))
    box('stand-roof', (x0 - 1, 51, 7.4), (x0 + 41, 61, 7.65), WHITE)
    for x in range(x0, x0 + 41, 10): cyl('roof-post', (x, 60.4, 0), (x, 60.4, 7.4), 0.16, STEEL, 12)
box('far', (-400, 61, -0.3), (400, 400, 0), GRASS)
# a start-lights gantry style board on the pit wall, and a wall of advert boards with no words
for x in range(-60, 61, 12): box('board', (x - 5.6, 38.75, 0.1), (x + 5.6, 38.85, 1.05), random.choice((RED, WHITE, YEL, SEAT)))

# ---- props
def prop(path, name, height, loc, rot):
    if not path or not os.path.exists(path): return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    root = bpy.data.objects.new(name, None); sc.collection.objects.link(root)
    for o in new:
        if o.parent is None: o.parent = root
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in new if o.type == 'MESH' for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))); hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    k = height / (hi.z - lo.z); root.scale = (k, k, k); root.rotation_euler = (0, 0, math.radians(rot))
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in new if o.type == 'MESH' for c in o.bound_box]
    cx = (min(p.x for p in pts) + max(p.x for p in pts)) / 2; cy = (min(p.y for p in pts) + max(p.y for p in pts)) / 2; z0 = min(p.z for p in pts)
    root.location = (loc[0] - cx, loc[1] - cy, -z0)
    for o in new:
        if o.type == 'MESH':
            for p in o.data.polygons: p.use_smooth = True
    return root

prop(E('CHEST'), 'chest', 1.08, (-5.2, 6.3), float(E('CHEST_R', 0)))
prop(E('CHEST'), 'chest2', 1.08, (-6.45, 2.4), float(E('CHEST_R', 0)) - 90)
prop(E('RACK'), 'rack', 1.75, (5.6, 6.1), float(E('RACK_R', 0)))
prop(E('RACK'), 'rack2', 1.75, (6.25, 2.2), float(E('RACK_R', 0)) - 90)
prop(E('RACK'), 'rack3', 1.75, (6.25, -1.4), float(E('RACK_R', 0)) - 90)

# ---- the car: a plain grey one, for its shadow on the floor and for lining the game up
car = None
if E('CAR') and os.path.exists(E('CAR')):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=E('CAR')); new = [o for o in bpy.data.objects if o not in before]
    car = bpy.data.objects.new('car', None); sc.collection.objects.link(car)
    shade = mat('car-grey', (0.11, 0.11, 0.12), 0.55)
    for o in new:
        if o.parent is None: o.parent = car
        if o.type == 'MESH':
            o.data.materials.clear(); o.data.materials.append(shade)
            if MODE != 'ref': o.visible_camera = False; o.visible_glossy = False
    car.rotation_euler = (0, 0, math.radians(HEAD)); car.scale = (float(E('CAR_K', 1)),) * 3

# ---- light: a clear sky, and a sun that comes in through the door
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree
env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(SKY)
mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, 0, math.radians(float(E('SKY_R', 0)))); tc = nt.nodes.new('ShaderNodeTexCoord')
nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], env.inputs['Vector']); nt.links.new(env.outputs['Color'], nt.nodes['Background'].inputs['Color'])
nt.nodes['Background'].inputs['Strength'].default_value = float(E('SKY_K', 0.55))
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = float(E('SUN', 7.5)); sun.angle = math.radians(1.2); sun.color = (1, 0.96, 0.9)
so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so)
az, el = math.radians(float(E('SUN_AZ', -24))), math.radians(float(E('SUN_EL', 27)))   # az: from straight out of the door, towards +x
d = Vector((math.sin(az) * math.cos(el), math.cos(el) * math.cos(az), math.sin(el))); so.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()

if NIGHT:
    env.image = bpy.data.images.load(E('NIGHT_SKY', os.path.expanduser('~/Documents/repos/f1-teams/assets/polyhaven/modern_buildings_night_4k.hdr')))
    nt.nodes['Background'].inputs['Strength'].default_value = float(E('SKY_K', 0.12)); sun.energy = 0
    def lamp(name, kind, at, to, colour, energy, size=1.0, spot=0):
        L = bpy.data.lights.new(name, kind); L.energy = energy; L.color = colour
        if kind == 'AREA': L.shape = 'RECTANGLE'; L.size, L.size_y = size, size * 0.35
        if kind == 'SPOT': L.spot_size = math.radians(spot); L.spot_blend = 0.55; L.shadow_soft_size = 0.25
        o = bpy.data.objects.new(name, L); sc.collection.objects.link(o); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); return o
    lamp('key', 'SPOT', (0.3, 0.6, HT - 0.35), (0, 0, 0), (1.0, 0.93, 0.84), float(E('KEY', 2200)), spot=58)          # one hard lamp straight over the car
    lamp('rim', 'AREA', (-3.5, -8.5, 2.6), (0, 0, 0.5), (0.42, 0.64, 1.0), float(E('RIM', 1400)), 5.0)                 # cool light from the back of the garage
    lamp('pitlane', 'AREA', (0.5, 15, 7), (0, 2, 0.4), (0.78, 0.86, 1.0), float(E('FLOOD', 450)), 9.0)               # the pit lane's floodlights, through the door
    LED = mat('led', (1.0, 0.07, 0.1), 0.4, 0, float(E('LED', 14)))                                                    # red strips along the walls
    for z in (0.12, HT - 0.9):  # along both side walls, and round the door (the walls the camera sees)
        box('led-l', (X0 + 0.07, Y0, z), (X0 + 0.1, Y1 - 0.12, z + 0.035), LED); box('led-r', (X1 - 0.1, Y0, z), (X1 - 0.07, Y1 - 0.12, z + 0.035), LED)
    box('led-door-l', (DX0 - 0.32, Y1 - 0.08, 0), (DX0 - 0.28, Y1 - 0.04, DH), LED); box('led-door-r', (DX1 + 0.28, Y1 - 0.08, 0), (DX1 + 0.32, Y1 - 0.04, DH), LED)
    box('led-door-t', (DX0 - 0.32, Y1 - 0.08, DH + 0.66), (DX1 + 0.32, Y1 - 0.04, DH + 0.7), LED)
    haze = bpy.data.materials.new('haze'); haze.use_nodes = True; hn = haze.node_tree; hn.nodes.remove(hn.nodes['Principled BSDF'])
    pv = hn.nodes.new('ShaderNodeVolumePrincipled'); pv.inputs['Density'].default_value = float(E('HAZE', 0.006)); pv.inputs['Anisotropy'].default_value = 0.35
    hn.links.new(pv.outputs['Volume'], hn.nodes['Material Output'].inputs['Volume'])
    box('haze', (X0 + 0.05, Y0 + 0.05, 0.01), (X1 - 0.05, Y1 - 0.05, HT - 0.01), haze)

# ---- cameras
cam = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co)
if MODE == 'pano':
    cam.type = 'PANO'; cam.panorama_type = 'EQUIRECTANGULAR'; co.location = (0, 0, float(E('PANO_Z', 0.9))); co.rotation_euler = (math.radians(90), 0, 0)
    sc.render.resolution_x, sc.render.resolution_y = int(E('PW', 2048)), int(E('PW', 2048)) // 2
    if car: car.hide_render = True
    sc.render.image_settings.file_format = 'HDR'; out = os.path.join(OUT, 'garage_pano.hdr'); sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
else:
    p, t = G(*CAM[0:3]), G(*CAM[3:6]); co.location = p; co.rotation_euler = (t - p).to_track_quat('-Z', 'Y').to_euler()
    cam.sensor_fit = 'VERTICAL'; cam.sensor_height = 24; cam.lens = 12 / math.tan(math.radians(CAM[6]) / 2)
    cam.dof.use_dof = MODE == 'plate' and E('DOF', '1') == '1'; cam.dof.focus_distance = (p - Vector((0, 0, 0.5))).length; cam.dof.aperture_fstop = float(E('FSTOP', 5.6))
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.render.image_settings.file_format = 'PNG'; out = os.path.join(OUT, 'garage_%s.png' % MODE)
sc.camera = co; sc.render.filepath = out
if E('SAVE'): bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'garage.blend'))
bpy.ops.render.render(write_still=True)
print('WROTE', out)
