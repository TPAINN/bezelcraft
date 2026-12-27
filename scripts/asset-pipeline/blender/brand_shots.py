"""Photographs of the models for the README and the social preview.

blender -b --factory-startup -P brand_shots.py -- <repo> <out-dir> <shot> [--draft]

The logo is a real object here, milled from aluminium, and the devices stand on their own or lean on it.
"""
import argparse
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bezel_lib as bz  # noqa: E402
import realism  # noqa: E402
import studio  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
BLUE = "#2b3a9b"


def set_view(scene):
    for name in ("Khronos PBR Neutral", "AgX", "Standard"):
        try:
            scene.view_settings.view_transform = name
            return
        except TypeError:
            continue


def sweep(colour, front=-3.0, back=0.9, height=3.0, bend=0.5, width=8.0, rough=0.55):
    """A seamless paper backdrop: table, a wide bend and a wall in one piece."""
    m = bz.Mesh("sweep")
    mat = bz.material("sweep" + colour, bz.srgb(colour), 0.0, rough, specular=0.3)
    side = [(front, 0.0), (back, 0.0)]
    side += [(back + bend * math.sin(t), bend * (1 - math.cos(t))) for t in (math.pi / 2 * i / 24 for i in range(1, 25))]
    side += [(back + bend, height)]
    prev = None
    for y, z in side:
        cur = m.add([(-width * 500, y * 1000, z * 1000), (width * 500, y * 1000, z * 1000)])
        if prev:
            m.face((prev[0], prev[1], cur[1], cur[0]), mat)
        prev = cur
    o = m.build()
    for f in o.data.polygons:
        f.use_smooth = True
    return o


def arc(cx, cy, r, start, n=20):
    return [(cx + r * math.cos(math.radians(start + 90 * i / n)), cy + r * math.sin(math.radians(start + 90 * i / n))) for i in range(n + 1)]


