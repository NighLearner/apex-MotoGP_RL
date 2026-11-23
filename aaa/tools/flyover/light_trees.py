"""Makes a light copy of one scanned tree for the fly-over films.
The scans are 0.4 to 3.9 million triangles each (12.6 million for the seven), and loading them all took a Blender
past 18 GB. A film sees trees from the air, so each is thinned to about 350,000 triangles here, once, on its own,
and saved as cache/<name>/<name>_film.blend with its foot at the middle and one metre tall. build.py loads these.

    Blender -b -P light_trees.py -- <name> [triangles]        run it under guard.sh, one tree at a time
"""
import bpy, sys, os
import numpy as np
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index('--') + 1:]
NAME = args[0]; WANT = int(args[1]) if len(args) > 1 else 350000
CACHE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'trees', 'cache')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=os.path.join(CACHE, NAME, NAME + '.gltf'))
meshes = [o for o in scene.objects if o.type == 'MESH']
top = lambda o: max((o.matrix_world @ Vector(c)).z for c in o.bound_box)
keep = max(meshes, key=top)  # a file with several plants: the tallest
keep.data.transform(keep.matrix_world); keep.parent = None; keep.matrix_world = Matrix.Identity(4)
for o in list(scene.objects):
    if o is not keep: bpy.data.objects.remove(o, do_unlink=True)
n = len(keep.data.vertices); co = np.empty(n * 3, 'f'); keep.data.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
z0, z1 = co[:, 2].min(), co[:, 2].max(); foot = co[co[:, 2] < z0 + 0.04 * (z1 - z0)]
keep.data.transform(Matrix.Scale(1 / (z1 - z0), 4) @ Matrix.Translation((-float(np.median(foot[:, 0])), -float(np.median(foot[:, 1])), -float(z0))))
keep.name = 'tree_' + NAME
keep.data.calc_loop_triangles(); before = len(keep.data.loop_triangles)
if before > WANT:
    m = keep.modifiers.new('thin', 'DECIMATE'); m.ratio = WANT / before
    bpy.context.view_layer.objects.active = keep; keep.select_set(True); bpy.ops.object.modifier_apply(modifier=m.name)
keep.data.calc_loop_triangles(); after = len(keep.data.loop_triangles)
bpy.data.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(CACHE, NAME, NAME + '_film.blend'), compress=True)
print('LIGHT', NAME, before, 'to', after, 'triangles', flush=True)
