"""Parametric device builders shared by the model export and the plate renderer.

Input is a catalog/devices/*.json file, so a model can never disagree with the
2D frame. Specs are in millimetres; Blender and glTF use metres.

Local construction space is (u, v, d): u right, v up, d away from the viewer.
Every part is a stack of rounded-rectangle rings with matching vertex counts,
which keeps the topology clean and the silhouettes smooth.
"""
import json
import math
import os

import bpy
from mathutils import Matrix, Vector

MM = 0.001
DETAIL = {
    # corner: segments per rounded corner, bevel: steps per edge bevel, disc: circle segments
    0: {"corner": 24, "bevel": 6, "disc": 56, "key_corner": 4, "key_bevel": True, "small": True},
    1: {"corner": 7, "bevel": 1, "disc": 16, "key_corner": 1, "key_bevel": False, "small": False},
}
HIGH = {"corner": 40, "bevel": 9, "disc": 72, "key_corner": 6, "key_bevel": True, "small": True}


def load_device(root, device_id):
    with open(os.path.join(root, "catalog", "devices", device_id + ".json"), encoding="utf8") as f:
        return json.load(f)


# ----------------------------------------------------------------- materials


def srgb(hex_colour, scale=1.0):
    def lin(c):
        c /= 255
        return (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) * scale

    return tuple(lin(int(hex_colour[i : i + 2], 16)) for i in (1, 3, 5)) + (1.0,)


def material(name, colour, metallic=0.0, roughness=0.5, coat=0.0, coat_roughness=0.04, specular=0.5):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    p = mat.node_tree.nodes["Principled BSDF"].inputs
    p["Base Color"].default_value = colour
    p["Metallic"].default_value = metallic
    p["Roughness"].default_value = roughness
    p["Coat Weight"].default_value = coat
    p["Coat Roughness"].default_value = coat_roughness
    p["Specular IOR Level"].default_value = specular
    return mat


def materials_for(finish, tag=""):
    """One small set per finish. Screens are separate so they can be retextured."""
    body = srgb(finish["body"])
    dark = parse_dark(finish["body"])
    return {
        "body": material("BZ_Body" + tag, body, finish["metallic"], finish["roughness"]),
        "edge": material("BZ_Edge" + tag, srgb(finish["light"]) if not dark else srgb(mix(finish["body"], finish["light"], 0.55)), finish["metallic"], 0.16),
        "back": material("BZ_Back" + tag, srgb(mix(finish["body"], finish["shade"], 0.28)), 0.0, 0.34, coat=0.25, coat_roughness=0.3),
        "glass": material("BZ_Glass" + tag, srgb(finish["bezel"]), 0.0, 0.07),
        "dark": material("BZ_Dark", srgb("#0c0c0d"), 0.0, 0.55),
        "band": material("BZ_Band" + tag, srgb(mix(finish["body"], finish["shade"], 0.55)), 0.0, 0.5),
        "key": material("BZ_Key", srgb("#141416"), 0.0, 0.52),
        "lens": material("BZ_Lens", srgb("#07080c"), 0.0, 0.04, coat=1.0),
        "strap": material("BZ_Strap" + tag, srgb(finish.get("accent", "#1b1b1d")), 0.0, 0.62),
    }


def parse_dark(hex_colour):
    return sum(int(hex_colour[i : i + 2], 16) for i in (1, 3, 5)) / 3 < 128


def mix(a, b, t):
    return "#" + "".join(f"{round(int(a[i:i+2], 16) + (int(b[i:i+2], 16) - int(a[i:i+2], 16)) * t):02x}" for i in (1, 3, 5))


def screen_material(screen_id):
    return material(f"BZ_Screen_{screen_id}", srgb("#020203"), 0.0, 0.07)


# ---------------------------------------------------------------------- mesh


