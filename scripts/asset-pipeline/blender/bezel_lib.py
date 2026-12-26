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
        "thread": material("BZ_Thread", srgb("#b9b2a4"), 0.0, 0.8),
        "grille": material("BZ_Grille", srgb("#2c2c30"), 0.0, 0.7),
    }


def parse_dark(hex_colour):
    return sum(int(hex_colour[i : i + 2], 16) for i in (1, 3, 5)) / 3 < 128


def mix(a, b, t):
    return "#" + "".join(f"{round(int(a[i:i+2], 16) + (int(b[i:i+2], 16) - int(a[i:i+2], 16)) * t):02x}" for i in (1, 3, 5))


def screen_material(screen_id):
    return material(f"BZ_Screen_{screen_id}", srgb("#020203"), 0.0, 0.07)


# ---------------------------------------------------------------------- mesh


class Mesh:
    """Collects rings and faces, then becomes one object. `warp` bends points before they are placed."""

    def __init__(self, name, frame=None, warp=None):
        self.name = name
        self.frame = frame or Matrix.Identity(4)
        self.warp = warp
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

    def cap(self, ring, mat, back=False, split=None, uv=None):
        """Close a convex ring. `split` is (axis, positions, material between the outer two positions)."""
        pieces = [(list(ring), mat)]
        if split:
            axis, bounds, inner = split
            edges = [-1e9, *sorted(bounds), 1e9]
            pieces = []
            for lo, hi in zip(edges, edges[1:]):
                part = [i for i in ring if lo - 1e-5 <= self.verts[i][axis] <= hi + 1e-5]
                if len(part) > 2 and hi - lo > 1e-6:
                    pieces.append((part, inner if inner and lo > -1e8 and hi < 1e8 else mat))
        for part, m in pieces:
            part = part[::-1] if back else part
            self.face(part, m, [uv[i] for i in part] if uv else None)

    def build(self, parent=None, sharp=38):
        me = bpy.data.meshes.new(self.name)
        pts = [self.warp(*p) for p in self.verts] if self.warp else self.verts
        me.from_pydata([self.frame @ Vector((u * MM, v * MM, d * MM)) for u, v, d in pts], [], self.faces)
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


def outline(w, h, r, seg, cuts=(), xcuts=()):
    """Anticlockwise rounded rectangle about the origin.

    `r` is one radius or (top right, top left, bottom left, bottom right).
    `cuts` adds points on the left and right sides, `xcuts` on the top and
    bottom. A cut that would fall on a corner moves to the end of the straight.
    """
    rs = [max(0.02, min(q, w / 2 - 1e-4, h / 2 - 1e-4)) for q in (r if isinstance(r, (tuple, list)) else (r,) * 4)]

    def along(values, lo, hi):
        vals = sorted(values)
        return [min(max(c, lo + 1e-3 * (i + 1)), hi - 1e-3 * (len(vals) - i)) for i, c in enumerate(vals)]

    pts = [(w / 2, c) for c in along(cuts, -h / 2 + rs[3], h / 2 - rs[0])]
    for i, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        if i == 1:
            pts += [(c, h / 2) for c in reversed(along(xcuts, -w / 2 + rs[1], w / 2 - rs[0]))]
        if i == 2:
            pts += [(-w / 2, c) for c in reversed(along(cuts, -h / 2 + rs[2], h / 2 - rs[1]))]
        if i == 3:
            pts += [(c, -h / 2) for c in along(xcuts, -w / 2 + rs[2], w / 2 - rs[3])]
        q = rs[i]
        for k in range(seg + 1):
            a = math.radians(90 * i + 90 * k / seg)
            pts.append((sx * (w / 2 - q) + q * math.cos(a), sy * (h / 2 - q) + q * math.sin(a)))
    return pts


def ring(mesh, w, h, r, d, seg, inset=0.0, cuts=(), at=(0, 0), xcuts=()):
    rs = tuple(max(0.0, q - inset) for q in r) if isinstance(r, (tuple, list)) else max(0.0, r - inset)
    return mesh.add([(at[0] + x, at[1] + y, d) for x, y in outline(w - 2 * inset, h - 2 * inset, rs, seg, cuts, xcuts)])


class Fold:
    """Maps a flat foldable to its folded shape.

    Everything is modelled flat. `point` bends it round a cylinder in front of
    the crease, so lengths on the screen stay true and one drawing gives the open,
    book and half-open poses. A flat pose only gets the shallow dent of the crease.
    """

    RADIUS = 3.6
    DENT = 0.13

    def __init__(self, body, q=None):
        c = body.get("crease")
        self.on = bool(c)
        self.turn = 0.0
        if not c:
            return
        self.vertical = c["axis"] == "vertical"
        self.axis = 0 if self.vertical else 1
        self.depth = body["depth"]
        self.at = c["at"] - body["width"] / 2 if self.vertical else body["height"] / 2 - c["at"]
        self.turn = math.radians(180 - c.get("angle", 180))
        self.arc = self.RADIUS * self.turn / 2
        steps = 12 if not q or q["small"] else 4
        if self.turn:
            self.bends = [self.at + self.arc * (2 * i / steps - 1) for i in range(steps + 1)]
        else:
            self.bends = [self.at + s for s in ((-3.6, -2.2, -1.2, -0.5, 0, 0.5, 1.2, 2.2, 3.6) if steps > 4 else (-2.4, 0, 2.4))]
        # The hinge cover sits slightly below the two halves, so it needs its own edge.
        self.shell = [self.at - self.arc - 0.04, *self.bends, self.at + self.arc + 0.04] if self.turn else self.bends

    def cuts(self, bounds, cx=0.0, cy=0.0):
        """Extra outline points as (left and right sides, top and bottom sides)."""
        local = tuple(b - (cx if self.vertical else cy) for b in bounds)
        return ((), local) if self.vertical else (local, ())

    def _place(self, u, v, s, d, angle, rest):
        r = self.RADIUS + d
        p = self.at + r * math.sin(angle) + rest * math.cos(angle)
        q = -self.RADIUS + r * math.cos(angle) - rest * math.sin(angle)
        return (p, v, q) if self.vertical else (u, p, q)

    def point(self, u, v, d):
        s = (u if self.vertical else v) - self.at
        if not self.turn:
            return (u, v, d + self.DENT * math.exp(-((s / 1.7) ** 2)) if d < 0.05 else d)
        if abs(s) <= self.arc + 0.02 and d > self.depth * 0.4:
            d -= 0.45
        inside = min(max(s, -self.arc), self.arc)
        return self._place(u, v, s, d, inside / self.RADIUS, s - inside)

    def half(self, side):
        """Rigid placement of one half: +1 is the right or upper half."""
        if not self.on or not self.turn:
            return Matrix.Identity(4)
        f = lambda u, v, d: Vector(self._place(u, v, 0, d, side * self.turn / 2, (u if self.vertical else v) - self.at - side * self.arc))  # noqa: E731
        o = f(0, 0, 0)
        m = Matrix((f(1, 0, 0) - o, f(0, 1, 0) - o, f(0, 0, 1) - o)).transposed().to_4x4()
        m.translation = o * MM
        return m


