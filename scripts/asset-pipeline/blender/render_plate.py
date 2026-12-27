"""Render one studio plate: beauty per finish, a screen mask, and exact screen corners.

blender -b --factory-startup -P render_plate.py -- <repo> <work-dir> <plate> [--width 3200] [--samples 192] [--finish id] [--draft]

Beauty keeps the screens black and glossy, so reflections survive and a
screenshot can be added underneath them in linear light. The mask gives each
screen its own colour channel, with the same antialiasing as the beauty.
"""
import argparse
import json
import math
import os
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bezel_lib as bz  # noqa: E402
import realism  # noqa: E402
import studio  # noqa: E402
from plate_scenes import PLATES  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("repo")
ap.add_argument("work")
ap.add_argument("plate")
ap.add_argument("--width", type=int, default=3200)
ap.add_argument("--samples", type=int, default=72)
ap.add_argument("--finish", action="append")
ap.add_argument("--draft", action="store_true")
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])

spec = PLATES[a.plate]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
width = round(min(1, 1200 / spec.get("width", a.width)) * spec.get("width", a.width)) if a.draft else spec.get("width", a.width)
if a.draft and spec["aspect"] < 1:
    width = 700
height = round(width / spec["aspect"])
studio.setup_cycles(scene, width, height, samples=40 if a.draft else a.samples)


def place(root, d):
    """Tilt about the device's own base point, then turn, then move."""
    m = Matrix.Translation(Vector(d.get("at", (0, 0, 0))))
    m @= Matrix.Rotation(math.radians(d.get("turn", 0)), 4, "Z")
    m @= Matrix.Rotation(math.radians(d.get("pitch", 0)), 4, "X")
    m @= Matrix.Rotation(math.radians(d.get("roll", 0)), 4, "Y")
    root.matrix_world = m


def build(finish):
    for o in [o for o in bpy.data.objects if o.get("bz_device")]:
        bpy.data.objects.remove(o, do_unlink=True)
    out = []
    for i, d in enumerate(spec["devices"]):
        device = bz.load_device(a.repo, d["device"])
        # Tag materials so each finish and device keeps its own.
        root, corners, pose = bz.build(device, d.get("pose"), finish, bz.HIGH, tag=f"_{finish}_{i}")
        bz.fix_normals(root.children_recursive)
        screen = pose["screens"][0]
        for o in root.children_recursive:
            if o.name.startswith("screen_"):
                mat = bpy.data.materials.get(f"plate_screen_{i}") or bz.material(f"plate_screen_{i}", (0, 0, 0, 1), 0.0, 0.085)
                o.data.materials.clear()
                o.data.materials.append(mat)
                o["bz_channel"] = i
        for o in [root, *root.children_recursive]:
            o["bz_device"] = True
        if d.get("landscape"):
            # Quarter turn anticlockwise about the screen centre, then back onto the ground.
            h, w = pose["body"]["height"] * bz.MM, pose["body"]["width"] * bz.MM
            spin = Matrix.Translation(Vector((0, 0, w / 2))) @ Matrix.Rotation(-math.pi / 2, 4, "Y") @ Matrix.Translation(Vector((0, 0, 0)))
            pivot = bpy.data.objects.new("pivot", None)
            scene.collection.objects.link(pivot)
            pivot["bz_device"] = True
            root.parent = pivot
            root.matrix_local = spin
            place(pivot, d)
        else:
            if pose["body"]["kind"] in ("slab", "watch"):
                # Slabs are modelled about their centre; stand them on the ground.
                lift = Matrix.Translation(Vector((0, 0, root["bz_lift"])))
                pivot = bpy.data.objects.new("pivot", None)
                scene.collection.objects.link(pivot)
                pivot["bz_device"] = True
                root.parent = pivot
                root.matrix_local = lift
                place(pivot, d)
            else:
                place(root, d)
        out.append((d, device, pose, screen, corners, root))
    bpy.context.view_layer.update()
    for _, _, pose, _, _, root in out:
        if pose["body"]["kind"] == "watch":
            # A tilted watch rolls on its round strap; let it down until the strap touches the table.
            low = min((o.matrix_world @ v.co).z for o in root.children_recursive if o.type == "MESH" for v in o.data.vertices)
            root.parent.matrix_world = Matrix.Translation(Vector((0, 0, 0.0002 - low))) @ root.parent.matrix_world
    bpy.context.view_layer.update()
    return out