class Mesh:
    """Collects rings and faces, then becomes one object."""

    def __init__(self, name, frame=None):
        self.name = name
        self.frame = frame or Matrix.Identity(4)
        self.verts, self.faces, self.mats, self.slots, self.uv = [], [], [], [], {}

    def slot(self, mat):
        if mat not in self.slots:
            self.slots.append(mat)
        return self.slots.index(mat)

    def add(self, points):
        start = len(self.verts)
        self.verts.extend(points)
        return list(range(start, start + len(points)))

    def face(self, idx, mat, uvs=None):
        self.faces.append(tuple(idx))
        self.mats.append(self.slot(mat))
        if uvs:
            self.uv[len(self.faces) - 1] = uvs

    def strip(self, a, b, mat, where=None):
        n = len(a)
        for j in range(n):
            k = (j + 1) % n
            self.face((a[j], a[k], b[k], b[j]), where(j) if where else mat)

    def cap(self, ring, mat, back=False):
        self.face(tuple(reversed(ring)) if back else tuple(ring), mat)

    def build(self, parent=None, sharp=38):
        me = bpy.data.meshes.new(self.name)
        pts = [self.frame @ Vector((u * MM, v * MM, d * MM)) for u, v, d in self.verts]
        me.from_pydata(pts, [], self.faces)
        for m in self.slots:
            me.materials.append(m)
        me.polygons.foreach_set("material_index", self.mats)
        if self.uv:
            layer = me.uv_layers.new(name="UVMap")
            for i, poly in enumerate(me.polygons):
                if i in self.uv:
                    for loop, uv in zip(poly.loop_indices, self.uv[i]):
                        layer.data[loop].uv = uv
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(sharp))
        me.validate()
        obj = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(obj)
        if parent:
            obj.parent = parent
        return obj


def frame(origin, u, v):
    """Matrix from (u, v, d) to world, where d points away from the viewer."""
    u, v = Vector(u).normalized(), Vector(v).normalized()
    d = -u.cross(v)
    m = Matrix((u, v, d)).transposed().to_4x4()
    m.translation = Vector(origin) * MM
    return m


UPRIGHT = lambda y=0.0: frame((0, y, 0), (1, 0, 0), (0, 0, 1))  # noqa: E731


def outline(w, h, r, seg, cuts=()):
    """Anticlockwise rounded rectangle about the origin. `cuts` adds points on the long sides."""
    r = max(0.02, min(r, w / 2 - 1e-4, h / 2 - 1e-4))
    cx, cy = w / 2 - r, h / 2 - r
    pts = [(w / 2, c) for c in sorted(cuts)]
    for i, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        if i == 2:
            pts += [(-w / 2, c) for c in sorted(cuts, reverse=True)]
        for k in range(seg + 1):
            a = math.radians(90 * i + 90 * k / seg)
            pts.append((sx * cx + r * math.cos(a), sy * cy + r * math.sin(a)))
    return pts


def ring(mesh, w, h, r, d, seg, inset=0.0, cuts=(), at=(0, 0)):
    return mesh.add([(at[0] + x, at[1] + y, d) for x, y in outline(w - 2 * inset, h - 2 * inset, max(0.0, r - inset), seg, cuts)])


def bevel(radius, steps, start, end):
    """Quarter-round as (inset, depth) offsets between two angles in degrees."""
    out = []
    for i in range(steps + 1):
        a = math.radians(start + (end - start) * i / steps)
        out.append((radius * (1 - math.cos(a)), radius * (1 - math.sin(a))))
    return out


def disc(mesh, cx, cy, r, d, seg):
    return mesh.add([(cx + r * math.cos(2 * math.pi * i / seg), cy + r * math.sin(2 * math.pi * i / seg), d) for i in range(seg)])


def turned(mesh, cx, cy, profile, mats, seg, close=True):
    """Revolve (radius, depth) steps around an axis facing the viewer, outside in."""
    prev = None
    for (r, d), m in zip(profile, mats):
        cur = disc(mesh, cx, cy, r, d, seg)
        if prev:
            mesh.strip(prev, cur, m)
        prev = cur
    if close:
        mesh.cap(prev, mats[-1])


def bar(name, fr, w, h, r, height, mat, seg, steps, parent, edge=0.25):
    """A raised rounded block: buttons, keys, feet. Its base sits at d = 0, its top at d = -height."""
    m = Mesh(name, fr)
    prev = ring(m, w, h, r, 0, seg)
    if steps:
        for inset, down in reversed(bevel(edge, steps, 0, 90)):
            cur = ring(m, w, h, r, -(height - down), seg, inset)
            m.strip(prev, cur, mat)
            prev = cur
    else:
        cur = ring(m, w, h, r, -height, seg)
        m.strip(prev, cur, mat)
        prev = cur
    m.cap(prev, mat)
    return m.build(parent)


# --------------------------------------------------------------------- parts


