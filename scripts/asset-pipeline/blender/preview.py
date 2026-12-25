"""Quick look at one device from several sides. blender -b -P preview.py -- <repo> <device> <out.png> [pose] [finish]"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bezel_lib as bz  # noqa: E402
import studio  # noqa: E402

repo, device_id, out, *rest = sys.argv[sys.argv.index("--") + 1 :]
bpy.ops.wm.read_factory_settings(use_empty=True)
device = bz.load_device(repo, device_id)
root, corners, pose = bz.build(device, rest[0] if rest else None, rest[1] if len(rest) > 1 else None)
bz.fix_normals(root.children_recursive)
scene = bpy.context.scene
studio.setup_cycles(scene, 1100, 760, samples=48)
scene.render.film_transparent = False
size = max(o.dimensions.length for o in root.children_recursive)
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in root.children_recursive for c in o.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)])
hi = Vector([max(p[i] for p in pts) for i in range(3)])
mid = (lo + hi) / 2
span = (hi - lo).length
studio.world(scene, 0.32)
studio.softbox("key", mid + Vector((-1.2, -1.6, 1.7)) * span, mid, 1.6 * span, 1.6 * span, 30)
studio.softbox("rim", mid + Vector((1.9, 0.6, 0.7)) * span, mid, 0.5 * span, 2.2 * span, 34)
studio.softbox("back", mid + Vector((0.4, 2.2, 1.0)) * span, mid, 1.6 * span, 1.0 * span, 20)
cam = studio.camera(scene, 70)
for i, (yaw, pitch, near) in enumerate([(-28, 14, 2.5), (150, 14, 2.5), (-60, 28, 1.3)]):
    a, p = math.radians(yaw), math.radians(pitch)
    cam.location = mid + Vector((math.sin(a) * math.cos(p), -math.cos(a) * math.cos(p), math.sin(p))) * span * near
    studio.look_at(cam, mid)
    scene.render.filepath = out.replace(".png", f"-{i}.png")
    bpy.ops.render.render(write_still=True)