def logo(height, depth, at, turn=0, colour="#d3d5da", rough=0.24):
    """The mark from media/brand/logo.svg as one milled block, standing on its lower edge."""
    outer = arc(10, 4.5, 2.5, -90) + [(12.5, 10)] + arc(21, 17, 7, -90) + arc(21, 23, 7, 0) + arc(12, 23, 7, 90) + arc(7.5, 4.5, 2.5, 180)
    inner = arc(12, 17, 2.5, 180) + arc(21, 17, 2.5, -90) + arc(21, 23, 2.5, 0) + arc(12, 23, 2.5, 90)
    k = height / 28
    bevel = min(0.0016, depth * 0.06)
    curve = bpy.data.curves.new("logo", "CURVE")
    curve.dimensions, curve.fill_mode = "2D", "BOTH"
    curve.extrude, curve.bevel_depth, curve.bevel_resolution, curve.offset = depth / 2 - bevel, bevel, 6, -bevel
    for ring in (outer, inner):
        s = curve.splines.new("POLY")
        s.points.add(len(ring) - 1)
        for p, (x, y) in zip(s.points, ring):
            p.co = ((x - 16.5) * k, (30 - y) * k, 0, 1)
        s.use_cyclic_u = True
    mat = bz.material("BZ_Body_logo" + colour, bz.srgb(colour), 1.0, rough)
    curve.materials.append(mat)
    o = bpy.data.objects.new("logo", curve)
    bpy.context.scene.collection.objects.link(o)
    o.matrix_world = Matrix.Translation(Vector(at)) @ Matrix.Rotation(math.radians(turn), 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")
    return o


def lit_screen(o, picture, glow):
    mat = bpy.data.materials.new("lit_" + os.path.basename(picture))
    mat.use_nodes = True
    n, link = mat.node_tree.nodes, mat.node_tree.links
    p = n["Principled BSDF"]
    p.inputs["Base Color"].default_value = (0, 0, 0, 1)
    p.inputs["Roughness"].default_value = 0.05
    t = n.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(picture)
    link.new(t.outputs["Color"], p.inputs["Emission Color"])
    p.inputs["Emission Strength"].default_value = glow
    o.data.materials.clear()
    o.data.materials.append(mat)


def put(device_id, finish, at=(0, 0, 0), turn=0, pitch=0, roll=0, pose=None, shot=None, glow=1.0, flat=False):
    """Stand a device on the table. `flat` lays it down with the screen up, or the back up when `flat` is "back"."""
    device = bz.load_device(REPO, device_id)
    root, _, used = bz.build(device, pose, finish, bz.HIGH, tag=f"_{device_id}_{finish}")
    bz.fix_normals(root.children_recursive)
    for o in root.children_recursive:
        if o.name.startswith("screen_") and shot:
            lit_screen(o, os.path.join(REPO, "examples", "screens", shot + ".png"), glow)
    pivot = bpy.data.objects.new("pivot", None)
    bpy.context.scene.collection.objects.link(pivot)
    root.parent = pivot
    if used["body"]["kind"] in ("slab", "watch"):
        root.matrix_local = Matrix.Translation(Vector((0, 0, root["bz_lift"])))
    turned = Matrix.Rotation(math.radians(turn), 4, "Z") @ Matrix.Rotation(math.radians(pitch), 4, "X") @ Matrix.Rotation(math.radians(roll), 4, "Y")
    if flat:
        turned = turned @ Matrix.Rotation(math.radians(-90 if flat != "back" else 90), 4, "X")
    pivot.matrix_world = turned
    bpy.context.view_layer.update()
    # Let it down until it touches the table.
    low = min((o.matrix_world @ v.co).z for o in root.children_recursive if o.type == "MESH" for v in o.data.vertices)
    pivot.matrix_world = Matrix.Translation(Vector(at) + Vector((0, 0, 0.00005 - low))) @ turned
    bpy.context.view_layer.update()
    return pivot


def shoot(scene, focal, at, look, focus=None, stop=None, roll=0, shift=(0, 0)):
    cam = studio.camera(scene, focal)
    cam.location = at
    studio.look_at(cam, look)
    cam.rotation_euler.rotate_axis("Z", math.radians(roll))
    cam.data.shift_x, cam.data.shift_y = shift
    if stop:
        cam.data.dof.use_dof = True
        cam.data.dof.aperture_fstop = stop
        cam.data.dof.aperture_blades = 0
        forward = (Vector(look) - Vector(at)).normalized()
        cam.data.dof.focus_distance = (Vector(focus or look) - Vector(at)).dot(forward)


def card(at, look, w, h, strength, colour=(1, 1, 1)):
    """A lit white card that only shows as a reflection in metal and glass."""
    o = studio.softbox("card", at, look, w, h, strength, colour)
    o.visible_diffuse = False
    return o


PAPER, ANODISED = "#f1f0ec", "#3f50b4"


def daylight(target, key=26, fill=0.55, scale=1.0, warm=(1.0, 0.95, 0.9), cards=True):
    """One large window from the upper left, a thin warm strip from the right, and cards for the metal."""
    t = Vector(target)
    at = lambda *v: t + Vector(v) * scale  # noqa: E731
    studio.world(bpy.context.scene, fill, (0.93, 0.95, 1.0))
    studio.softbox("key", at(-1.05, -0.1, 1.0), t, 0.5 * scale, 0.45 * scale, key)
    studio.softbox("side", at(1.15, -0.2, 0.5), t, 0.16 * scale, 1.1 * scale, key * 0.55, warm)
    # The paper behind a small object is far from its lights, so it gets its own.
    studio.softbox("wall", (0.0, 0.3, 1.5), (0.0, 1.3, 0.3), 1.8, 0.3, 24)
    if not cards:
        return
    card(at(-0.75, -1.6, 0.65), t, 0.4 * scale, 1.3 * scale, 7)
    card(at(0.95, -1.7, 0.25), t, 0.22 * scale, 1.2 * scale, 6)


def find(pivot, material, size=None):
    """Middle of the parts made of one material, in the world."""
    pts = []
    for o in pivot.children_recursive:
        if o.type != "MESH":
            continue
        slots = [i for i, m in enumerate(o.data.materials) if m and m.name.startswith(material)]
        pts += [o.matrix_world @ f.center for f in o.data.polygons if f.material_index in slots]
    return sum(pts, Vector()) / len(pts)


def close_up(scene, target, yaw, pitch, far, focal=100, stop=16, look=(0, 0, 0), roll=0):
    """Look at a part from a direction: `yaw` from the front to the right, `pitch` above the table, both in degrees."""
    y, p = math.radians(yaw), math.radians(pitch)
    at = target + Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p))) * far
    shoot(scene, focal, at, target + Vector(look), focus=target, stop=stop, roll=roll)


def hero(scene):
    sweep(PAPER)
    daylight((0, 0, 0.08), key=30, fill=0.7)
    logo(0.25, 0.055, (0.0, 0.03, 0), turn=-11, colour=ANODISED, rough=0.24)
    put("laptop-thin", "silver", (-0.272, 0.08, 0), turn=18, shot="laptop-thin-crate")
    phone = put("phone-max", "orange", (0.126, -0.062, 0), turn=180 - 17, pitch=15)
    put("phone-fold", "graphite", (0.312, 0.06, 0), turn=-18, pose="book", shot="phone-fold-book")
    put("watch-round", "silver", (0.218, -0.12, 0), turn=-22, pitch=-12, shot="watch-round")
    put("phone-flip", "silver", (-0.082, -0.125, 0), turn=16, pose="half", shot="phone-flip-half")
    glint(phone, (0.0, -2.0, 0.38))
    shoot(scene, 85, (0.0, -2.0, 0.38), (-0.026, 0, 0.1), focus=(0.1, -0.05, 0.1), stop=11)