def add_screen(screen, body_w, body_h, fr, d, q, parent):
    """The only surface that takes a screenshot. UVs run 0..1, upright, corner to corner."""
    rect = screen["rect"]
    cx = rect["x"] + rect["w"] / 2 - body_w / 2
    cy = body_h / 2 - (rect["y"] + rect["h"] / 2)
    m = Mesh(f"screen_{screen['id']}", fr)
    pts = outline(rect["w"], rect["h"], screen["radius"], q["corner"])
    idx = m.add([(cx + x, cy + y, d) for x, y in pts])
    m.face(idx, screen_material(screen["id"]), [(x / rect["w"] + 0.5, y / rect["h"] + 0.5) for x, y in pts])
    obj = m.build(parent)
    w, h = rect["w"] / 2, rect["h"] / 2
    corners = [fr @ Vector(((cx + a * w) * MM, (cy + b * h) * MM, d * MM)) for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
    obj["bz_screen"] = screen["id"]
    return obj, corners


def add_cutouts(screen, body_w, body_h, fr, d, mats, q, parent):
    for i, c in enumerate(screen.get("cutouts", [])):
        m = Mesh(f"camera_{screen['id']}_{i}", fr)
        x, y = c["cx"] - body_w / 2, body_h / 2 - c["cy"]
        if c["type"] == "pill":
            r0 = ring(m, c["w"], c["h"], c["h"] / 2, d - 0.012, q["corner"], at=(x, y))
            m.cap(r0, mats["dark"])
            x, r = x + c["w"] / 2 - c["h"] / 2, c["h"] * 0.36
        else:
            r = c["r"]
        turned(m, x, y, [(r, d - 0.014), (r * 0.68, d - 0.014), (r * 0.6, d + 0.002), (r * 0.3, d - 0.01)], [mats["dark"], mats["dark"], mats["lens"], mats["lens"]], q["disc"])
        m.build(parent)


def slab_shell(name, body, screens, mats, q, fr, parent, glass=True, front_mat=None):
    """Closed body from back to front with metal rim, bevelled edges and a hole for each screen."""
    W, H, D, R, rim = body["width"], body["height"], body["depth"], body["radius"], body["rim"]
    m = Mesh(name, fr)
    seg = q["corner"]
    steps = q["bevel"]
    cuts = ()
    if body.get("edge") == "flat" and rim > 0.6 and q["small"] and mats["body"].node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value > 0.5 and H / 2 - R - H * 0.035 - 0.8 > 5 and body["kind"] == "slab":
        y = H / 2 - R - H * 0.035
        cuts = (-y, -y + 0.8, y - 0.8, y)
    n_cut = len(cuts)
    total = 4 * (seg + 1) + 2 * n_cut
    # Point order: right cuts, two top corners, left cuts, two bottom corners.
    band_edges = {0, 2, n_cut + 2 * (seg + 1), n_cut + 2 * (seg + 1) + 2} if cuts else set()

    def side(j):
        return mats["band"] if j % total in band_edges else mats["body"]

    front = front_mat or mats["glass"]
    lip = min(0.22, D * 0.05) if glass else 0.0
    back_in = max(1.6, rim * 1.6)
    if body.get("edge") == "round":
        k = D * 0.5
        profile = [(k * 0.72 * (1 - math.cos(math.radians(a))), D / 2 + D / 2 * math.sin(math.radians(a))) for a in [90 - 180 * i / (steps * 3 + 2) for i in range(steps * 3 + 3)]]
    else:
        e = min(0.62, D * 0.12)
        profile = [(i, D - d) for i, d in reversed(bevel(e, steps, 0, 90))]
        profile = [(i, d) for i, d in profile] + [(i, d) for i, d in bevel(e, steps, 0, 90)]
    prev = ring(m, W, H, R, D, seg, max(back_in, profile[0][0] + 0.4), cuts)
    m.cap(prev, mats["back"], back=True)
    for k, (i, d) in enumerate(profile):
        cur = ring(m, W, H, R, d, seg, i, cuts)
        flat = 0 < k and abs(profile[k - 1][0]) < 1e-6 and abs(i) < 1e-6
        polished = body.get("edge") == "flat" and not flat and k > 0 and steps > 1 and body["kind"] == "slab"
        mat = mats["back"] if k == 0 else (mats["edge"] if polished else mats["body"])
        m.strip(prev, cur, mat, side if flat else None)
        prev = cur
    cur = ring(m, W, H, R, 0.0, seg, max(rim, profile[-1][0] + 0.02), cuts)
    m.strip(prev, cur, mats["body"])
    prev = cur
    inner = max(rim, profile[-1][0] + 0.02)
    if lip:
        for i, d in ((0.03, -lip * 0.55), (0.12, -lip * 0.88), (0.34, -lip)) if steps > 1 else ((0.2, -lip),):
            cur = ring(m, W, H, R, d, seg, inner + i, cuts)
            m.strip(prev, cur, front)
            prev = cur
    # Bridge the outer glass edge to the screen opening.
    s = screens[0]
    rect = s["rect"]
    cx, cy = rect["x"] + rect["w"] / 2 - W / 2, H / 2 - (rect["y"] + rect["h"] / 2)
    inner_cuts = tuple(c - cy for c in cuts)
    hole = ring(m, rect["w"], rect["h"], s["radius"], -lip, seg, 0, inner_cuts, at=(cx, cy))
    m.strip(prev, hole, front)
    m.build(parent)
    return -lip


def rear_camera(kind, body, mats, q, fr, parent):
    """Original camera housings, seen from the front frame so depth grows towards the back."""
    if kind == "none":
        return
    W, H, D = body["width"], body["height"], body["depth"]
    # Mirror u so the housing reads left to right when the device is turned round.
    back = fr @ Matrix.Translation(Vector((0, 0, D * MM))) @ Matrix.Rotation(math.pi, 4, "Y")
    big = min(W, H)
    r = min(6.2, big * 0.082)
    lift = 1.3
    if kind == "single":
        spots = [(-W / 2 + r * 2.4, H / 2 - r * 2.4)]
        w, h, at = r * 2.7, r * 2.7, spots[0]
    elif kind == "bar":
        w, h = r * 2.75, r * 6.3
        at = (-W / 2 + w / 2 + 5.4, H / 2 - h / 2 - 5.4)
        spots = [(at[0], at[1] + r * 1.72), (at[0], at[1] - r * 0.72)]
    else:
        w, h = r * 5.4, r * 5.4
        at = (-W / 2 + w / 2 + 5.4, H / 2 - h / 2 - 5.4)
        spots = [(at[0] - r * 1.2, at[1] + r * 1.2), (at[0] + r * 1.2, at[1] - r * 1.2)]
    m = Mesh("rear_camera", back)
    radius = min(w, h) / 2 if kind == "bar" else min(w, h) * 0.36
    prev = ring(m, w, h, radius, 0.02, q["corner"])
    m.verts[-len(prev) :] = [(x + at[0], y + at[1], d) for x, y, d in m.verts[-len(prev) :]]
    for i, d in reversed(bevel(0.5, max(1, q["bevel"]), 0, 90)):
        cur = ring(m, w, h, radius, -(lift - d), q["corner"], i, at=at)
        m.strip(prev, cur, mats["edge"])
        prev = cur
    m.cap(prev, mats["body"])
    for x, y in spots:
        turned(m, x, y, [(r, -lift), (r, -lift - 0.55), (r * 0.94, -lift - 0.65), (r * 0.8, -lift - 0.65), (r * 0.76, -lift - 0.3), (r * 0.4, -lift - 0.34), (r * 0.36, -lift - 0.1)],
               [mats["edge"], mats["edge"], mats["edge"], mats["edge"], mats["dark"], mats["lens"], mats["lens"]], q["disc"])
    if kind != "single":
        fx, fy = (at[0], at[1] - h / 2 + r * 0.95) if kind == "bar" else (at[0] + r * 1.2, at[1] + r * 1.2)
        flash = material("BZ_Flash", srgb("#f1ead9"), 0.0, 0.3)
        turned(m, fx, fy, [(r * 0.36, -lift), (r * 0.36, -lift - 0.08), (r * 0.1, -lift - 0.08)], [flash] * 3, max(10, q["disc"] // 2))
    m.build(parent)


def side_parts(body, mats, q, fr, parent):
    W, H, D = body["width"], body["height"], body["depth"]
    mid = D / 2
    for i, b in enumerate(body.get("buttons", [])):
        side = b["side"]
        c = b["at"] + b["length"] / 2
        if side in ("left", "right"):
            s = 1 if side == "right" else -1
            local = Matrix(((0, 0, -s, s * W / 2), (1, 0, 0, H / 2 - c), (0, s * -1, 0, mid), (0, 0, 0, 1)))
        else:
            s = 1 if side == "top" else -1
            local = Matrix(((1, 0, 0, c - W / 2), (0, 0, -s, s * H / 2), (0, s, 0, mid), (0, 0, 0, 1)))
        local.translation *= MM
        width = min(2.7, D * 0.36)
        bar(f"button_{i}", fr @ local, b["length"] if side in ("top", "bottom") else b["length"], width, width / 2, 0.5, mats["edge"], max(2, q["corner"] // 2), min(3, q["bevel"]), parent, 0.18)
    if not q["small"]:
        return
    # Charging port and speaker openings on the bottom edge.
    under = fr @ Matrix(((1, 0, 0, 0), (0, 0, 1, -H / 2 * MM), (0, -1, 0, mid * MM), (0, 0, 0, 1)))
    m = Mesh("ports", under)
    port = ring(m, 8.9, min(3.1, D * 0.46), 1.5, -0.02, 6)
    hole = ring(m, 8.9, min(3.1, D * 0.46), 1.5, -0.02, 6, 0.28)
    m.strip(port, hole, mats["edge"])
    m.cap(hole, mats["dark"])
    if D > 5 and W < 120:
        for s in (-1, 1):
            for k in range(5):
                m.cap(disc(m, s * (13 + k * 2.3), 0, 0.72, -0.02, 14), mats["dark"])
    m.build(parent)


def fold_marks(body, mats, fr, parent):
    """Hinge line of an open foldable, or the gap around a closed one, as thin dark strips."""
    W, H, D, R = body["width"], body["height"], body["depth"], body["radius"]
    if body.get("crease"):
        m = Mesh("hinge_line", fr)
        g = 0.22
        if body["crease"]["axis"] == "vertical":
            x = body["crease"]["at"] - W / 2
            m.face(m.add([(x - g, -H / 2, D + 0.01), (x - g, H / 2, D + 0.01), (x + g, H / 2, D + 0.01), (x + g, -H / 2, D + 0.01)]), mats["dark"])
            for s in (1, -1):
                strip = [(x - g, s * (H / 2 + 0.01), 0.7), (x + g, s * (H / 2 + 0.01), 0.7), (x + g, s * (H / 2 + 0.01), D), (x - g, s * (H / 2 + 0.01), D)]
                m.face(m.add(strip if s > 0 else strip[::-1]), mats["dark"])
        else:
            y = H / 2 - body["crease"]["at"]
            m.face(m.add([(-W / 2, y - g, D + 0.01), (-W / 2, y + g, D + 0.01), (W / 2, y + g, D + 0.01), (W / 2, y - g, D + 0.01)]), mats["dark"])
            for s in (1, -1):
                strip = [(s * (W / 2 + 0.01), y - g, 0.7), (s * (W / 2 + 0.01), y - g, D), (s * (W / 2 + 0.01), y + g, D), (s * (W / 2 + 0.01), y + g, 0.7)]
                m.face(m.add(strip if s > 0 else strip[::-1]), mats["dark"])
        m.build(parent)
    if body.get("seam"):
        m = Mesh("seam", fr)
        m.strip(ring(m, W + 0.02, H + 0.02, R, D / 2 + 0.16, 16), ring(m, W + 0.02, H + 0.02, R, D / 2 - 0.16, 16), mats["dark"])
        m.build(parent)


def build_slab(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, D = body["width"], body["height"], body["depth"]
    fr = UPRIGHT(-D / 2)
    front = None
    if body.get("front") == "matte":
        front = mats["body"]
    d = slab_shell("body", body, pose["screens"], mats, q, fr, parent, glass=True, front_mat=front)
    corners = {}
    for s in pose["screens"][:1]:
        _, corners[s["id"]] = add_screen(s, W, H, fr, d, q, parent)
        add_cutouts(s, W, H, fr, d, mats, q, parent)
    if body.get("speaker") and q["small"]:
        m = Mesh("earpiece", fr)
        sp = body["speaker"]
        m.cap(ring(m, sp["w"], sp["h"], sp["h"] / 2, d - 0.006, 6, at=(0, H / 2 - body["rim"] - 0.28 - sp["h"] / 2)), mats["dark"])
        m.build(parent)
    side_parts(body, mats, q, fr, parent)
    fold_marks(body, mats, fr, parent)
    rear_camera(body.get("rearCamera", "none"), body, mats, q, fr, parent)
    return corners


KEY_ROWS = [
    (0.62, [1.036] * 14),
    (1, [1] * 13 + [1.5]),
    (1, [1.5] + [1] * 13),
    (1, [1.75] + [1] * 11 + [1.75]),
    (1, [2.25] + [1] * 10 + [2.25]),
    (1, [1, 1, 1, 1.25, 5, 1.25, 1, "arrows"]),
]


def build_keyboard(fr, width, mats, q, parent):
    """Blank keycaps in a standard staggered layout, joined into one mesh."""
    unit = width / 14.5
    gap = unit * 0.135
    m = Mesh("keyboard", fr)
    y = 0.0
    top = 0.12

    def key(x, yy, w, h):
        kw, kh = w - gap, h - gap
        at = (x + w / 2 - width / 2, -(yy + h / 2))
        r = unit * 0.1
        prev = ring(m, kw, kh, r, 1.15, q["key_corner"], at=at)
        if q["key_bevel"]:
            cur = ring(m, kw, kh, r, top + 0.2, q["key_corner"], at=at)
            m.strip(prev, cur, mats["key"])
            prev = cur
            cur = ring(m, kw, kh, r, top, q["key_corner"], 0.2, at=at)
        else:
            cur = ring(m, kw, kh, r, top, q["key_corner"], at=at)
        m.strip(prev, cur, mats["key"])
        m.cap(cur, mats["key"])

    for scale, row in KEY_ROWS:
        x, h = 0.0, unit * scale
        for w in row:
            if w == "arrows":
                for k in range(3):
                    if k == 1:
                        key(x + k * unit, y, unit, h / 2 + gap / 2)
                    key(x + k * unit, y + h / 2 - gap / 2, unit, h / 2 + gap / 2)
            else:
                key(x, y, w * unit, h)
                x += w * unit
        y += h
    m.build(parent, sharp=30)
    return y


def build_laptop(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, deck, base = body["width"], body["height"], body["deck"], body["baseDepth"]
    seg = q["corner"]
    R = body["radius"]
    # Deck, seen from above: v points to the hinge.
    fr = frame((0, 0, base), (1, 0, 0), (0, 1, 0))
    m = Mesh("base", fr)
    foot = 2.6
    kw = min(W - 34, 277)
    kd = kw / 14.5 * 5.62
    gap = kw / 14.5 * 0.135
    well_w, well_h = kw + gap + 0.8, kd + gap + 0.8
    well_y = deck / 2 - 17 - well_h / 2
    prev = ring(m, W, deck, R, base, seg, foot * 1.5)
    m.cap(prev, mats["body"], back=True)
    steps = max(2, q["bevel"] * 2)
    under = [(foot * 1.5 * (1 - math.sin(math.radians(a))) , base - (base * 0.62) * (1 - math.cos(math.radians(a)))) for a in [90 * i / steps for i in range(1, steps + 1)]]
    for i, d in under:
        cur = ring(m, W, deck, R, d, seg, i)
        m.strip(prev, cur, mats["body"])
        prev = cur
    for i, d in bevel(0.55, max(1, q["bevel"]), 0, 90):
        cur = ring(m, W, deck, R, d, seg, i)
        m.strip(prev, cur, mats["edge"] if q["small"] and i > 0 else mats["body"])
        prev = cur
    well = ring(m, well_w, well_h, 2.6, 0, seg, at=(0, well_y))
    m.strip(prev, well, mats["body"])
    floor = ring(m, well_w, well_h, 2.6, 1.2, seg, at=(0, well_y))
    m.strip(well, floor, mats["dark"])
    m.cap(floor, mats["dark"])
    m.build(parent)
    keys = fr @ Matrix.Translation(Vector((0, (well_y + kd / 2) * MM, 0)))
    build_keyboard(keys, kw, mats, q, parent)
    # Trackpad: a dark seam around a plate level with the deck.
    pad_w, pad_h = W * 0.42, (deck - 17 - well_h) * 0.8
    pad_y = -deck / 2 + (deck - 17 - well_h) * 0.5
    p = Mesh("trackpad", fr)
    a = ring(p, pad_w, pad_h, 3.4, -0.012, max(3, seg // 2), at=(0, pad_y))
    b = ring(p, pad_w, pad_h, 3.4, -0.012, max(3, seg // 2), 0.22, at=(0, pad_y))
    p.strip(a, b, mats["dark"])
    p.cap(b, material("BZ_Trackpad_" + device["id"] + mats["body"].name, mats["body"].node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value, 0.65, 0.42))
    p.build(parent)
    if q["small"]:
        # Finger scoop, front edge.
        s = Mesh("scoop", frame((0, -deck / 2 - 0.02, base - 1.6), (1, 0, 0), (0, 0, 1)))
        s.cap(ring(s, W * 0.17, 1.9, 0.9, 0, 6), mats["dark"])
        s.build(parent)
        ports = Mesh("ports", frame((-W / 2 - 0.02, deck / 2 - 24, base * 0.56), (0, -1, 0), (0, 0, 1)))
        for k in range(2):
            o = ring(ports, 8.9, 3.0, 1.45, 0, 6, at=(k * 17, 0))
            i = ring(ports, 8.9, 3.0, 1.45, 0, 6, 0.3, at=(k * 17, 0))
            ports.strip(o, i, mats["edge"])
            ports.cap(i, mats["dark"])
        ports.build(parent)
    # Lid, hinged at the back of the deck.
    t = math.radians(body["hinge"] - 90)
    v = Vector((0, math.sin(t), math.cos(t)))
    normal_back = Vector((0, math.cos(t), -math.sin(t)))
    hinge = Vector((0, deck / 2 - 6.2, base + 1.4))
    centre = hinge + v * (H / 2 + 0.6)
    lid = frame(centre, (1, 0, 0), v)
    lid_body = {"kind": "lid", "width": W, "height": H, "depth": body["lidDepth"], "radius": R, "rim": body["rim"], "edge": "flat"}
    lid_mats = dict(mats, back=mats["body"])
    d = slab_shell("lid", lid_body, pose["screens"], lid_mats, q, lid, parent)
    corners = {}
    s = pose["screens"][0]
    _, corners[s["id"]] = add_screen(s, W, H, lid, d, q, parent)
    if body.get("camera", True) and q["small"]:
        c = Mesh("webcam", lid)
        turned(c, 0, H / 2 - (body["rim"] + s["rect"]["y"]) / 2, [(0.95, d - 0.01), (0.6, d - 0.012), (0.3, d - 0.012)], [mats["dark"], mats["lens"], mats["lens"]], 18)
        c.build(parent)
    bpy.ops.mesh.primitive_cylinder_add(vertices=max(12, q["disc"] // 2), radius=3.1 * MM, depth=W * 0.84 * MM, location=(hinge + normal_back * 1.6) * MM, rotation=(0, math.pi / 2, 0))
    cyl = bpy.context.object
    cyl.name = "hinge"
    cyl.data.materials.append(mats["dark"])
    cyl.data.shade_smooth()
    cyl.data.set_sharp_from_angle(angle=math.radians(40))
    cyl.parent = parent
    return corners


def build_display(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, D = body["width"], body["height"], body["depth"]
    st = body["stand"]
    lift = st["drop"]
    fr = frame((0, -D / 2, lift + H / 2), (1, 0, 0), (0, 0, 1))
    panel = {"kind": "panel", "width": W, "height": H, "depth": D * 0.45, "radius": body["radius"], "rim": body["rim"], "edge": "flat"}
    d = slab_shell("panel", panel, pose["screens"], dict(mats, back=mats["body"]), q, fr, parent)
    corners = {}
    s = pose["screens"][0]
    _, corners[s["id"]] = add_screen(s, W, H, fr, d, q, parent)
    # Electronics housing behind the panel.
    m = Mesh("housing", fr)
    prev = ring(m, W * 0.62, H * 0.56, 14, D, q["corner"], 6)
    m.cap(prev, mats["body"], back=True)
    cur = ring(m, W * 0.62, H * 0.56, 14, D * 0.8, q["corner"])
    m.strip(prev, cur, mats["body"])
    m.strip(cur, ring(m, W * 0.7, H * 0.66, 20, D * 0.45, q["corner"]), mats["body"])
    m.build(parent)
    foot_t = max(4.0, W * 0.0085)
    seg = max(3, q["corner"] // 2)
    if st["type"] == "blade":
        neck = frame((0, D * 0.35, (lift + H * 0.5) / 2), (1, 0, 0), (0, 0, 1))
        n = Mesh("neck", neck)
        nh = lift + H * 0.5 - foot_t * 0.5
        a = ring(n, st["neck"], nh, 1.2, 9, seg)
        n.cap(a, mats["body"], back=True)
        for i, dd in ((0, 8.2), (0, 0.8), (0.8, 0)):
            c = ring(n, st["neck"], nh, 1.2, dd, seg, i)
            n.strip(a, c, mats["body"])
            a = c
        n.cap(a, mats["body"])
        n.build(parent)
        bar("foot", frame((0, D * 0.12, 0), (1, 0, 0), (0, 1, 0)), st["footWidth"], st["footDepth"], 7, foot_t, mats["body"], q["corner"], q["bevel"], parent, min(1.4, foot_t * 0.4))
    else:
        for i, sx in enumerate((-1, 1)):
            x = sx * st["footWidth"] / 2
            n = Mesh(f"foot_{i}", Matrix.Identity(4))
            hw, t, reach = st["neck"] / 2, 4.0, st["footDepth"] / 2
            pts = lambda s: [(x + s * hw, -reach, 0), (x + s * hw, -reach, t), (x + s * hw, -D * 0.1, lift + 4), (x + s * hw, D * 0.3, lift + 4), (x + s * hw, reach, t), (x + s * hw, reach, 0)]  # noqa: E731,B023
            a, b = n.add(pts(1)), n.add(pts(-1))
            n.cap(a, mats["body"])
            n.cap(b, mats["body"], back=True)
            n.strip(b, a, mats["body"])
            n.build(parent)
    return corners


def build_watch(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, D, R, rim = body["width"], body["height"], body["depth"], body["radius"], body["rim"]
    fr = UPRIGHT(-D / 2)
    seg = q["corner"] * 2
    m = Mesh("body", fr)
    steps = q["bevel"] * 3
    prev = ring(m, W, H, R, D, seg, 5)
    m.cap(prev, mats["dark"], back=True)
    for i in range(steps + 1):
        a = math.radians(90 - 180 * i / steps)
        inset = 2.0 * (1 - math.cos(a)) if a > 0 else 1.1 * (1 - math.cos(a))
        cur = ring(m, W, H, R, D / 2 + D / 2 * math.sin(a), seg, inset)
        m.strip(prev, cur, mats["body"])
        prev = cur
    cur = ring(m, W, H, R, 0, seg, rim)
    m.strip(prev, cur, mats["edge"])
    prev = cur
    lip = 0.7
    for i, d in ((0.12, -lip * 0.5), (0.45, -lip * 0.86), (1.0, -lip)):
        cur = ring(m, W, H, R, d, seg, rim + i)
        m.strip(prev, cur, mats["glass"])
        prev = cur
    s = pose["screens"][0]
    rect = s["rect"]
    hole = ring(m, rect["w"], rect["h"], s["radius"], -lip, seg)
    m.strip(prev, hole, mats["glass"])
    m.build(parent)
    sq = dict(q, corner=seg)
    _, c = add_screen(s, W, H, fr, -lip, sq, parent)
    if body.get("crown", True):
        side = frame((W / 2 - 0.4, 0, H * 0.115), (0, 1, 0), (0, 0, 1))
        k = Mesh("crown", side)
        rr = H * 0.085
        turned(k, 0, 0, [(rr * 0.8, 0), (rr * 0.8, -0.7), (rr, -0.8), (rr, -2.5), (rr * 0.9, -2.8), (rr * 0.2, -2.8)], [mats["body"]] * 3 + [mats["edge"]] * 3, q["disc"])
        k.build(parent)
        bar("button_0", frame((W / 2 - 0.5, 0, -H * 0.16), (0, 0, 1), (0, -1, 0)), H * 0.2, D * 0.26, D * 0.13, 1.4, mats["body"], 6, min(3, q["bevel"]), parent, 0.3)
    # Straps follow an arc away from the case.
    sw, L, t = body["strapWidth"], body["strapLength"], 2.4
    n = 26 if q["small"] else 9
    for sign, name in ((1, "strap_top"), (-1, "strap_bottom")):
        g = Mesh(name, Matrix.Identity(4))
        prev = None
        bend = 58.0
        z0, y0 = H / 2 - 3.2, 0.6
        for i in range(n + 1):
            f = i / n
            ang = f * f * L / bend * 1.15 + f * 0.22
            if i:
                step = L / n
                z0 += step * math.cos(ang)
                y0 += step * math.sin(ang)
            taper = sw * (1 - 0.13 * f) / 2
            ny, nz = -math.cos(ang), math.sin(ang)
            e = 0.7
            sec = [(-taper, -t / 2 + e), (-taper + e, -t / 2), (taper - e, -t / 2), (taper, -t / 2 + e), (taper, t / 2 - e), (taper - e, t / 2), (-taper + e, t / 2), (-taper, t / 2 - e)]
            cur = g.add([(x, y0 - ny * k, sign * (z0 - nz * k)) for x, k in sec])
            if prev:
                g.strip(prev, cur, mats["strap"]) if sign > 0 else g.strip(cur, prev, mats["strap"])
            else:
                g.cap(cur if sign < 0 else list(reversed(cur)), mats["strap"])
            prev = cur
        g.cap(prev if sign > 0 else list(reversed(prev)), mats["strap"])
        g.build(parent, sharp=50)
    return {s["id"]: c}


BUILDERS = {"slab": build_slab, "laptop": build_laptop, "display": build_display, "watch": build_watch}


def build(device, pose_id=None, finish_id=None, quality=None, tag=""):
    """Build a device at the world origin. Returns its root empty and screen corners in root space."""
    pose = next((p for p in device["poses"] if p["id"] == pose_id), device["poses"][0])
    finish = next((f for f in device["finishes"] if f["id"] == finish_id), device["finishes"][0])
    root = bpy.data.objects.new(device["id"], None)
    bpy.context.scene.collection.objects.link(root)
    mats = materials_for(finish, tag)
    corners = BUILDERS[pose["body"]["kind"]](device, pose, mats, quality or HIGH, root)
    return root, corners, pose


def fix_normals(objects):
    """Recalculate outward normals per part; safe because every part is closed or front-only."""
    import bmesh

    for o in objects:
        if o.type != "MESH" or o.name.startswith("screen_"):
            continue
        bm = bmesh.new()
        bm.from_mesh(o.data)
        closed = all(len(e.link_faces) == 2 for e in bm.edges)
        if closed:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(o.data)
        bm.free()
