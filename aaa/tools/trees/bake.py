"""Photographs one scanned tree for the game: two pictures from the side, a quarter turn apart, lit evenly from all
round (so the game's own sun and sky light it), on a clear background, with the tree's foot at the bottom middle.
    Blender -b -P bake.py -- <tree.gltf> <out dir> <name> [pixels] [one]
'one': the file holds several plants; only the tallest is photographed.
Writes <name>_0.png, <name>_1.png and <name>.json (how many metres wide and high the picture is). The picture is
always square in pixels and is stretched to the plant's own shape, so none of it is wasted."""
import bpy, sys, os, json, math
import numpy as np

src, out, name = sys.argv[sys.argv.index('--') + 1:][:3]
PX = int((sys.argv[sys.argv.index('--') + 1:] + ['512'])[3]); ONE = 'one' in sys.argv
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene
meshes = [o for o in scene.objects if o.type == 'MESH']
if ONE and len(meshes) > 1:
    tall = max(meshes, key=lambda o: max((o.matrix_world @ __import__('mathutils').Vector(c)).z for c in o.bound_box))
    for o in meshes:
        if o is not tall: bpy.data.objects.remove(o, do_unlink=True)
    meshes = [tall]

# where the tree stands and how big it is, from a sample of its points
pts = []
for o in meshes:
    n = len(o.data.vertices); co = np.empty(n * 3, 'f'); o.data.vertices.foreach_get('co', co)
    M = np.array(o.matrix_world); pts.append((co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3])[::max(1, n // 300000)])
P = np.concatenate(pts); z0, z1 = float(P[:, 2].min()), float(P[:, 2].max()); H = z1 - z0
foot = P[P[:, 2] < z0 + 0.04 * H]; cx, cy = float(np.median(foot[:, 0])), float(np.median(foot[:, 1]))
R = float(np.percentile(np.hypot(P[:, 0] - cx, P[:, 1] - cy), 99.7))
WM, HM = 2 * R * 1.05, H * 1.05  # the picture shows WM by HM metres; the foot is 2% up from its bottom edge
print('TREE', name, 'height %.2f m, reach %.2f m, picture %.2f x %.2f m, %d meshes, %d points sampled' % (H, R, WM, HM, len(meshes), len(P)))

scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 40; scene.cycles.use_denoising = True
scene.render.threads_mode = 'FIXED'; scene.render.threads = 4
scene.render.film_transparent = True; scene.render.resolution_x = scene.render.resolution_y = PX; scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA'; scene.view_settings.view_transform = 'Standard'
world = bpy.data.worlds.new('even'); world.use_nodes = True; world.node_tree.nodes['Background'].inputs[1].default_value = 1.0
world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); scene.world = world
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(WM, HM); cam.data.clip_end = 500
scene.render.pixel_aspect_x = max(1.0, WM / HM); scene.render.pixel_aspect_y = max(1.0, HM / WM)  # square in pixels, the plant's shape in metres
zc = z0 - 0.02 * HM + HM / 2

def spread(path):
    """Carry the colour of the tree's edge out into the clear part, so no dark rim shows where leaves end."""
    img = bpy.data.images.load(path); w, h = img.size; a = np.empty(w * h * 4, 'f'); img.pixels.foreach_get(a); a = a.reshape(h, w, 4)
    rgb, have = a[:, :, :3].copy(), a[:, :, 3] > 0.03
    for _ in range(24):
        acc = np.zeros_like(rgb); cnt = np.zeros(have.shape, 'f')
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            acc += np.roll(rgb * have[:, :, None], (dy, dx), (0, 1)); cnt += np.roll(have, (dy, dx), (0, 1))
        new = (~have) & (cnt > 0); rgb[new] = acc[new] / cnt[new][:, None]; have = have | new
    a[:, :, :3] = rgb; img.pixels.foreach_set(a.ravel()); img.filepath_raw = path; img.file_format = 'PNG'; img.save(); bpy.data.images.remove(img)

for view, (loc, rot) in enumerate([((cx, cy - 200, zc), (math.pi / 2, 0, 0)), ((cx + 200, cy, zc), (math.pi / 2, 0, math.pi / 2))]):
    cam.location = loc; cam.rotation_euler = rot
    scene.render.filepath = os.path.join(out, f'{name}_{view}.png'); bpy.ops.render.render(write_still=True); spread(scene.render.filepath)
json.dump({'name': name, 'w': round(WM, 3), 'h': round(HM, 3)}, open(os.path.join(out, name + '.json'), 'w'))
print('DONE', name)