props = spec["stage"](scene) or []
cam = studio.camera(scene, spec["camera"]["focal"])
cam.location = spec["camera"]["at"]
studio.look_at(cam, spec["camera"]["look"])
cam.rotation_euler.rotate_axis("Z", math.radians(spec["camera"].get("roll", 0)))
cam.data.shift_x, cam.data.shift_y = spec["camera"].get("shift", (0, 0))

finishes = a.finish or spec["finishes"]
info = None
for finish in finishes:
    devices = build(finish)
    realism.enrich()
    if info is None:
        screens = []
        for i, (d, device, pose, screen, corners, root) in enumerate(devices):
            r = screen["rect"]
            turned = d.get("landscape", False)
            # Corner order follows the screenshot as people see it.
            def project(points):
                quad = []
                for p in points:
                    v = world_to_camera_view(scene, cam, root.matrix_world @ p)
                    quad.append([round(v.x * width, 3), round((1 - v.y) * height, 3)])
                return quad

            four = corners[screen["id"]]
            quad = project([four[k] for k in ((1, 2, 3, 0) if turned else (0, 1, 2, 3))])
            strips = corners.get(screen["id"] + ":strips")
            upright = r["h"] >= r["w"]
            screens.append({
                "slot": d["slot"], "device": device["id"], "deviceVersion": device["version"], "pose": pose["id"], "screen": screen["id"],
                "orientation": "landscape" if turned or not upright else "portrait",
                "channel": "rgb"[i], "quad": quad, "aspect": round(r["h"] / r["w"] if turned else r["w"] / r["h"], 5),
                **({"bend": {"axis": "x" if pose["body"]["crease"]["axis"] == "vertical" else "y", "strips": [{"to": round(to, 6), "quad": project(q)} for to, q in strips]}} if strips else {}),
            })
        info = {"id": a.plate, "version": spec.get("version", "1.0.0"), "finishes": spec["finishes"], "width": width, "height": height, "screens": screens,
                "camera": {"focalLength": spec["camera"]["focal"], "sensorWidth": 36, "note": spec["note"]},
                "engine": f"Blender {bpy.app.version_string} Cycles"}
    scene.render.filepath = os.path.join(a.work, f"{a.plate}-{finish}.png")
    bpy.ops.render.render(write_still=True)
    print("PLATE", a.plate, finish)

# Mask: screens glow in pure channel colours, everything else is black but still hides them.
world = studio.world(scene, 0.0)
scene.render.film_transparent = False
scene.view_settings.view_transform = "Raw"
scene.cycles.samples = 24 if a.draft else 64
scene.cycles.use_adaptive_sampling = False
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 0
scene.render.image_settings.color_depth = "8"
scene.render.image_settings.color_mode = "RGB"
scene.render.dither_intensity = 0


def flat(name, colour):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes
    n.clear()
    e = n.new("ShaderNodeEmission")
    e.inputs[0].default_value = (*colour, 1)
    o = n.new("ShaderNodeOutputMaterial")
    m.node_tree.links.new(e.outputs[0], o.inputs[0])
    return m


black = flat("mask_black", (0, 0, 0))
for o in bpy.data.objects:
    if o.type == "LIGHT":
        o.hide_render = True
    if o.type != "MESH":
        continue
    channel = o.get("bz_channel")
    o.is_shadow_catcher = False
    for s in range(len(o.data.materials)):
        o.data.materials[s] = black if channel is None else flat(f"mask_{channel}", tuple(1.0 if k == channel else 0.0 for k in range(3)))
scene.render.filepath = os.path.join(a.work, f"{a.plate}-mask.png")
bpy.ops.render.render(write_still=True)
with open(os.path.join(a.work, f"{a.plate}.json"), "w", encoding="utf8") as f:
    json.dump(info, f)
print("PLATE", a.plate, "done")