FLAT = Fold({})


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


def add_screen(screen, body_w, body_h, fr, d, q, parent, fold=FLAT, flip=False):
    """The only surface that takes a screenshot. UVs run 0..1, upright, corner to corner.

    Returns the object, its four corners in root space and, for a bent screen,
    the flat strips it is made of. `flip` is for a lid that stands upside down.
    """
    rect = screen["rect"]
    w, h = rect["w"], rect["h"]
    cx = rect["x"] + w / 2 - body_w / 2
    cy = body_h / 2 - (rect["y"] + h / 2)
    m = Mesh(f"screen_{screen['id']}", fr, fold.point if fold.on else None)
    cuts, xcuts = fold.cuts(fold.bends, cx, cy) if fold.on else ((), ())
    pts = outline(w, h, screen["radius"], q["corner"], cuts, xcuts)
    idx = m.add([(cx + x, cy + y, d) for x, y in pts])
    sign = -1 if flip else 1
    uv = {i: (sign * x / w + 0.5, sign * y / h + 0.5) for i, (x, y) in zip(idx, pts)}
    m.cap(idx, screen_material(screen["id"]), split=(fold.axis, fold.bends, None) if fold.on else None, uv=uv)
    obj = m.build(parent)
    obj["bz_screen"] = screen["id"]

    def at(a, b):
        p = (cx + a * w / 2, cy + b * h / 2, d)
        return fr @ (Vector(fold.point(*p) if fold.on else p) * MM)

    corners = [at(a * sign, b * sign) for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
    strips = []
    if fold.on and fold.turn:
        # Fractions of the screenshot, from its left or top edge.
        edges = [0.0, *([(b - cx) / w + 0.5 for b in fold.bends] if fold.vertical else [0.5 - (b - cy) / h for b in reversed(fold.bends)]), 1.0]
        for lo, hi in zip(edges, edges[1:]):
            box = ((lo, 0), (hi, 0), (hi, 1), (lo, 1)) if fold.vertical else ((0, lo), (1, lo), (1, hi), (0, hi))
            strips.append((hi, [at(2 * x - 1, 1 - 2 * y) for x, y in box]))
    return obj, corners, strips


def lens(m, x, y, r, top, mats, q, lift=0.55):
    """A raised lens: polished ring, dark barrel, curved front element."""
    turned(m, x, y, [(r, top), (r, top - lift), (r * 0.95, top - lift - 0.1), (r * 0.82, top - lift - 0.1), (r * 0.78, top - lift + 0.22), (r * 0.44, top - lift + 0.18), (r * 0.4, top - lift + 0.05), (r * 0.2, top - lift - 0.02)],
           [mats["edge"]] * 4 + [mats["dark"], mats["lens"], mats["lens"], mats["lens"]], q["disc"])


def add_cutouts(screen, body_w, body_h, fr, d, mats, q, parent):
    for i, c in enumerate(screen.get("cutouts", [])):
        m = Mesh(f"camera_{screen['id']}_{i}", fr)
        x, y = c["cx"] - body_w / 2, body_h / 2 - c["cy"]
        if c["type"] == "circle" and c["r"] > 3:
            lens(m, x, y, c["r"], d, mats, q, 0.9)
            m.build(parent)
            continue
        if c["type"] == "pill":
            r0 = ring(m, c["w"], c["h"], c["h"] / 2, d - 0.012, q["corner"], at=(x, y))
            m.cap(r0, mats["dark"])
            x, r = x + c["w"] / 2 - c["h"] / 2, c["h"] * 0.36
        else:
            r = c["r"]
        turned(m, x, y, [(r, d - 0.014), (r * 0.68, d - 0.014), (r * 0.6, d + 0.002), (r * 0.3, d - 0.01)], [mats["dark"], mats["dark"], mats["lens"], mats["lens"]], q["disc"])
        m.build(parent)


def slab_radii(body):
    """Corner radii as (top right, top left, bottom left, bottom right). The hinge side of a closed foldable is squarer."""
    R, spine = body["radius"], body.get("spine")
    if not spine:
        return (R,) * 4
    r = spine["radius"]
    return (r, r, R, R) if spine["side"] == "top" else (R, r, r, R)


def slab_shell(name, body, screens, mats, q, fr, parent, glass=True, front_mat=None, fold=FLAT):
    """Closed body from back to front with metal rim, bevelled edges and a hole for the first screen."""
    W, H, D, rim = body["width"], body["height"], body["depth"], body["rim"]
    R = slab_radii(body)
    m = Mesh(name, fr, fold.point if fold.on else None)
    seg = q["corner"]
    steps = q["bevel"]
    metal = mats["body"].node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value > 0.5
    y = H / 2 - max(R) - H * 0.035
    antenna = body.get("edge") == "flat" and rim > 0.6 and q["small"] and metal and y > 5.8 and body["kind"] == "slab"
    bands = ((-y, -y + 0.8), (y - 0.8, y)) if antenna else ()
    fold_cuts, xcuts = fold.cuts(fold.shell) if fold.on else ((), ())
    cuts = tuple(sorted([c for b in bands for c in b] + list(fold_cuts)))
    split = (fold.axis, fold.shell, mats["band"] if fold.turn else None) if fold.on else None
    base = outline(W, H, R, seg, cuts, xcuts)

    def side(plain):
        def pick(j):
            (x0, y0), (x1, y1) = base[j], base[(j + 1) % len(base)]
            mx, my = (x0 + x1) / 2, (y0 + y1) / 2
            if fold.turn and abs((mx if fold.vertical else my) - fold.at) < fold.arc:
                return mats["band"]
            if plain is mats["body"] and abs(abs(mx) - W / 2) < 1e-6 and any(lo < my < hi for lo, hi in bands):
                return mats["band"]
            return plain

        return pick

    front = front_mat or mats["glass"]
    lip = min(0.22, D * 0.05) if glass else 0.0
    back_in = max(1.6, rim * 1.6)
    if body.get("edge") == "round":
        k = D * 0.5
        profile = [(k * 0.72 * (1 - math.cos(math.radians(a))), D / 2 + D / 2 * math.sin(math.radians(a))) for a in [90 - 180 * i / (steps * 3 + 2) for i in range(steps * 3 + 3)]]
    else:
        e = min(0.62, D * 0.12)
        profile = [(i, D - d) for i, d in reversed(bevel(e, steps, 0, 90))] + bevel(e, steps, 0, 90)
    prev = ring(m, W, H, R, D, seg, max(back_in, profile[0][0] + 0.4), cuts, xcuts=xcuts)
    m.cap(prev, mats["back"], back=True, split=split)
    for k, (i, d) in enumerate(profile):
        cur = ring(m, W, H, R, d, seg, i, cuts, xcuts=xcuts)
        flat = 0 < k and abs(profile[k - 1][0]) < 1e-6 and abs(i) < 1e-6
        polished = body.get("edge") == "flat" and not flat and k > 0 and steps > 1 and body["kind"] == "slab"
        mat = mats["back"] if k == 0 else (mats["edge"] if polished else mats["body"])
        m.strip(prev, cur, mat, side(mat) if flat or fold.turn else None)
        prev = cur
    inner = max(rim, profile[-1][0] + 0.02)
    cur = ring(m, W, H, R, 0.0, seg, inner, cuts, xcuts=xcuts)
    m.strip(prev, cur, mats["body"])
    prev = cur
    if lip:
        for i, d in ((0.03, -lip * 0.55), (0.12, -lip * 0.88), (0.34, -lip)) if steps > 1 else ((0.2, -lip),):
            cur = ring(m, W, H, R, d, seg, inner + i, cuts, xcuts=xcuts)
            m.strip(prev, cur, front)
            prev = cur
    # Bridge the outer glass edge to the screen opening.
    s = screens[0]
    rect = s["rect"]
    cx, cy = rect["x"] + rect["w"] / 2 - W / 2, H / 2 - (rect["y"] + rect["h"] / 2)
    hole = ring(m, rect["w"], rect["h"], s["radius"], -lip, seg, 0, tuple(c - cy for c in cuts), at=(cx, cy), xcuts=tuple(c - cx for c in xcuts))
    m.strip(prev, hole, front)
    m.build(parent)
    return -lip


def back_frame(fr, depth):
    """Frame of the back face, turned so u runs left to right for someone looking at the back."""
    return fr @ Matrix.Translation(Vector((0, 0, depth * MM))) @ Matrix.Rotation(math.pi, 4, "Y")


def rear_camera(kind, body, mats, q, fr, parent):
    """Original camera housings. Lenses are (x, y, radius) in units of the main lens radius."""
    if kind == "none":
        return
    W, H, D = body["width"], body["height"], body["depth"]
    r = min(6.2, min(W, H) * 0.082)
    if min(W, H) > 120 and not body.get("crease"):
        r = 5.0
    gap = 5.6
    island, lenses, flash = {
        "single": (None, [(1.5, 1.5, 1)], (3.35, 1.5)),
        "pair": (None, [(1.45, 1.45, 1), (1.45, 4.0, 1)], (1.45, 5.75)),
        "bar": ((2.75, 6.3), [(1.375, 1.43, 1), (1.375, 3.87, 1)], (1.375, 5.5)),
        "pill": ((5.6, 2.75), [(1.375, 1.375, 1)], (3.05, 1.375)),
        "stack": ((6.7, 5.0), [(2.15, 2.5, 1.42), (5.05, 1.5, 0.86), (5.05, 3.5, 0.86)], (3.75, 4.28)),
    }[kind]
    left, top = -W / 2 + gap, H / 2 - gap
    at = lambda x, y: (left + x * r, top - y * r)  # noqa: E731
    # A thin body needs a taller housing for the same optics.
    lift = 0.0 if not island else (2.2 if D < 6.2 and W < 100 else 1.35)
    m = Mesh("rear_camera", back_frame(fr, D))
    if island:
        w, h = island[0] * r, island[1] * r
        c = at(island[0] / 2, island[1] / 2)
        radius = min(w, h) / 2 if kind != "stack" else r * 1.7
        prev = ring(m, w + 0.7, h + 0.7, radius + 0.35, 0.02, q["corner"], at=c)
        for i, d in ((0.35, -0.3), *[(0.35 + i, -(lift - d)) for i, d in reversed(bevel(0.5, max(1, q["bevel"]), 0, 90))]):
            cur = ring(m, w + 0.7, h + 0.7, radius + 0.35, d, q["corner"], i, at=c)
            m.strip(prev, cur, mats["edge"])
            prev = cur
        m.cap(prev, mats["glass"] if kind == "stack" else mats["body"])
    for x, y, k in lenses:
        lens(m, *at(x, y), r * k, 0.02 - lift, mats, q, 0.6 if island else 1.15)
    lamp = material("BZ_Flash", srgb("#c9bd9f"), 0.0, 0.22)
    turned(m, *at(*flash), [(r * 0.42, 0.02 - lift), (r * 0.42, -lift - 0.1), (r * 0.34, -lift - 0.14), (r * 0.1, -lift - 0.14)], [mats["edge"], mats["edge"], lamp, lamp], max(12, q["disc"] // 2))
    m.build(parent)


def back_cover(closed, body, mats, q, fr, fold, parent):
    """The outer screen and its cameras, seen on the back of a foldable once it is open."""
    W, H, D, R = body["width"], body["height"], body["depth"], body["radius"]
    s = closed["screens"][0]
    m = Mesh("cover_glass", back_frame(fr @ fold.half(-1 if fold.vertical else 1), D))
    gap = 1.5
    if fold.vertical:
        w, h, at, r = W / 2 - 2 * gap - 0.6, H - 2 * gap, (W / 4 + 0.3, 0), (R - gap, 1.6, 1.6, R - gap)
        # The cover is on the left half and is read from outside, so its left edge is at the hinge.
        spot = lambda c: (c["cx"], H / 2 - c["cy"])  # noqa: E731
    else:
        w, h, at, r = W - 2 * gap, H / 2 - 2 * gap - 0.6, (0, H / 4 + 0.3), (R - gap, R - gap, 1.6, 1.6)
        # Closed, the hinge is at the top. Open, the same edge is in the middle.
        spot = lambda c: (W / 2 - c["cx"], c["cy"])  # noqa: E731
    prev = ring(m, w, h, r, 0.02, q["corner"], at=at)
    for i, d in ((0, -0.12), (0.16, -0.3)):
        cur = ring(m, w, h, r, d, q["corner"], i, at=at)
        m.strip(prev, cur, mats["glass"])
        prev = cur
    m.cap(prev, mats["glass"])
    for c in s.get("cutouts", []):
        x, y = spot(c)
        if c["r"] > 3:
            lens(m, x, y, c["r"], -0.29, mats, q, 0.9)
        else:
            turned(m, x, y, [(c["r"], -0.31), (c["r"] * 0.6, -0.31), (c["r"] * 0.3, -0.31)], [mats["dark"], mats["lens"], mats["lens"]], q["disc"] // 2)
    m.build(parent)


def side_parts(body, mats, q, fr, parent, fold=FLAT):
    W, H, D = body["width"], body["height"], body["depth"]
    mid = D / 2
    for i, b in enumerate(body.get("buttons", [])):
        side = b["side"]
        c = b["at"] + b["length"] / 2
        if side in ("left", "right"):
            s = 1 if side == "right" else -1
            local = Matrix(((0, 0, -s, s * W / 2), (1, 0, 0, H / 2 - c), (0, s * -1, 0, mid), (0, 0, 0, 1)))
            half = (s if fold.vertical else (1 if c < H / 2 else -1)) if fold.on else 0
        else:
            s = 1 if side == "top" else -1
            local = Matrix(((1, 0, 0, c - W / 2), (0, 0, -s, s * H / 2), (0, s, 0, mid), (0, 0, 0, 1)))
            half = ((1 if c > W / 2 else -1) if fold.vertical else s) if fold.on else 0
        local.translation *= MM
        width = min(2.7, D * 0.36)
        bar(f"button_{i}", fr @ fold.half(half) @ local, b["length"], width, width / 2, 0.5, mats["edge"], max(2, q["corner"] // 2), min(3, q["bevel"]), parent, 0.18)
    if not q["small"]:
        return
    # Charging port and speaker openings on the bottom edge. A book foldable has them on its right half.
    x0 = W / 4 if fold.on and fold.vertical else 0
    under = fr @ fold.half((1 if fold.vertical else -1) if fold.on else 0) @ Matrix(((1, 0, 0, x0 * MM), (0, 0, 1, -H / 2 * MM), (0, -1, 0, mid * MM), (0, 0, 0, 1)))
    m = Mesh("ports", under)
    tall = min(3.1, D * 0.46)
    port = ring(m, 8.9, tall, tall / 2, -0.02, 6)
    hole = ring(m, 8.9, tall, tall / 2, -0.02, 6, 0.28)
    m.strip(port, hole, mats["edge"])
    m.cap(hole, mats["dark"])
    if D > 4.4 and W < 120 or fold.on:
        for s in (-1, 1):
            for k in range(5):
                m.cap(disc(m, s * (12 + k * 2.3), 0, min(0.72, D * 0.12), -0.02, 14), mats["dark"])
    m.build(parent)


def fold_marks(body, mats, q, fr, parent):
    """Hinge line of a flat open foldable, and the gap and hinge cover of a closed one."""
    W, H, D = body["width"], body["height"], body["depth"]
    if body.get("crease") and body["crease"].get("angle", 180) == 180:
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
        R = slab_radii(body)
        m = Mesh("seam", fr)
        m.strip(ring(m, W + 0.03, H + 0.03, R, D / 2 + 0.2, 16), ring(m, W + 0.03, H + 0.03, R, D / 2 - 0.2, 16), mats["dark"])
        m.build(parent)
    if body.get("spine"):
        # A half-round metal cover that runs along the hinge between the two halves.
        spine = body["spine"]
        long, r = (H, spine["radius"]) if spine["side"] == "left" else (W, spine["radius"])
        length, width = long - 2 * r - 1.2, D * 0.52
        m = Mesh("spine", fr)
        n = 10 if q["small"] else 4
        rows = []
        for i in range(n + 1):
            a = math.pi * i / n
            out, d = 0.85 * math.sin(a), D / 2 - width / 2 * math.cos(a)
            rows.append([(-W / 2 - out, t, d) if spine["side"] == "left" else (t, H / 2 + out, d) for t in (length / 2, -length / 2)])
        ids = [m.add(p) for p in rows]
        flip = spine["side"] == "top"
        for a, b in zip(ids, ids[1:]):
            quad = (a[0], a[1], b[1], b[0])
            m.face(quad[::-1] if flip else quad, mats["edge"])
        for k in (0, 1):
            end = [i[k] for i in ids]
            m.face(end if (k == 0) == flip else end[::-1], mats["edge"])
        m.build(parent)


def build_slab(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, D = body["width"], body["height"], body["depth"]
    fold = Fold(body, q)
    fr = UPRIGHT(-D / 2)
    lift = H / 2
    if fold.turn:
        lift = 0.0
        if not fold.vertical:
            # Lay the lower half on the table; the upper half leans back.
            fr = Matrix.Rotation(-(math.pi / 2 - fold.turn / 2), 4, "X") @ fr
        low = min((fr @ (Vector(fold.point(u, v, d)) * MM)).z for u in (-W / 2, W / 2) for v in (-H / 2, fold.at if not fold.vertical else 0, H / 2) for d in (0, D))
        fr = Matrix.Translation(Vector((0, 0, -low))) @ fr
    parent["bz_lift"] = lift * MM
    front = mats["body"] if body.get("front") == "matte" else None
    d = slab_shell("body", body, pose["screens"], mats, q, fr, parent, glass=True, front_mat=front, fold=fold)
    corners = {}
    s = pose["screens"][0]
    _, corners[s["id"]], strips = add_screen(s, W, H, fr, d, q, parent, fold)
    if strips:
        corners[s["id"] + ":strips"] = strips
    # Cameras in the screen always sit in the upper or right half.
    held = fr @ fold.half(1) if fold.on else fr
    add_cutouts(s, W, H, held, d, mats, q, parent)
    if body.get("speaker") and q["small"]:
        m = Mesh("earpiece", held)
        sp = body["speaker"]
        m.cap(ring(m, sp["w"], sp["h"], sp["h"] / 2, d - 0.006, 6, at=(0, H / 2 - body["rim"] - 0.28 - sp["h"] / 2)), mats["dark"])
        m.build(parent)
    if body.get("key"):
        # Front key of a classic phone: a shallow groove around a flush plate.
        k = body["key"]
        below = rect_bottom(s)
        m = Mesh("front_key", fr)
        at = (0, H / 2 - (below + (H - below) / 2))
        a = ring(m, k["w"], k["h"], k["h"] / 2, d - 0.01, q["corner"], at=at)
        b = ring(m, k["w"], k["h"], k["h"] / 2, d - 0.01, q["corner"], 0.32, at=at)
        m.strip(a, b, mats["edge"])
        m.cap(b, mats["glass"])
        m.build(parent)
    side_parts(body, mats, q, fr, parent, fold)
    fold_marks(body, mats, q, fr, parent)
    rear_camera(body.get("rearCamera", "none"), body, mats, q, fr @ fold.half(1) if fold.on else fr, parent)
    closed = next((p for p in device["poses"] if p["body"].get("spine")), None)
    if fold.on and closed:
        back_cover(closed, body, mats, q, fr, fold, parent)
    return corners


def rect_bottom(screen):
    return screen["rect"]["y"] + screen["rect"]["h"]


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


def rod(name, fr, radius, length, mat, seg, parent):
    """A plain cylinder along the frame's u axis, centred on its origin."""
    m = Mesh(name, fr)
    ends = [m.add([(x, radius * math.cos(2 * math.pi * i / seg), radius * math.sin(2 * math.pi * i / seg)) for i in range(seg)]) for x in (-length / 2, length / 2)]
    m.strip(ends[1], ends[0], mat)
    m.cap(ends[1], mat, back=True)
    m.cap(ends[0], mat)
    return m.build(parent, sharp=50)


def tube(name, path, radius, mat, seg, parent):
    """Round bar along a path of (x, y, z) points in millimetres."""
    m = Mesh(name)
    pts = [Vector(p) for p in path]
    side = None
    rows = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if side is None:
            side = t.orthogonal().normalized()
        side = (side - t * side.dot(t)).normalized()
        up = t.cross(side)
        rows.append(m.add([tuple(p + side * radius * math.cos(2 * math.pi * k / seg) + up * radius * math.sin(2 * math.pi * k / seg)) for k in range(seg)]))
    for a, b in zip(rows, rows[1:]):
        m.strip(b, a, mat)
    m.cap(rows[0], mat, back=True)
    m.cap(rows[-1], mat)
    return m.build(parent, sharp=60)


def rounded(points, radius, steps):
    """Replace the inner corners of a polyline with arcs."""
    pts = [Vector(p) for p in points]
    out = [pts[0]]
    for a, b, c in zip(pts, pts[1:], pts[2:]):
        u, v = (a - b).normalized(), (c - b).normalized()
        half = u.angle(v) / 2
        r = min(radius, min((a - b).length, (c - b).length) * 0.49 * math.tan(half))
        t = r / math.tan(half)
        centre = b + (u + v).normalized() * (r / math.sin(half))
        p, q = b + u * t - centre, b + v * t - centre
        full = p.angle(q)
        for i in range(steps + 1):
            f = i / steps
            out.append(centre + (p * math.sin((1 - f) * full) + q * math.sin(f * full)) / math.sin(full))
    return [tuple(p) for p in [*out, pts[-1]]]


def edge_openings(name, fr, width, x, y, count, step, mats, parent, at_left=True):
    """Ports on the left or right edge of a laptop base, `y` towards the hinge and `x` below the deck."""
    s = -1 if at_left else 1
    ports = Mesh(name, fr @ Matrix(((0, 0, -s, s * (width / 2 + 0.02) * MM), (-1, 0, 0, y * MM), (0, -1, 0, x * MM), (0, 0, 0, 1))) if at_left else fr @ Matrix(((0, 0, -s, s * (width / 2 + 0.02) * MM), (1, 0, 0, y * MM), (0, -1, 0, x * MM), (0, 0, 0, 1))))
    for k in range(count):
        o = ring(ports, 8.9, 3.0, 1.45, 0, 6, at=(k * step, 0))
        i = ring(ports, 8.9, 3.0, 1.45, 0, 6, 0.3, at=(k * step, 0))
        ports.strip(o, i, mats["edge"])
        ports.cap(i, mats["dark"])
    ports.build(parent)


def build_base(device, body, fr, mats, q, parent):
    """Keyboard half of a laptop, in deck space: v points to the hinge, d into the body."""
    W, deck, base, R = body["width"], body["deck"], body["baseDepth"], body["radius"]
    seg = q["corner"]
    m = Mesh("base", fr)
    foot = 2.6
    speakers = body.get("speakers", False)
    kw = min(W - (66 if speakers else 30), 277)
    kd = kw / 14.5 * 5.62
    gap = kw / 14.5 * 0.135
    well_w, well_h = kw + gap + 0.8, kd + gap + 0.8
    well_y = deck / 2 - 17 - well_h / 2
    prev = ring(m, W, deck, R, base, seg, foot * 1.5)
    m.cap(prev, mats["body"], back=True)
    steps = max(2, q["bevel"] * 2)
    # A deep base curves in towards its feet; a thin one is a plain slab with a wedge.
    under = [(foot * 1.5 * (1 - math.sin(math.radians(a))), base - (base * 0.62) * (1 - math.cos(math.radians(a)))) for a in [90 * i / steps for i in range(1, steps + 1)]]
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
    build_keyboard(fr @ Matrix.Translation(Vector((0, (well_y + kd / 2) * MM, 0))), kw, mats, q, parent)
    # Trackpad: a dark seam around a plate level with the deck.
    pad_w, pad_h = W * 0.42, (deck - 17 - well_h) * 0.8
    pad_y = -deck / 2 + (deck - 17 - well_h) * 0.5
    p = Mesh("trackpad", fr)
    a = ring(p, pad_w, pad_h, 3.4, -0.012, max(3, seg // 2), at=(0, pad_y))
    b = ring(p, pad_w, pad_h, 3.4, -0.012, max(3, seg // 2), 0.22, at=(0, pad_y))
    p.strip(a, b, mats["dark"])
    p.cap(b, material("BZ_Trackpad_" + device["id"] + mats["body"].name, mats["body"].node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value, 0.65, 0.42))
    p.build(parent)
    if speakers and q["small"]:
        # Rows of small round openings on both sides of the keyboard.
        g = Mesh("speakers", fr)
        columns, pitch = 5, 2.7
        rows = int(well_h / pitch)
        for side in (-1, 1):
            x0 = side * (well_w / 2 + (W / 2 - well_w / 2) / 2)
            for c in range(columns):
                for r in range(rows):
                    g.cap(disc(g, x0 + (c - (columns - 1) / 2) * pitch, well_y + (r - (rows - 1) / 2) * pitch, 0.62, -0.012, 6), mats["dark"])
        g.build(parent)
    if q["small"]:
        # Finger scoop, front edge.
        s = Mesh("scoop", fr @ Matrix(((1, 0, 0, 0), (0, 0, 1, (-deck / 2 - 0.02) * MM), (0, -1, 0, 1.6 * MM), (0, 0, 0, 1))))
        s.cap(ring(s, W * 0.17, 1.9, 0.9, 0, 6), mats["dark"])
        s.build(parent)
        edge_openings("ports_left", fr, W, base * 0.3, deck / 2 - 24, 2, 17, mats, parent)
        edge_openings("ports_right", fr, W, base * 0.3, deck / 2 - 24, 1, -17, mats, parent, at_left=False)
        # Feet under the base.
        for k, (x, y) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
            at = Matrix.Translation(Vector((x * (W / 2 - 26) * MM, y * (deck / 2 - 22) * MM, base * MM))) @ Matrix.Rotation(math.pi, 4, "X")
            bar(f"rubber_foot_{k}", fr @ at, 34, 5, 2.4, 0.9, mats["dark"], 4, 1, parent, 0.3)


def build_laptop(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, deck, base = body["width"], body["height"], body["deck"], body["baseDepth"]
    R, thick = body["radius"], body["lidDepth"]
    tent = body["hinge"] > 180
    if tent:
        # Standing like an A: the screen faces the viewer, the keyboard faces away.
        lean = math.radians((360 - body["hinge"]) / 2)
        reach, top = 3.0, (H + 3.0) * math.cos(lean)
        rear = math.acos(min(0.999, top / (deck + reach)))
        apex = Vector((0, 0, top + thick * math.sin(lean)))
        v = Vector((0, -math.sin(lean), -math.cos(lean)))
        out = Vector((0, -math.cos(lean), math.sin(lean)))
        lid = frame(apex + v * (H / 2 + reach) + out * (thick + 0.8), (-1, 0, 0), v)
        vb = Vector((0, -math.sin(rear), math.cos(rear)))
        up = Vector((0, math.cos(rear), math.sin(rear)))
        fr = frame(apex - vb * (deck / 2 + reach) + up * (base + 0.8), (-1, 0, 0), vb)
    else:
        lift = 0.9 if q["small"] else 0.0
        fr = frame((0, 0, base + lift), (1, 0, 0), (0, 1, 0))
        t = math.radians(body["hinge"] - 90)
        v = Vector((0, math.sin(t), math.cos(t)))
        hinge = Vector((0, deck / 2 - 6.2, base + lift + 1.4))
        lid = frame(hinge + v * (H / 2 + 0.6), (1, 0, 0), v)
    build_base(device, body, fr, mats, q, parent)
    lid_body = {"kind": "lid", "width": W, "height": H, "depth": thick, "radius": R, "rim": body["rim"], "edge": "flat"}
    d = slab_shell("lid", lid_body, pose["screens"], dict(mats, back=mats["body"]), q, lid, parent)
    corners = {}
    s = pose["screens"][0]
    _, corners[s["id"]], _ = add_screen(s, W, H, lid, d, q, parent, flip=tent)
    if body.get("camera", True) and q["small"]:
        c = Mesh("webcam", lid)
        turned(c, 0, H / 2 - (body["rim"] + s["rect"]["y"]) / 2, [(0.95, d - 0.01), (0.6, d - 0.012), (0.3, d - 0.012)], [mats["dark"], mats["lens"], mats["lens"]], 18)
        c.build(parent)
    seg = max(12, q["disc"] // 2)
    if body.get("hinges") == "pair":
        # Two exposed barrels, so the lid can travel all the way round.
        axis = apex + Vector((0, 0, -1.2)) if tent else Vector((0, deck / 2 - 1.2, base + lift + 0.6))
        for x in (-1, 1):
            rod(f"hinge_{x}", frame(axis + Vector((x * W * 0.31, 0, 0)), (1, 0, 0), (0, 0, 1)), 3.4 if not tent else 4.6, 38, mats["edge"], seg, parent)
    else:
        back = Vector((0, math.cos(t), -math.sin(t)))
        rod("hinge", frame(hinge + back * 1.6, (1, 0, 0), (0, 0, 1)), 3.1, W * 0.84, mats["dark"], seg, parent)
    parent["bz_lift"] = 0.0
    return corners


def desk_set(mats, q, parent, front):
    """A blank keyboard and mouse in front of a desktop computer."""
    kw, plate_w, plate_h, tall = 277, 291, 116, 7.0
    tilt = Matrix.Rotation(math.radians(3.2), 4, "X")
    y = front - plate_h / 2
    fr = Matrix.Translation(Vector((-46 * MM, y * MM, 0))) @ tilt @ frame((0, 0, tall + 3.6), (1, 0, 0), (0, 1, 0))
    m = Mesh("keyboard_plate", fr)
    seg = q["corner"]
    prev = ring(m, plate_w, plate_h, 7, tall, seg, 0.8)
    m.cap(prev, mats["body"], back=True)
    for i, d in ((0, tall - 0.8), *bevel(0.7, max(1, q["bevel"]), 0, 90)):
        cur = ring(m, plate_w, plate_h, 7, d, seg, i)
        m.strip(prev, cur, mats["body"])
        prev = cur
    m.cap(prev, mats["body"])
    m.build(parent)
    keys = fr @ Matrix.Translation(Vector((0, kw / 14.5 * 2.81 * MM, -1.25 * MM)))
    build_keyboard(keys, kw, mats, q, parent)
    # Mouse: stacked outlines that shrink over a dome, higher at the back.
    fr = frame((172, y, 0), (1, 0, 0), (0, 1, 0))
    m = Mesh("mouse", fr)
    n = 14 if q["small"] else 6
    prev = ring(m, 58, 106, 29, 0, seg, 1.6)
    m.cap(prev, mats["dark"], back=True)
    for i in range(n + 1):
        a = math.pi / 2 * i / n
        k = math.cos(a) ** 0.62 if i < n else 0.0
        z = 6 + 27 * math.sin(a)
        if i == n:
            cur = m.add([(0, 4, -33.0)] * len(prev))
            break
        w, h = 61 * k, 109 * k
        cur = m.add([(x, yy + 4 * math.sin(a), -(z - 5.5 * math.sin(a) * max(0.0, -yy / 54.5))) for x, yy in outline(w, h, w / 2, seg)])
        m.strip(prev, cur, mats["body"])
        prev = cur
    m.cap(prev, mats["body"])
    m.build(parent, sharp=60)
    if q["small"]:
        rod("wheel", frame((172, y + 26, 27.2), (1, 0, 0), (0, 0, 1)), 5.2, 5.5, mats["dark"], 24, parent)


def build_display(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, D = body["width"], body["height"], body["depth"]
    st = body["stand"]
    lift = st["drop"]
    fr = frame((0, -D / 2, lift + H / 2), (1, 0, 0), (0, 0, 1))
    thick = D * 0.45
    panel = {"kind": "panel", "width": W, "height": H, "depth": thick, "radius": body["radius"], "rim": body["rim"], "edge": "flat"}
    d = slab_shell("panel", panel, pose["screens"], dict(mats, back=mats["body"]), q, fr, parent)
    corners = {}
    s = pose["screens"][0]
    _, corners[s["id"]], _ = add_screen(s, W, H, fr, d, q, parent)
    parent["bz_lift"] = 0.0
    back = back_frame(fr, 0)
    seg = q["corner"]
    # Electronics housing behind the panel, with a vent near its top.
    hw, hh, hr = (W * 0.62, H * 0.56, 16) if not body.get("grille") else (W * 0.9, H * 0.82, 24)
    m = Mesh("housing", fr)
    prev = ring(m, hw, hh, hr, D, seg, 6)
    m.cap(prev, mats["body"], back=True)
    for i in range(1, 4):
        a = math.radians(30 * i)
        cur = ring(m, hw, hh, hr, D - 6 * (1 - math.cos(a)), seg, 6 * (1 - math.sin(a)))
        m.strip(prev, cur, mats["body"])
        prev = cur
    m.strip(prev, ring(m, hw + 14, hh + 14, hr + 7, thick - 0.05, seg), mats["body"])
    m.build(parent)
    if q["small"]:
        v = Mesh("vents", back)
        count = int(hw * 0.5 / 7)
        for i in range(count):
            v.cap(ring(v, 2.2, 11, 1.1, -D - 0.03, 4, at=((i - (count - 1) / 2) * 7, hh / 2 - 22)), mats["dark"])
        v.build(parent)
    if body.get("grille"):
        # Speaker bar across the chin.
        below = rect_bottom(s)
        chin = H - below
        g = Mesh("grille", fr)
        y = H / 2 - below - chin * 0.52
        width = s["rect"]["w"] * 0.985
        if q["small"]:
            pitch = 4.2
            n = int(width / pitch)
            for r in range(5):
                for i in range(n - r % 2):
                    x = (i - (n - 1 - r % 2) / 2) * pitch
                    g.cap(disc(g, x, y + (r - 2) * pitch * 0.866, 1.25, d - 0.02, 6), mats["grille"])
        else:
            g.cap(ring(g, width, 18, 2, d - 0.02, 3, at=(0, y)), mats["dark"])
        g.build(parent)
        if q["small"]:
            c = Mesh("webcam", fr)
            turned(c, 0, H / 2 - (body["rim"] + s["rect"]["y"]) / 2, [(1.7, d - 0.01), (1.1, d - 0.02), (0.5, d - 0.02)], [mats["dark"], mats["lens"], mats["lens"]], 20)
            c.build(parent)
    foot_t = max(4.0, W * 0.0085)
    few = max(3, seg // 2)
    if st["type"] == "blade":
        # The neck starts inside the back of the housing, never in front of it.
        top = lift + H * 0.5 + 34
        near = D / 2 - 1.5
        n = Mesh("neck", frame((0, near, top / 2 + foot_t * 0.25), (1, 0, 0), (0, 0, 1)))
        nh = top - foot_t * 0.5
        a = ring(n, st["neck"], nh, 5, 10, few, 1.2)
        n.cap(a, mats["body"], back=True)
        for i, dd in ((0.35, 9.65), (0, 8.8), (0, 1.2), (0.35, 0.35), (1.2, 0)):
            c = ring(n, st["neck"], nh, 5, dd, few, i)
            n.strip(a, c, mats["body"])
            a = c
        n.cap(a, mats["body"])
        n.build(parent)
        # Mounting collar and cable opening.
        bar("collar", back_frame(frame((0, near + 0.5, lift + H * 0.5), (1, 0, 0), (0, 0, 1)), 0), st["neck"] * 1.5, st["neck"] * 1.5, 9, 4.5, mats["body"], few, min(3, q["bevel"]), parent, 1.0)
        if q["small"]:
            hole = Mesh("cable_hole", back_frame(frame((0, near + 10.02, lift * 0.55), (1, 0, 0), (0, 0, 1)), 0))
            o = disc(hole, 0, 0, st["neck"] * 0.24, -0.02, 40)
            i = disc(hole, 0, 0, st["neck"] * 0.21, -0.02, 40)
            hole.strip(o, i, mats["edge"])
            hole.cap(i, mats["dark"])
            hole.build(parent)
        fr_foot = frame((0, D * 0.12, 0), (1, 0, 0), (0, 1, 0))
        bar("foot", fr_foot, st["footWidth"], st["footDepth"], min(22, st["footDepth"] * 0.12), foot_t, mats["body"], seg, q["bevel"], parent, min(1.6, foot_t * 0.4))
    elif st["type"] == "loop":
        # One round bar: down behind the panel, forward along the table and back up.
        r = st["neck"] / 2
        x, rear, near = st["footWidth"] / 2, st["footDepth"] * 0.52, -st["footDepth"] * 0.48
        high = lift + H * 0.34
        path = [(-x, D / 2 - r * 0.6, high), (-x, rear, r), (-x, near, r), (x, near, r), (x, rear, r), (x, D / 2 - r * 0.6, high)]
        tube("loop", rounded(path, 26, 10 if q["small"] else 4), r, mats["edge"], 24 if q["small"] else 8, parent)
        for sx in (-1, 1):
            bar(f"clamp_{sx}", back_frame(frame((sx * x, D / 2 - 0.5, high - 9), (1, 0, 0), (0, 0, 1)), 0), 24, 42, 8, r * 2 + 1.5, mats["body"], few, min(3, q["bevel"]), parent, 1.0)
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
    if body.get("deskSet"):
        desk_set(mats, q, parent, -max(st["footDepth"] * 0.48, D) - 34)
    return corners


def build_watch(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, D, R, rim = body["width"], body["height"], body["depth"], body["radius"], body["rim"]
    fr = UPRIGHT(-D / 2)
    seg = q["corner"] * 2
    m = Mesh("body", fr)
    steps = q["bevel"] * 3
    # Sensor dome on the back, then the case, then a bezel around the glass.
    small = min(W, H)
    prev = ring(m, W - small * 0.36, H - small * 0.36, max(R - small * 0.18, small * 0.2), D + 1.3, seg, 1.2)
    m.cap(prev, mats["lens"], back=True)
    for inset, d in ((0.3, D + 1.0), (0, D + 0.3), (0, D)):
        cur = ring(m, W - small * 0.36, H - small * 0.36, max(R - small * 0.18, small * 0.2), d, seg, inset)
        m.strip(prev, cur, mats["glass"])
        prev = cur
    cur = ring(m, W, H, R, D, seg, 3.4)
    m.strip(prev, cur, mats["edge"])
    prev = cur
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
    _, c, _ = add_screen(s, W, H, fr, -lip, dict(q, corner=seg), parent)
    if body.get("crown", True):
        # The crown sits on a short collar that reaches into the case.
        side = frame((W / 2 - 1.2, 0, H * 0.115), (0, 1, 0), (0, 0, 1))
        k = Mesh("crown", side)
        rr = min(H * 0.085, D * 0.36)
        turned(k, 0, 0, [(rr * 0.72, 0), (rr * 0.72, -1.7), (rr * 0.96, -1.75), (rr, -1.95), (rr, -3.3), (rr * 0.92, -3.6), (rr * 0.5, -3.68), (rr * 0.45, -3.55)], [mats["body"]] * 3 + [mats["edge"]] * 5, q["disc"])
        if q["small"]:
            ridges = 30
            for i in range(ridges):
                a = 2 * math.pi * i / ridges
                g = [((rr + 0.03) * math.cos(a + da), (rr + 0.03) * math.sin(a + da), dd) for da, dd in ((-0.03, -2.05), (0.03, -2.05), (0.03, -3.2), (-0.03, -3.2))]
                k.face(k.add(g), mats["dark"])
        k.build(parent)
        bar("button_0", frame((W / 2 - 1.3, 0, -H * 0.17), (0, 0, 1), (0, -1, 0)), H * 0.2, min(3.4, D * 0.3), min(1.7, D * 0.15), 2.1, mats["body"], 6, min(3, q["bevel"]), parent, 0.35)
    # The strap is closed, as if worn: an oval behind the case.
    sw, t = body["strapWidth"], 2.5
    b, a = H / 2 + 9.5, H * 0.6
    start = math.asin((H / 2 - 2.4) / b)
    yc = 1.2 + a * math.cos(start)
    n = 64 if q["small"] else 22
    style = body.get("strap", "sport")

    def at(f, off):
        """Point and outward normal on the oval; f runs 0..1 from the top of the case round to the bottom."""
        ang = start + (2 * math.pi - 2 * start) * f
        y, z = yc - a * math.cos(ang), b * math.sin(ang)
        ny, nz = -math.cos(ang) / a, math.sin(ang) / b
        k = math.hypot(ny, nz)
        return y + ny / k * off, z + nz / k * off, (ny / k, nz / k)

    def band(name, f0, f1, off, wide, count, mat, thick=t, tip=False):
        g = Mesh(name)
        prev = None
        e = 0.7
        for i in range(count + 1):
            f = f0 + (f1 - f0) * i / count
            half = wide(f) / 2
            if tip and f > f1 - 0.03:
                half *= math.sqrt(max(0.05, 1 - ((f - (f1 - 0.03)) / 0.03) ** 2))
            sec = [(-half, off + e), (-half, off + thick - e), (-half + e, off + thick), (half - e, off + thick), (half, off + thick - e), (half, off + e), (half - e, off), (-half + e, off)]
            cur = g.add([(x, *at(f, k)[:2]) for x, k in sec])
            if prev:
                g.strip(cur, prev, mat)
            else:
                g.cap(cur, mat)
            prev = cur
        g.cap(prev, mat, back=True)
        return g.build(parent, sharp=50)

    width = lambda f: sw * (1 - 0.18 * min(1.0, 2.2 * min(f, 1 - f)))  # noqa: E731
    band("strap", 0.0, 1.0, -t / 2, width, n, mats["strap"])
    if q["small"]:
        # Overlapping tail with a buckle on the outside, near the bottom.
        tail = lambda f: width(f) - 0.4  # noqa: E731
        band("strap_tail", 0.50, 0.72, t / 2 + 0.05, tail, 26, mats["strap"], 2.0, tip=True)
        y, z, nrm = at(0.53, t / 2 + 1.1)
        w0 = width(0.53)
        tangent = Vector((0, nrm[1], -nrm[0]))
        fb = frame((0, y, z), (1, 0, 0), tangent)
        k = Mesh("buckle", fb)
        outer = ring(k, w0 + 5, 9, 2.4, -1.6, 6)
        inner = ring(k, w0 + 5, 9, 2.4, -1.6, 6, 1.6)
        outer2 = ring(k, w0 + 5, 9, 2.4, 1.6, 6)
        inner2 = ring(k, w0 + 5, 9, 2.4, 1.6, 6, 1.6)
        for p0, p1 in ((outer2, outer), (outer, inner), (inner, inner2), (inner2, outer2)):
            k.strip(p0, p1, mats["edge"])
        k.build(parent)
        holes = Mesh("strap_holes")
        for i in range(6):
            f = 0.6 + i * 0.026
            y, z, nrm = at(f, t / 2 + 2.08)
            tv = Vector((0, nrm[1], -nrm[0]))
            pts = []
            for j in range(12):
                p = Vector((0, y, z)) + Vector((1, 0, 0)) * 1.0 * math.cos(math.pi * j / 6) + tv * 1.0 * math.sin(math.pi * j / 6)
                pts.append(tuple(p))
            holes.cap(holes.add(pts), mats["dark"], back=True)
        holes.build(parent)
    if style == "stitched":
        # Lugs hold the strap, and two rows of stitches run along it.
        for sz in (1, -1):
            for sx in (1, -1):
                lug_x = sx * (sw / 2 + 1.75)
                rows = []
                g = Mesh(f"lug_{sx}_{sz}")
                for i in range(7):
                    f = i / 6
                    z, y = H / 2 - 6.5 + 10.5 * f, D * 0.02 + 5.2 * f * f - 0.6
                    hw, tall = 1.55, 3.6 - 1.5 * f
                    rows.append(g.add([(lug_x + dx * hw, y + dy * tall, sz * z) for dx, dy in ((-1, -0.5), (1, -0.5), (1, 0.5), (-1, 0.5))]))
                order = rows if sz > 0 else rows[::-1]
                for r0, r1 in zip(order, order[1:]):
                    g.strip(r0, r1, mats["body"])
                g.cap(order[-1], mats["body"])
                g.cap(order[0], mats["body"], back=True)
                g.build(parent, sharp=60)
        if q["small"]:
            thread = Mesh("stitches")
            count = 58
            for i in range(count):
                f = 0.035 + 0.93 * i / (count - 1)
                if 0.49 < f < 0.73:
                    continue
                for sx in (-1, 1):
                    x = sx * (width(f) / 2 - 1.9)
                    y0, z0, _ = at(f, t / 2 + 0.03)
                    y1, z1, _ = at(f + 0.0085, t / 2 + 0.03)
                    quad = [(x - 0.17, y0, z0), (x + 0.17, y0, z0), (x + 0.17, y1, z1), (x - 0.17, y1, z1)]
                    thread.face(thread.add(quad[::-1]), mats["thread"])
            thread.build(parent)
    parent["bz_lift"] = (b + t / 2) * MM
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