def glint(phone, eye):
    """A small lamp just beside the mirror angle: the flat cover glass stays black and every front lens gets a bright point."""
    bpy.context.view_layer.update()
    at = find(phone, "BZ_Lens")
    out = (phone.matrix_world.to_3x3() @ Vector((0, 1, 0))).normalized()
    to_eye = (Vector(eye) - at).normalized()
    out = out if out.dot(to_eye) > 0 else -out
    mirror = (2 * out.dot(to_eye) * out - to_eye).normalized()
    up = mirror.cross(Vector((0, 0, 1))).normalized().cross(mirror)
    return studio.softbox("glint", at + (mirror + up * 0.12).normalized() * 0.8, at, 0.034, 0.034, 520)


def lens_light(at):
    """Light for cameras that face the viewer: soft on the metal, with something bright for every lens to mirror."""
    # This close, the glass may show more of the room.
    next(n for n in bz.cover_glass().node_tree.nodes if n.type == "FRESNEL").inputs["IOR"].default_value = 1.38
    studio.world(bpy.context.scene, 0.5, (0.92, 0.95, 1.0))
    studio.softbox("wall", (0.0, 0.2, 0.9), (0.1, 1.2, 0.35), 1.2, 0.3, 16)
    key = studio.softbox("key", (-0.5, -0.42, 0.45), at, 0.34, 0.4, 30)
    studio.softbox("rim", (0.42, 0.24, 0.32), at, 0.12, 0.6, 60, (1.0, 0.93, 0.86))
    strip = studio.softbox("strip", (0.3, -0.5, 0.2), at, 0.05, 0.5, 30)
    # Two small lamps beside the camera reach into the barrels and leave a bright point on every element.
    studio.softbox("lamp", (-0.05, -0.55, 0.3), at, 0.035, 0.035, 420)
    studio.softbox("lamp2", (0.12, -0.6, 0.02), at, 0.02, 0.12, 120, (0.8, 0.88, 1.0))
    card((-0.1, -0.9, 0.55), at, 0.9, 0.35, 5)
    # The glass turns past two tall windows, so a bright edge runs over every lens.
    for x, w, bright in ((-1.05, 0.3, 5.5), (-0.42, 0.08, 10)):
        card((at.x + x, at.y - 0.7, at.z + 0.12), at, w, 0.8, bright)
    return key, strip


def camera(scene):
    # White paper would throw so much light back that the orange turns pale.
    sweep(BLUE, rough=0.7)
    phone = put("phone-max", "orange", (0, 0, 0), turn=180)
    phone.matrix_world = Matrix.Rotation(math.radians(-18), 4, "Z") @ Matrix.Rotation(math.radians(-7), 4, "X") @ phone.matrix_world
    bpy.context.view_layer.update()
    at = find(phone, "BZ_Lens")
    lens_light(at)
    close_up(scene, at, 11, 7, 0.36, stop=14, look=(0.008, 0, -0.012))


def crown(scene):
    sweep(PAPER)
    put("watch-round", "silver", (0, 0, 0), turn=-40, pitch=-10, shot="watch-round")
    daylight((0, 0, 0.03), key=30, fill=0.8, scale=0.3)
    at = Vector((0.008, -0.02, 0.036))
    close_up(scene, at, 10, 14, 0.25, stop=22, look=(0.003, 0.01, 0.0))


def keys(scene):
    sweep(PAPER)
    laptop = put("laptop-studio", "silver", (0, 0, 0), turn=-28, shot="laptop-studio")
    at = find(laptop, "BZ_Legend")
    daylight(at, key=48, fill=1.0, scale=0.5, cards=False)
    close_up(scene, at, -20, 36, 0.62, stop=16, look=(-0.028, -0.01, 0.0))


def mark(scene):
    sweep(PAPER)
    daylight((0, 0, 0.1), key=32, fill=0.75)
    logo(0.25, 0.075, (0, 0, 0), turn=-24, colour=ANODISED, rough=0.24)
    shoot(scene, 85, (0.0, -1.12, 0.3), (0.006, 0, 0.12))


SHOTS = {
    "hero": {"size": (2400, 1200), "stage": hero},
    "camera": {"size": (1400, 1050), "stage": camera},
    "crown": {"size": (1400, 1050), "stage": crown},
    "keys": {"size": (1400, 1050), "stage": keys},
    "mark": {"size": (1200, 1200), "stage": mark},
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("repo")
    ap.add_argument("out")
    ap.add_argument("shot")
    ap.add_argument("--draft", action="store_true")
    a = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    spec = SHOTS[a.shot]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    w, h = spec["size"]
    if a.draft:
        w, h = w // 2, h // 2
    studio.setup_cycles(scene, w, h, samples=40 if a.draft else spec.get("samples", 160))
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGB"
    scene.cycles.adaptive_threshold = 0.04 if a.draft else 0.012
    set_view(scene)
    spec["stage"](scene)
    realism.enrich()
    scene.render.filepath = os.path.join(a.out, a.shot + ".png")
    bpy.ops.render.render(write_still=True)
    print("SHOT", a.shot, scene.view_settings.view_transform)


if __name__ == "__main__":
    main()
