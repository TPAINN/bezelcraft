"""Parametric device builders shared by the model export and the plate renderer.

Input is a catalog/devices/*.json file, so a model can never disagree with the
2D frame. Specs are in millimetres; Blender and glTF use metres.

Local construction space is (u, v, d): u right, v up, d away from the viewer.
Every part is a stack of rounded-rectangle rings with matching vertex counts,
which keeps the topology clean and the silhouettes smooth.
"""
import functools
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
HIGH = {"corner": 40, "bevel": 9, "disc": 72, "key_corner": 6, "key_bevel": True, "small": True, "cover": True}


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
        "back": material("BZ_Back" + tag, srgb(finish.get("back") or mix(finish["body"], finish["light"], 0.16)), 0.0, 0.34, coat=0.25, coat_roughness=0.3),
        "glass": material("BZ_Glass" + tag, srgb(finish["bezel"]), 0.0, 0.07),
        "dark": material("BZ_Dark", srgb("#0c0c0d"), 0.0, 0.55),
        "cut": material("BZ_Cut" + tag, srgb(finish["bezel"]), 0.0, 0.07),
        "band": material("BZ_Band" + tag, srgb(mix(finish["body"], finish["shade"], 0.55)), 0.0, 0.5),
        "key": material("BZ_Key", srgb("#141416"), 0.0, 0.52),
        "lens": material("BZ_Lens", srgb("#07080c"), 0.0, 0.04, coat=1.0),
        "barrel": material("BZ_Barrel", srgb("#131315"), 0.0, 0.4),
        "coating": material("BZ_Coating", srgb("#0e101b"), 0.2, 0.08),
        "strap": material("BZ_Strap" + tag, srgb(finish.get("accent", "#1b1b1d")), 0.0, 0.62),
        "thread": material("BZ_Thread", srgb("#b9b2a4"), 0.0, 0.8),
        "grille": material("BZ_Grille", srgb("#2c2c30"), 0.0, 0.7),
        "legend": material("BZ_Legend", srgb("#d9d9dc"), 0.0, 0.6),
        "contact": material("BZ_Contact", srgb("#d8b878"), 1.0, 0.25),
        "light": material("BZ_Light", srgb("#eef1f5"), 0.0, 0.4),
        "plate": material("BZ_Plate", srgb("#aeb0b5"), 1.0, 0.12),
        "electrode": material("BZ_Electrode", srgb("#3b3c42"), 0.9, 0.24),
        "chassis": material("BZ_Chassis", srgb("#1b1c1f"), 0.0, 0.5),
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


class Soft(float):
    """A corner radius that also knows how gradually the corner turns (0 to 1)."""

    s = 0.0


def soft(r, s=0.0):
    out = Soft(max(0.0, r))
    out.s = s or 0.0
    return out


def shrink(q, inset):
    """The same corner, moved inwards by `inset`, so the border keeps its width all the way round."""
    s = getattr(q, "s", 0.0)
    r = max(0.0, q - inset)
    return soft(r, min(1.0, ((1 + s) * q - inset) / r - 1) if s and r > 0 else 0.0)


@functools.lru_cache(maxsize=None)
def corner(r, s, seg):
    """Points of one corner as (in from the side, down from the top), side first. Same formula as frame.ts."""
    if r < 1e-6:
        return ((0.0, 0.0),) * (seg + 1)
    fine = 120
    k = (1 + s) * r
    turn = math.radians(45) * s
    c = r * math.tan(turn / 2) * math.cos(turn)
    d = c * math.tan(turn)
    b = (k - math.sin(math.radians(45) - turn) * r * math.sqrt(2) - c - d) / 3
    p = [(0, k), (0, k - 2 * b), (0, k - 3 * b), (d, k - 3 * b - c)]
    pts = []
    if s:
        for i in range(fine):
            t, u = i / fine, 1 - i / fine
            pts.append(tuple(u**3 * p[0][j] + 3 * u * u * t * p[1][j] + 3 * u * t * t * p[2][j] + t**3 * p[3][j] for j in (0, 1)))
    for i in range(fine + 1):
        a = turn + (math.pi / 2 - 2 * turn) * i / fine
        pts.append((r - r * math.cos(a), r - r * math.sin(a)))
    if s:
        pts += [(y, x) for x, y in reversed(pts[:fine])]
    # Spread the points by both length and direction: straight parts stay cheap, tight parts stay round.
    dist, bend, last = [0.0], [0.0], None
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        a = math.atan2(y0 - y1, x1 - x0)
        dist.append(dist[-1] + math.hypot(x1 - x0, y1 - y0))
        bend.append(bend[-1] + (abs(a - last) if last is not None else 0.0))
        last = a
    want = [0.4 * x / dist[-1] + 0.6 * y / bend[-1] for x, y in zip(dist, bend)]
    out, j = [], 0
    for i in range(seg + 1):
        while j < len(want) - 1 and want[j] < i / seg - 1e-9:
            j += 1
        out.append(pts[j])
    out[0], out[-1] = pts[0], pts[-1]
    return tuple(out)


def outline(w, h, r, seg, cuts=(), xcuts=()):
    """Anticlockwise rounded rectangle about the origin.

    `r` is one radius or (top right, top left, bottom left, bottom right).
    `cuts` adds points on the left and right sides, `xcuts` on the top and
    bottom. A cut that would fall on a corner moves to the end of the straight.
    """
    room = min(w, h) / 2 - 1e-4
    rs = []
    for q in r if isinstance(r, (tuple, list)) else (r,) * 4:
        size = max(0.02, min(q, room))
        rs.append(soft(size, min(getattr(q, "s", 0.0), max(0.0, room / size - 1))))
    ks = [q * (1 + q.s) for q in rs]

    def along(values, lo, hi):
        vals = sorted(values)
        return [min(max(c, lo + 1e-3 * (i + 1)), hi - 1e-3 * (len(vals) - i)) for i, c in enumerate(vals)]

    pts = [(w / 2, c) for c in along(cuts, -h / 2 + ks[3], h / 2 - ks[0])]
    place = (
        lambda a, b: (w / 2 - a, h / 2 - b),
        lambda a, b: (-w / 2 + b, h / 2 - a),
        lambda a, b: (-w / 2 + a, -h / 2 + b),
        lambda a, b: (w / 2 - b, -h / 2 + a),
    )
    for i in range(4):
        if i == 1:
            pts += [(c, h / 2) for c in reversed(along(xcuts, -w / 2 + ks[1], w / 2 - ks[0]))]
        if i == 2:
            pts += [(-w / 2, c) for c in reversed(along(cuts, -h / 2 + ks[2], h / 2 - ks[1]))]
        if i == 3:
            pts += [(c, -h / 2) for c in along(xcuts, -w / 2 + ks[2], w / 2 - ks[3])]
        pts += [place[i](a, b) for a, b in corner(float(rs[i]), rs[i].s, seg)]
    return pts


def ring(mesh, w, h, r, d, seg, inset=0.0, cuts=(), at=(0, 0), xcuts=()):
    rs = tuple(shrink(q, inset) for q in r) if isinstance(r, (tuple, list)) else shrink(r, inset)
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
        self.band = True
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


class Curve(Fold):
    """A screen bent round one wide cylinder in front of it. Lengths along the screen stay true."""

    def __init__(self, radius, width, small):
        self.on, self.vertical, self.axis, self.band = True, True, 0, False
        self.R = radius
        self.turn, self.arc, self.at = width / radius, 0.0, 0.0
        n = 40 if small else 14
        self.bends = [width * (i / n - 0.5) for i in range(1, n)]
        self.shell = self.bends

    def point(self, u, v, d):
        a = u / self.R
        return ((self.R + d) * math.sin(a), v, -self.R + (self.R + d) * math.cos(a))

    def half(self, side):
        return Matrix.Identity(4)


class Grip(Fold):
    """An e-reader with a thick strip on the right. The front stays flat; the back steps down to the thin side."""

    KEEP = 1.4

    def __init__(self, body, small):
        self.on, self.vertical, self.axis, self.band = True, True, 0, False
        self.turn, self.arc = 0.0, 0.0
        g = body["grip"]
        self.D, self.thin = body["depth"], g["depth"]
        self.edge = body["width"] / 2 - g["width"]
        self.ramp = 11.0
        self.at = self.edge - self.ramp / 2
        n = 12 if small else 4
        self.bends = [self.edge - self.ramp * (1 - i / n) for i in range(n + 1)]
        self.shell = self.bends

    def deep(self, u):
        t = min(1.0, max(0.0, (u - self.edge + self.ramp) / self.ramp))
        return self.thin + (self.D - self.thin) * t * t * (3 - 2 * t)

    def point(self, u, v, d):
        return (u, v, d if d <= self.KEEP else self.KEEP + (d - self.KEEP) * (self.deep(u) - self.KEEP) / (self.D - self.KEEP))

    def half(self, side):
        return Matrix.Identity(4)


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


def bar(name, fr, w, h, r, height, mat, seg, steps, parent, edge=0.25, under=None, warp=None):
    """A raised rounded block: buttons, keys, feet. Its base sits at d = 0, its top at d = -height. `under` closes the base. `warp` bends it along its length."""
    m = Mesh(name, fr, warp)
    cuts = [w * (i / 10 - 0.5) for i in range(1, 10)] if warp else ()
    prev = ring(m, w, h, r, 0, seg, xcuts=cuts)
    if under:
        # A part of its own: recalculating normals on a closed, very flat plate can turn it inside out.
        u = Mesh(name + "_under", fr)
        u.cap(ring(u, w, h, r, 0, seg), under, back=True)
        u.build(parent)
    if steps:
        for inset, down in reversed(bevel(edge, steps, 0, 90)):
            cur = ring(m, w, h, r, -(height - down), seg, inset, xcuts=cuts)
            m.strip(prev, cur, mat)
            prev = cur
    else:
        cur = ring(m, w, h, r, -height, seg, xcuts=cuts)
        m.strip(prev, cur, mat)
        prev = cur
    if cuts:
        # Crosswise strips, so the top bends with the edge below it.
        k, n = seg + 1, len(cuts)
        upper = prev[k - 1 : k + n + 1]
        lower = [prev[3 * k + 2 * n], *reversed(prev[3 * k + n : 3 * k + 2 * n]), prev[3 * k + n - 1]]
        for i in range(n + 1):
            m.face((upper[i], upper[i + 1], lower[i + 1], lower[i]), mat)
        m.cap(prev[3 * k + 2 * n :] + prev[:k], mat)
        m.cap(prev[k + n : 3 * k + n], mat)
    else:
        m.cap(prev, mat)
    return m.build(parent)


# --------------------------------------------------------------------- parts


def add_screen(screen, body_w, body_h, fr, d, q, parent, fold=FLAT, flip=False, dome=()):
    """The only surface that takes a screenshot. UVs run 0..1, upright, corner to corner.

    Returns the object, its four corners in root space and, for a bent screen,
    the flat strips it is made of. `flip` is for a lid that stands upside down.
    `dome` lists (inset, depth) steps for glass that is still curving where the
    picture starts; the picture is not stretched by it.
    """
    rect = screen["rect"]
    w, h = rect["w"], rect["h"]
    cx = rect["x"] + w / 2 - body_w / 2
    cy = body_h / 2 - (rect["y"] + h / 2)
    m = Mesh(f"screen_{screen['id']}", fr, fold.point if fold.on else None)
    cuts, xcuts = fold.cuts(fold.bends, cx, cy) if fold.on else ((), ())
    r = soft(screen["radius"], screen.get("smoothing"))
    sign = -1 if flip else 1
    mat = screen_material(screen["id"])
    uv = {}

    def lay(inset, depth):
        pts = outline(w - 2 * inset, h - 2 * inset, shrink(r, inset), q["corner"], cuts, xcuts)
        ids = m.add([(cx + x, cy + y, depth) for x, y in pts])
        uv.update({i: (sign * x / w + 0.5, sign * y / h + 0.5) for i, (x, y) in zip(ids, pts)})
        return ids

    idx = lay(0.0, dome[0][1] if dome else d)
    for inset, depth in dome[1:]:
        inner = lay(inset, depth)
        for j in range(len(idx)):
            k = (j + 1) % len(idx)
            face = (idx[j], idx[k], inner[k], inner[j])
            m.face(face, mat, [uv[i] for i in face])
        idx = inner
    m.cap(idx, mat, split=(fold.axis, fold.bends, None) if fold.on else None, uv=uv)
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
    """A raised lens: thin polished ring, black cover glass, stepped barrel and a coated front element with a dark pupil."""
    up, deep = top - lift - 0.1, min(lift * 0.8, 1.1)
    if not q["small"]:
        turned(m, x, y, [(r, top), (r, up), (r * 0.92, up), (r * 0.5, up + 0.1), (r * 0.42, up + deep * 0.5)], [mats["edge"]] * 3 + [mats["lens"], mats["coating"]], q["disc"])
        return
    steps = [
        (r, top, "edge"), (r, up + 0.14, "edge"), (r - 0.05, up + 0.04, "edge"), (r - 0.14, up, "edge"), (r * 0.93, up, "edge"), (r * 0.92, up + 0.08, "edge"),
        (r * 0.62, up + 0.08, "lens"), (r * 0.6, up + 0.08 + deep * 0.4, "dark"), (r * 0.53, up + 0.08 + deep * 0.44, "barrel"), (r * 0.51, up + 0.08 + deep * 0.75, "dark"),
        (r * 0.42, up + 0.08 + deep * 0.78, "barrel"), (r * 0.36, up + 0.08 + deep * 0.66, "coating"), (r * 0.28, up + 0.08 + deep * 0.57, "coating"), (r * 0.2, up + 0.08 + deep * 0.52, "coating"), (r * 0.13, up + 0.08 + deep * 0.5, "lens"),
    ]
    turned(m, x, y, [(a, d) for a, d, _ in steps], [mats[n] for _, _, n in steps], q["disc"])
    if q.get("cover"):
        # Pictures get the sheet of glass over the barrel. A web model would pay for it with a transparent layer.
        m.cap(disc(m, x, y, r * 0.925, up + 0.03, q["disc"]), cover_glass())


def cover_glass():
    """Clear glass with an anti-reflection coating: straight on it is invisible, at an angle it mirrors the room in blue."""
    mat = bpy.data.materials.get("BZ_Cover")
    if mat:
        return mat
    mat = bpy.data.materials.new("BZ_Cover")
    mat.use_nodes = True
    n, link = mat.node_tree.nodes, mat.node_tree.links
    n.clear()
    clear, shine, mix, angle, out = (n.new("ShaderNode" + k) for k in ("BsdfTransparent", "BsdfGlossy", "MixShader", "Fresnel", "OutputMaterial"))
    clear.inputs["Color"].default_value = (0.82, 0.84, 0.88, 1)
    shine.inputs["Color"].default_value = (0.8, 0.86, 1.0, 1)
    shine.inputs["Roughness"].default_value = 0.0
    angle.inputs["IOR"].default_value = 1.18
    for a, b in ((angle.outputs[0], mix.inputs[0]), (clear.outputs[0], mix.inputs[1]), (shine.outputs[0], mix.inputs[2]), (mix.outputs[0], out.inputs[0])):
        link.new(a, b)
    return mat


def add_cutouts(screen, body_w, body_h, fr, d, mats, q, parent):
    for i, c in enumerate(screen.get("cutouts", [])):
        m = Mesh(f"camera_{screen['id']}_{i}", fr)
        x, y = c["cx"] - body_w / 2, body_h / 2 - c["cy"]
        if c["type"] == "circle" and c["r"] > 3:
            lens(m, x, y, c["r"], d, mats, q, 0.9)
            m.build(parent)
            continue
        if c["type"] == "circle" and any(o.get("r", 0) > 3 for o in screen["cutouts"]):
            flash(m, x, y, c["r"], d + 0.02, mats, q)
            m.build(parent)
            continue
        if c["type"] == "notch":
            # It leaves the border with a small fillet and ends in rounded corners.
            hw, up, low, r, f = c["w"] / 2, y + c["h"] / 2 + 0.05, y - c["h"] / 2, c["r"], min(1.0, c["h"] * 0.16)
            half = [(hw + f - f * math.sin(a), up - f + f * math.cos(a)) for a in (math.pi / 2 * i / 5 for i in range(6))]
            half += [(hw - r + r * math.cos(a), low + r - r * math.sin(a)) for a in (math.pi / 2 * i / 10 for i in range(11))]
            pts = [(x + a, b, d - 0.012) for a, b in half] + [(x - a, b, d - 0.012) for a, b in reversed(half)]
            m.face(m.add(pts[::-1]), mats["cut"])
            if not q["small"]:
                m.build(parent)
                continue
            x, r = x + c.get("camera", 0), min(1.5, c["h"] * 0.2)
        elif c["type"] == "pill":
            r0 = ring(m, c["w"], c["h"], c["h"] / 2, d - 0.012, q["corner"], at=(x, y))
            m.cap(r0, mats["cut"])
            x, r = x + c["w"] / 2 - c["h"] / 2, c["h"] * 0.36
        else:
            r = c["r"]
        turned(m, x, y, [(r, d - 0.014), (r * 0.68, d - 0.014), (r * 0.6, d + 0.002), (r * 0.3, d - 0.01)], [mats["cut"], mats["cut"], mats["lens"], mats["lens"]], q["disc"])
        m.build(parent)


def slab_radii(body):
    """Corner radii as (top right, top left, bottom left, bottom right). The hinge side of a closed foldable is squarer."""
    R, spine = soft(body["radius"], body.get("smoothing")), body.get("spine")
    if not spine:
        return (R,) * 4
    r = soft(spine["radius"])
    return (r, r, R, R) if spine["side"] == "top" else (R, r, r, R)


def edge_curve(body, steps):
    """Cross-section of the edge from the side to the face, as (in from the side, behind the face)."""
    D, c = body["depth"], body.get("edgeCurve")
    if c:
        a, b, n = c["inset"], min(c["depth"], D / 2), c.get("power", 2)
    elif body.get("edge") == "round":
        a, b, n = D * 0.36, D / 2, 2
    else:
        a = b = min(0.62, D * 0.12)
        n = 2
    count = steps if max(a, b) < 0.8 else steps * 2 + 2
    out = []
    for i in range(count + 1):
        t = math.pi / 2 * i / count
        out.append((a * (1 - max(0.0, math.cos(t)) ** (2 / n)), b * (1 - math.sin(t) ** (2 / n))))
    return out


def upto(curve, limit):
    """The part of an edge curve before `limit`, ending exactly there."""
    out = [curve[0]]
    for (i0, d0), (i1, d1) in zip(curve, curve[1:]):
        if i1 >= limit:
            t = (limit - i0) / (i1 - i0) if i1 > i0 else 0
            return [*out, (limit, d0 + (d1 - d0) * t)]
        out.append((i1, d1))
    return out


def with_stop(curve, at):
    """Adds a point where one material ends and the next begins."""
    if at <= curve[0][0] or at >= curve[-1][0]:
        return list(curve)
    head = upto(curve, at)
    return head + [p for p in curve if p[0] > at + 1e-6]


def slab_shell(name, body, screens, mats, q, fr, parent, glass=True, front_mat=None, fold=FLAT):
    """Closed body from back to front with metal rim, curved edges and a hole for the first screen.

    The front glass lies at d = 0 and the back at d = depth, so the size in the
    spec is the size of the mesh. Returns the depth at which the screen lies.
    """
    W, H, D, rim = body["width"], body["height"], body["depth"], body["rim"]
    R = slab_radii(body)
    m = Mesh(name, fr, fold.point if fold.on else None)
    seg = q["corner"]
    steps = q["bevel"]
    fine = steps > 1
    metal = mats["body"].node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value > 0.5
    y = H / 2 - max(k * (1 + k.s) for k in R) - H * 0.02
    antenna = body.get("edge") == "flat" and rim > 0.6 and q["small"] and metal and y > 5.8 and body["kind"] == "slab"
    bands = ((-y, -y + 0.8), (y - 0.8, y)) if antenna else ()
    fold_cuts, xcuts = fold.cuts(fold.shell) if fold.on else ((), ())
    cuts = tuple(sorted([c for b in bands for c in b] + list(fold_cuts)))
    split = (fold.axis, fold.shell, mats["band"] if fold.turn and fold.band else None) if fold.on else None
    base = outline(W, H, R, seg, cuts, xcuts)

    def side(plain):
        def pick(j):
            (x0, y0), (x1, y1) = base[j], base[(j + 1) % len(base)]
            mx, my = (x0 + x1) / 2, (y0 + y1) / 2
            if fold.turn and fold.band and abs((mx if fold.vertical else my) - fold.at) < fold.arc:
                return mats["band"]
            if plain is mats["body"] and abs(abs(mx) - W / 2) < 1e-6 and any(lo < my < hi for lo, hi in bands):
                return mats["band"]
            return plain

        return pick

    front = front_mat or mats["glass"]
    back = mats["body"] if body.get("back") in ("metal", "grained") else mats["back"]
    s = screens[0]
    rect = s["rect"]
    border = min(rect["x"], rect["y"], W - rect["x"] - rect["w"], H - rect["y"] - rect["h"])
    curve = edge_curve(body, steps)
    # A hairline separates the metal from the glass.
    line = 0.07 if fine and body["kind"] == "slab" else 0.0
    near = with_stop(with_stop(upto(curve, border - 0.03) if curve[-1][0] > border - 0.03 else curve, rim), rim + line)
    far = with_stop(with_stop(curve, rim), rim + line) if back is not mats["body"] else list(curve)
    polished = body.get("edge") == "flat" and not body.get("edgeCurve") and fine and body["kind"] == "slab"

    rows = [(i, D - d, "far") for i, d in reversed(far)]
    if body.get("seam"):
        # A closed foldable is two halves with a gap between them.
        g, c = 0.6, D / 2
        rows += [(0.0, c + g / 2 + 0.35, "side"), (0.35, c + g / 2, "side"), (1.5, c + g / 2, "gap"), (1.5, c - g / 2, "gap"), (0.35, c - g / 2, "gap"), (0.0, c - g / 2 - 0.35, "side")]
    rows += [(i, d, "near") for i, d in near]
    prev = ring(m, W, H, R, D, seg, rows[0][0], cuts, xcuts=xcuts)
    m.cap(prev, back, back=True, split=split)
    for (i0, d0, _), (i, d, zone) in zip(rows, rows[1:]):
        if abs(i - i0) < 1e-7 and abs(d - d0) < 1e-7:
            continue
        cur = ring(m, W, H, R, d, seg, i, cuts, xcuts=xcuts)
        at = (i + i0) / 2
        if zone == "gap":
            mat = mats["dark"]
        elif at < rim or zone == "side":
            mat = mats["edge"] if polished and abs(i - i0) > 1e-6 and zone != "side" else mats["body"]
        elif at < rim + line and (zone == "near" or back is not mats["body"]):
            mat = mats["dark"]
        else:
            mat = front if zone == "near" else back
        m.strip(prev, cur, mat, side(mat) if at < rim or fold.turn else None)
        prev = cur
    # A wide rim is still metal where the edge has already become flat.
    done = rows[-1][0]
    for stop, mat in ((rim, mats["body"]), (rim + line, mats["dark"])):
        if stop > done + 1e-6 and stop < border - 0.03:
            cur = ring(m, W, H, R, 0.0, seg, stop, cuts, xcuts=xcuts)
            m.strip(prev, cur, mat)
            prev, done = cur, stop
    # Bridge the outer glass edge to the screen opening.
    cx, cy = rect["x"] + rect["w"] / 2 - W / 2, H / 2 - (rect["y"] + rect["h"] / 2)
    r = soft(s["radius"], s.get("smoothing"))
    inner = dict(cuts=tuple(c - cy for c in cuts), at=(cx, cy), xcuts=tuple(c - cx for c in xcuts))
    level = 0.0
    if front_mat:
        # A matte frame stands a little above the paper-like screen.
        cur = ring(m, rect["w"] + 0.9, rect["h"] + 0.9, shrink(r, -0.45), 0.0, seg, 0, **inner)
        m.strip(prev, cur, front)
        prev, level = cur, 0.45
    hole = ring(m, rect["w"], rect["h"], r, level, seg, 0, **inner)
    m.strip(prev, hole, front)
    m.build(parent)
    return level


def back_frame(fr, depth):
    """Frame of the back face, turned so u runs left to right for someone looking at the back."""
    return fr @ Matrix.Translation(Vector((0, 0, depth * MM))) @ Matrix.Rotation(math.pi, 4, "Y")


def rear_camera(kind, body, mats, q, fr, parent):
    """Original camera housings. Lenses are (x, y, radius) in units of the main lens radius."""
    if kind == "none":
        return
    W, H, D = body["width"], body["height"], body["depth"]
    size = body.get("rearCameraSize") or {"lens": 5.0 if min(W, H) > 120 and not body.get("crease") else min(6.2, min(W, H) * 0.082), "housing": 1.35, "rise": 0.7, "inset": 5.6}
    island, lenses, flash_at = {
        "single": (None, [(1.5, 1.5, 1)], (3.35, 1.5)),
        "pair": (None, [(1.45, 1.45, 1), (1.45, 4.0, 1)], (1.45, 5.75)),
        "bar": ((2.75, 6.3), [(1.375, 1.43, 1), (1.375, 3.87, 1)], (1.375, 5.5)),
        "row": ((6.4, 2.75), [(1.43, 1.375, 1), (3.87, 1.375, 1)], (5.55, 1.375)),
        "pill": ((5.6, 2.75), [(1.375, 1.375, 1)], (3.05, 1.375)),
        "panel": (((W - 2 * size["inset"]) / size["lens"], 3.4), [(1.45, 1.7, 1), (3.6, 1.7, 1), (5.75, 1.7, 1)], (7.5, 1.7)),
        "stack": ((6.7, 5.0), [(2.15, 2.5, 1.42), (5.05, 1.5, 0.86), (5.05, 3.5, 0.86)], (3.75, 4.28)),
    }[kind]
    r = size["lens"] / max(k for _, _, k in lenses)
    gap, lift, rise = size["inset"], size["housing"] if island else 0.0, size["rise"]
    left, top = -W / 2 + gap, H / 2 - gap
    at = lambda x, y: (left + x * r, top - y * r)  # noqa: E731
    m = Mesh("rear_camera", back_frame(fr, D))
    if island and lift:
        w, h = island[0] * r, island[1] * r
        c = at(island[0] / 2, island[1] / 2)
        radius = {"stack": r * 1.7, "panel": r * 1.25}.get(kind, min(w, h) / 2)
        soft_edge = min(1.5, lift * 0.55)
        prev = ring(m, w, h, radius, 0.02, q["corner"], at=c)
        for i, d in ((0, -(lift - soft_edge)), *[(i, -(lift - d)) for i, d in reversed(bevel(soft_edge, max(1, q["bevel"]), 0, 90))]):
            cur = ring(m, w, h, radius, d, q["corner"], i, at=c)
            m.strip(prev, cur, mats["body"] if kind != "stack" else mats["edge"])
            prev = cur
        m.cap(prev, mats["glass"] if kind == "stack" else mats["body"])
    for x, y, k in lenses:
        lens(m, *at(x, y), r * k, 0.02 - lift, mats, q, rise - 0.08)
    flash(m, *at(*flash_at), min(r * 0.36, 3.0), 0.02 - lift, mats, q)
    m.build(parent)


def rear_layout(layout, body, mats, q, fr, parent):
    """Everything on the back at exact places, counted from its left and top edge as seen from behind."""
    W, H, D = body["width"], body["height"], body["depth"]
    at = lambda s: (s["x"] - W / 2, H / 2 - s["y"])  # noqa: E731
    islands = layout.get("islands", [])

    def ground(s):
        """Height of whatever a part stands on."""
        on = [i["rise"] for i in islands if i["x"] < s["x"] < i["x"] + i["w"] and i["y"] < s["y"] < i["y"] + i["h"]]
        return max(on, default=0.0)

    m = Mesh("rear_camera", back_frame(fr, D))
    for s in islands:
        base = s.get("base") or {k: s[k] - g for k, g in (("x", 0.4), ("y", 0.4))} | {k: s[k] + 0.8 for k in ("w", "h")} | {"r": s["r"] + 0.4}
        side, top = (mats["body" if s.get(k, "metal") == "metal" else "back"] for k in ("side", "top"))
        n = (12 if q["small"] else 3)
        prev = None
        for i in range(n + 1):
            t = i / n
            x, y, w, h, r = (base[k] + (s[k] - base[k]) * t for k in ("x", "y", "w", "h", "r"))
            # The side leaves the back in a soft curve and turns into the top just as softly.
            rise = s["rise"] * t * t * (3 - 2 * t)
            cur = ring(m, w, h, r, 0.1 * (1 - t) ** 4 - rise, q["corner"], at=(x + w / 2 - W / 2, H / 2 - y - h / 2))
            if prev:
                m.strip(prev, cur, side)
            prev = cur
        if top is not side and q["small"]:
            # A hairline where the glass sits in the metal.
            c = (s["x"] + s["w"] / 2 - W / 2, H / 2 - s["y"] - s["h"] / 2)
            for inset, mat in ((0.35, side), (0.47, mats["dark"])):
                cur = ring(m, s["w"], s["h"], s["r"], -s["rise"], q["corner"], inset, at=c)
                m.strip(prev, cur, mat)
                prev = cur
        m.cap(prev, top)
    m.build(parent)
    m = Mesh("rear_lenses", back_frame(fr, D))
    for s in layout.get("lenses", []):
        base = ground(s)
        lens(m, *at(s), s["r"], 0.02 - base, mats, q, s["rise"] - base - 0.08)
    if layout.get("flash"):
        flash(m, *at(layout["flash"]), layout["flash"]["r"], 0.02 - ground(layout["flash"]), mats, q)
    for s in layout.get("dots", []) if q["small"] else []:
        top, r, (x, y) = -ground(s) - 0.02, s["r"], at(s)
        if s["type"] == "mic":
            turned(m, x, y, [(r, top), (r * 0.78, top - 0.004), (r * 0.6, top - 0.004)], [mats["edge"], mats["edge"], mats["dark"]], 16)
        elif s["type"] == "contact":
            turned(m, x, y, [(r, top), (r * 0.86, top), (r * 0.8, top - 0.01)], [mats["dark"], mats["dark"], mats["edge"]], 28)
        else:
            turned(m, x, y, [(r, top), (r * 0.94, top), (r * 0.5, top - 0.004), (r * 0.42, top - 0.004)], [mats["edge"], mats["dark"], mats["lens"], mats["coating"]], q["disc"] // 2)
    m.build(parent)


def flash(m, x, y, f, base, mats, q):
    """A frosted white diffuser with fine rings over a pale light-emitting chip, in a thin metal ring."""
    clear, chip = material("BZ_Flash", srgb("#dfe0e3"), 0.0, 0.2, coat=0.6), material("BZ_Led", srgb("#f0ebda"), 0.0, 0.3, coat=0.6)
    profile = [(f, base), (f, base - 0.1), (f * 0.95, base - 0.12), (f * 0.92, base - 0.06), (f * 0.84, base - 0.12)]
    used = [mats["edge"]] * 3 + [clear] * 2
    for k in (0.74, 0.64, 0.54, 0.44):
        profile += [(f * (k + 0.06), base - 0.15), (f * k, base - 0.1)]
        used += [clear, clear]
    turned(m, x, y, [*profile, (f * 0.34, base - 0.16), (f * 0.2, base - 0.18)], [*used, clear, chip], max(16, q["disc"] // 2))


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
    for i, d in ((0, -0.03), (0.06, -0.045)):
        cur = ring(m, w, h, r, d, q["corner"], i, at=at)
        m.strip(prev, cur, mats["glass"])
        prev = cur
    m.cap(prev, mats["glass"])
    for c in s.get("cutouts", []):
        x, y = spot(c)
        if c["r"] > 3:
            lens(m, x, y, c["r"], -0.04, mats, q, 0.9)
        elif any(o["r"] > 3 for o in s["cutouts"]):
            flash(m, x, y, c["r"], -0.03, mats, q)
        else:
            turned(m, x, y, [(c["r"], -0.06), (c["r"] * 0.6, -0.06), (c["r"] * 0.3, -0.06)], [mats["dark"], mats["lens"], mats["lens"]], q["disc"] // 2)
    m.build(parent)


def edge_frame(side, at, W, H, depth):
    """A place on the edge: u runs along it, d points into the body. `at` counts from the left or the top."""
    if side in ("left", "right"):
        s = 1 if side == "right" else -1
        m = Matrix(((0, 0, -s, s * W / 2), (1, 0, 0, H / 2 - at), (0, s * -1, 0, depth), (0, 0, 0, 1)))
    else:
        s = 1 if side == "top" else -1
        m = Matrix(((1, 0, 0, at - W / 2), (0, 0, -s, s * H / 2), (0, s, 0, depth), (0, 0, 0, 1)))
    m.translation *= MM
    return m


# Usual size of an opening as (width, height, corner radius). None is a round hole.
OPENINGS = {
    "usb-c": (8.9, 3.1, 1.55), "usb-a": (13.2, 5.8, 0.5), "hdmi": (15.2, 5.7, 1.2), "displayport": (16.3, 5.2, 0.8), "card": (24.4, 2.3, 0.5),
    "magnetic": (17.0, 3.4, 1.7), "slot": (12.0, 1.0, 0.5), "power": (27.0, 19.8, 3.0), "network": (14.0, 12.4, 0.8), "jack": None, "hole": None, "screw": None,
    "lightning": (8.7, 2.95, 1.47), "tray": (16.0, 2.4, 1.2), "pad": (25.5, 2.4, 1.2), "lock": (7.0, 3.0, 1.0), "button": None, "light": None, "contact": None,
}


def add_openings(name, items, place, mats, q, parent):
    """Ports, speaker holes and screws. `place(opening, k)` gives the frame for the k-th copy."""
    if not items or not q["small"]:
        return
    for n, o in enumerate(items):
        kind = o["type"]
        usual = OPENINGS[kind]
        for k in range(o.get("count", 1)):
            m = Mesh(f"{name}_{n}_{k}", place(o, k))
            if kind == "button":
                # A key with a dark line around it: round, or long when it has a height of its own.
                w, h = o.get("size", 9.0), o.get("tall", o.get("size", 9.0))
                m.cap(ring(m, w + 0.7, h + 0.7, h / 2 + 0.35, -0.02, 10), mats["dark"])
                m.build(parent)
                bar(f"{name}_key_{n}_{k}", place(o, k), w, h, h / 2, min(0.45, h * 0.12), mats["edge"], 10, 3, parent, 0.15)
                continue
            if kind in ("tray", "pad"):
                w, h = o.get("size", usual[0]), o.get("tall", usual[1])
                a, b = ring(m, w, h, h / 2, -0.015, 8), ring(m, w, h, h / 2, -0.015, 8, 0.13)
                m.strip(a, b, mats["dark"])
                m.cap(b, mats["body"] if kind == "tray" else mats["band"])
                if kind == "tray":
                    m.cap(disc(m, -w / 2 + h * 0.95, 0, min(0.5, h * 0.22), -0.022, 12), mats["dark"])
            elif usual:
                w, h, r = o.get("size", usual[0]), o.get("tall", usual[1]), usual[2]
                r = min(r * h / usual[1], h / 2, w / 2)
                trim = 0.28 if h > 1.4 else 0.0
                a = ring(m, w, h, r, -0.02, 6)
                if trim and kind != "slot":
                    b = ring(m, w, h, r, -0.02, 6, trim)
                    m.strip(a, b, mats["edge"])
                    a = b
                m.cap(a, mats["dark"])
                if kind in ("usb-c", "usb-a", "displayport", "magnetic", "hdmi"):
                    # The tongue inside the port.
                    tw, th, ty = {"usb-c": (0.68, 0.22, 0), "usb-a": (0.84, 0.3, 0.16), "displayport": (0.78, 0.2, 0.08), "hdmi": (0.8, 0.2, 0.06), "magnetic": (0.55, 0.3, 0)}[kind]
                    m.cap(ring(m, w * tw, h * th, min(r, h * th / 2), -0.026, 4, at=(0, h * ty)), mats["key"] if kind != "magnetic" else mats["edge"])
            else:
                d = o.get("size", {"jack": 3.6, "hole": 1.5, "screw": 1.5, "light": 1.0, "contact": 1.8}[kind])
                seg = 20 if d > 2.5 else 12
                a = disc(m, 0, 0, d / 2, -0.02, seg)
                if kind in ("jack", "screw"):
                    b = disc(m, 0, 0, d / 2 - (0.35 if kind == "jack" else d * 0.14), -0.02, seg)
                    m.strip(a, b, mats["edge"] if kind == "jack" else mats["dark"])
                    a = b
                m.cap(a, mats[{"screw": "edge", "light": "light", "contact": "contact"}.get(kind, "dark")])
                if kind == "screw":
                    m.cap(disc(m, 0, 0, d * 0.16, -0.026, 5), mats["dark"])
            m.build(parent)


def side_parts(body, mats, q, fr, parent, fold=FLAT):
    W, H, D = body["width"], body["height"], body["depth"]

    def half(side, c):
        if not fold.on:
            return Matrix.Identity(4)
        if side in ("left", "right"):
            return fold.half((1 if side == "right" else -1) if fold.vertical else (1 if c < H / 2 else -1))
        return fold.half((1 if c > W / 2 else -1) if fold.vertical else (1 if side == "top" else -1))

    for i, b in enumerate(body.get("buttons", [])):
        c = b["at"] + b["length"] / 2
        at = fr @ half(b["side"], c) @ edge_frame(b["side"], c, W, H, b.get("depth", D / 2))
        width = b.get("width", min(2.7, D * 0.36))
        proud = b.get("proud", 0.5)
        # Near a corner the edge already curves away. The button bends with it, or its end would stand in the air.
        across, along = (W, H) if b["side"] in ("left", "right") else (H, W)
        middle = along / 2 - c if b["side"] in ("left", "right") else c - along / 2
        drop = lambda u, across=across, along=along, middle=middle: across / 2 - outline_reach(across, along, soft(body["radius"], body.get("smoothing")), middle + u)  # noqa: E731
        bends = not fold.on and max(drop(-b["length"] / 2), drop(b["length"] / 2)) > 0.02
        warp = (lambda u, v, d, drop=drop: (u, v, d + drop(u))) if bends else None
        if proud > 0:
            # A dark line shows where the button leaves the frame.
            bar(f"button_{i}", at, b["length"], width, width / 2, proud, mats["edge"], max(2, q["corner"] // 2), min(3, q["bevel"]), parent, min(0.18, proud * 0.45), warp=warp)
        if q["small"]:
            m = Mesh(f"button_gap_{i}", at, warp)
            cuts = [b["length"] * (k / 10 - 0.5) for k in range(1, 10)] if warp else ()
            a, z = ring(m, b["length"] + 0.24, width + 0.24, width / 2 + 0.12, -0.012, 8, xcuts=cuts), ring(m, b["length"] - 0.1, width - 0.1, width / 2 - 0.05, -0.012, 8, xcuts=cuts)
            m.strip(a, z, mats["dark"])
            if proud <= 0:
                m.cap(z, mats["edge"])
            m.build(parent)
    add_openings("port", body.get("openings", []), lambda o, k: fr @ half(o["side"], o["at"]) @ edge_frame(o["side"], o["at"] + k * o.get("pitch", 0), W, H, o.get("depth", D / 2)), mats, q, parent)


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
    if body.get("spine"):
        # A half-round metal cover that runs along the hinge between the two halves.
        spine = body["spine"]
        long, r, reach = H if spine["side"] == "left" else W, spine["radius"], spine.get("out", 0.85)
        length, width = long - 2 * r - 1.2, D * 0.52
        m = Mesh("spine", fr)
        n = 10 if q["small"] else 4
        rows = []
        for i in range(n + 1):
            a = math.pi * i / n
            out, d = reach * math.sin(a), D / 2 - width / 2 * math.cos(a)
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
    fold = Grip(body, q["small"]) if body.get("grip") else Fold(body, q)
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
    d = slab_shell("body", body, pose["screens"], mats, q, fr, parent, front_mat=front, fold=fold)
    corners = {}
    s = pose["screens"][0]
    _, corners[s["id"]], strips = add_screen(s, W, H, fr, d, q, parent, FLAT if body.get("grip") else fold)
    if strips:
        corners[s["id"] + ":strips"] = strips
    # Cameras in the screen always sit in the upper or right half.
    held = fr @ fold.half(1) if fold.on else fr
    add_cutouts(s, W, H, held, d, mats, q, parent)
    if body.get("speaker") and q["small"]:
        m = Mesh("earpiece", held)
        sp = body["speaker"]
        y = sp.get("y", body["rim"] + 0.28 + sp["h"] / 2)
        m.cap(ring(m, sp["w"], sp["h"], sp["h"] / 2, d - 0.006, 6, at=(0, H / 2 - y)), mats["dark"])
        m.build(parent)
    if body.get("key"):
        # Front key of a classic phone: a shallow groove around a flush plate.
        k = body["key"]
        below = rect_bottom(s)
        m = Mesh("front_key", fr)
        at = (0, H / 2 - k.get("y", below + (H - below) / 2))
        a = ring(m, k["w"], k["h"], k["h"] / 2, d - 0.01, q["corner"], at=at)
        b = ring(m, k["w"], k["h"], k["h"] / 2, d - 0.01, q["corner"], 0.32, at=at)
        m.strip(a, b, mats["edge"])
        m.cap(b, mats["glass"])
        m.build(parent)
    if body.get("grip"):
        for i, k in enumerate(body["grip"].get("keys", [])):
            at = fr @ Matrix.Translation(Vector(((k["x"] + k["w"] / 2 - W / 2) * MM, (H / 2 - k["y"] - k["h"] / 2) * MM, 0)))
            bar(f"page_key_{i}", at, k["w"], k["h"], min(k["w"], k["h"]) / 2, 0.7, mats["edge"], max(3, q["corner"] // 3), min(3, q["bevel"]), parent, 0.45)
        # Power key on the thick part of the back.
        at = back_frame(fr, D) @ Matrix.Translation(Vector(((-W / 2 + body["grip"]["width"] / 2) * MM, (H / 2 - 24) * MM, 0)))
        bar("power_key", at, 8.4, 8.4, 4.2, 0.45, mats["edge"], max(4, q["corner"] // 2), min(3, q["bevel"]), parent, 0.2)
    side_parts(body, mats, q, fr, parent, fold)
    fold_marks(body, mats, q, fr, parent)
    rear = fr @ fold.half(1) if fold.on else fr
    if body.get("backPanel"):
        b = body["backPanel"]
        m = Mesh("back_panel", back_frame(rear, D))
        c = (b["x"] + b["w"] / 2 - W / 2, H / 2 - b["y"] - b["h"] / 2)
        a = ring(m, b["w"], b["h"], b["r"], -0.015, q["corner"], at=c)
        z = ring(m, b["w"], b["h"], b["r"], -0.015, q["corner"], 0.1, at=c)
        m.strip(a, z, mats["band"])
        m.cap(z, mats["back"])
        m.build(parent)
    if body.get("rearLayout"):
        rear_layout(body["rearLayout"], body, mats, q, rear, parent)
    else:
        rear_camera(body.get("rearCamera", "none"), body, mats, q, rear, parent)
    if body.get("frontDots") and q["small"]:
        m = Mesh("front_sensors", held)
        for s in body["frontDots"]:
            turned(m, s["x"] - W / 2, H / 2 - s["y"], [(s["r"], d - 0.006), (s["r"] * 0.7, d - 0.008), (s["r"] * 0.3, d - 0.008)], [mats["key"], mats["key"], mats["lens"]], 20)
        m.build(parent)
    closed = next((p for p in device["poses"] if p["body"].get("spine")), None)
    if fold.on and closed:
        back_cover(closed, body, mats, q, fr, fold, parent)
    return corners


def rect_bottom(screen):
    return screen["rect"]["y"] + screen["rect"]["h"]


KEY_ROWS = [
    (0.62, [1.5] + [1] * 13),
    (1, [1] * 13 + [1.5]),
    (1, [1.5] + [1] * 13),
    (1, [1.75] + [1] * 11 + [1.75]),
    (1, [2.25] + [1] * 10 + [2.25]),
    (1, [1, 1, 1, 1.25, 5, 1.25, 1, "arrows"]),
]


# One text per key. Two parts are the shifted and the plain character; long words sit in a corner.
LEGENDS = [
    ["esc", *(f"F{i}" for i in range(1, 13)), ""],
    ["~`", "!1", "@2", "#3", "$4", "%5", "^6", "&7", "*8", "(9", ")0", "_-", "+=", "delete"],
    ["tab", *"QWERTYUIOP", "{[", "}]", "|\\"],
    ["caps lock", *"ASDFGHJKL", ":;", "\"'", "return"],
    ["shift", *"ZXCVBNM", "<,", ">.", "?/", "shift"],
    ["fn", "control", "option", "command", "", "command", "option", "arrows"],
]


@functools.lru_cache(maxsize=None)
def glyphs(text):
    """Flat triangles of a word, one unit high, centred. Blender's own typeface."""
    curve = bpy.data.curves.new("legend", "FONT")
    curve.body, curve.align_x, curve.align_y, curve.resolution_u = text, "CENTER", "CENTER", 2
    o = bpy.data.objects.new("legend", curve)
    bpy.context.scene.collection.objects.link(o)
    mesh = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    out = [v.co[:2] for v in mesh.vertices], [(tuple(f.vertices), f.normal.z) for f in mesh.polygons]
    bpy.data.objects.remove(o)
    bpy.data.curves.remove(curve)
    return out


def legends(fr, keys, unit, mats, parent):
    m = Mesh("legends", fr)

    def word(text, x, y, size):
        points, faces = glyphs(text)
        ids = m.add([(x + a * size, y + b * size, 0.105) for a, b in points])
        for f, z in faces:
            m.face([ids[i] for i in (f if z > 0 else f[::-1])], mats["legend"])

    for text, x, y, w, h in keys:
        if not text:
            continue
        if text == "arrows":
            continue
        if len(text) == 2 and not text[0].isalnum():
            word(text[0], x, y + h * 0.17, unit * 0.27)
            word(text[1], x, y - h * 0.19, unit * 0.27)
        elif len(text) == 1:
            word(text, x, y, unit * 0.4)
        elif text[0] == "F":
            word(text, x, y - h * 0.2, unit * 0.17)
        else:
            size = unit * 0.2
            half = max(abs(p[0]) for p in glyphs(text)[0]) * size
            # Words lean to the outer edge of the keyboard.
            word(text, x + (w / 2 - half - unit * 0.14) * (0 if w < unit * 1.2 else 1 if x > 0 else -1), y - h * 0.24, size)
    m.build(parent)


def build_keyboard(fr, width, mats, q, parent, function_row=0.62, sensor=False):
    """Keycaps in a standard staggered layout, joined into one mesh, with plain lettering."""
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
        return at[0], at[1], kw, kh

    marks = []
    for n, (scale, row) in enumerate(KEY_ROWS):
        x, h = 0.0, unit * (scale if n else function_row)
        for i, w in enumerate(row):
            if w == "arrows":
                for k in range(3):
                    if k == 1:
                        key(x + k * unit, y, unit, h / 2 + gap / 2)
                    key(x + k * unit, y + h / 2 - gap / 2, unit, h / 2 + gap / 2)
            else:
                marks.append((LEGENDS[n][i], *key(x, y, w * unit, h)))
                x += w * unit
        y += h
    m.build(parent, sharp=30)
    if q["small"]:
        legends(fr, marks, unit, mats, parent)
        if sensor:
            # A shallow round dish in the last key of the upper row.
            _, sx, sy, sw, sh = marks[13]
            g = Mesh("fingerprint", fr)
            r = min(sw, sh) * 0.4
            turned(g, sx, sy, [(r, 0.1), (r * 0.94, 0.095), (r * 0.9, 0.1)], [mats["dark"], mats["dark"], mats["lens"]], 28)
            g.build(parent)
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


def build_base(device, body, fr, mats, q, parent):
    """Keyboard half of a laptop, in deck space: v points to the hinge, d into the body."""
    W, deck, base, R = body["width"], body["deck"], body["baseDepth"], soft(body["radius"], body.get("smoothing"))
    seg = q["corner"]
    m = Mesh("base", fr)
    foot = 2.6
    speakers = body.get("speakers", False)
    kw = body.get("keys") or min(W - (66 if speakers else 30), 277)
    kd = kw / 14.5 * (5 + body.get("functionRow", 0.62))
    gap = kw / 14.5 * 0.135
    well_w, well_h = kw + gap + 0.8, kd + gap + 0.8
    well_y = deck / 2 - 17 - well_h / 2
    prev = ring(m, W, deck, R, base, seg, foot * 1.5)
    m.cap(prev, mats["body"], back=True)
    steps = max(2, q["bevel"] * 2)
    # The sides are upright where the openings are and curve in towards the feet.
    wall = max(base * 0.6, min(base - 2, 6.6))
    under = [(foot * 1.5 * (1 - math.sin(math.radians(a))), base - (base - wall) * (1 - math.cos(math.radians(a)))) for a in [90 * i / steps for i in range(1, steps + 1)]]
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
    build_keyboard(fr @ Matrix.Translation(Vector((0, (well_y + kd / 2) * MM, 0))), kw, mats, q, parent, body.get("functionRow", 0.62), body.get("fingerprint", False))
    # Trackpad: a dark seam around a plate level with the deck.
    pad = body.get("trackpad") or {"w": W * 0.42, "h": (deck - 17 - well_h) * 0.8}
    pad_w, pad_h = pad["w"], pad["h"]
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
        # `at` counts from the hinge.
        def port(o, k):
            y = deck / 2 - o["at"] - k * o.get("pitch", 0)
            s = -1 if o["side"] == "left" else 1
            # `depth` counts from the deck; openings in the way down sit where the side has not yet turned under.
            return fr @ Matrix(((0, 0, -s, s * W / 2 * MM), (s, 0, 0, y * MM), (0, -1, 0, o["depth"] * MM if o.get("depth") else (wall + 0.55) / 2 * MM), (0, 0, 0, 1)))

        add_openings("port", body.get("openings", []), port, mats, q, parent)
        if body.get("vents"):
            # Slots under the base, near the hinge.
            under_side = fr @ Matrix.Translation(Vector((0, 0, base * MM))) @ Matrix.Rotation(math.pi, 4, "X")
            v = Mesh("vents", under_side)
            count = int(W * 0.62 / 6.2)
            for i in range(count):
                v.cap(ring(v, 2.6, 13, 1.3, -0.02, 4, at=((i - (count - 1) / 2) * 6.2, -deck / 2 + 40)), mats["dark"])
            v.build(parent)
    if body.get("footShape") == "round":
        for k, (x, y) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
            at = fr @ Matrix.Translation(Vector((x * (W / 2 - 30) * MM, y * (deck / 2 - 28) * MM, base * MM))) @ Matrix.Rotation(math.pi, 4, "X")
            bar(f"rubber_foot_{k}", at, 19, 19, 9.5, body.get("feet", 0.9), mats["dark"], 8 if q["small"] else 4, 3 if q["small"] else 1, parent, 0.45)
            if q["small"]:
                s = Mesh(f"base_screw_{k}", fr @ Matrix.Translation(Vector((x * (W / 2 - 11) * MM, y * (deck / 2 - 11) * MM, base * MM))) @ Matrix.Rotation(math.pi, 4, "X"))
                turned(s, 0, 0, [(1.7, -0.02), (1.45, -0.02), (0.5, -0.02), (0.45, -0.024)], [mats["dark"], mats["dark"], mats["edge"], mats["dark"]], 20)
                s.build(parent)
        return
    # Feet under the base. The light model has them too, or it would float above the table.
    for k, (x, y) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
        at = Matrix.Translation(Vector((x * (W / 2 - 26) * MM, y * (deck / 2 - 22) * MM, base * MM))) @ Matrix.Rotation(math.pi, 4, "X")
        bar(f"rubber_foot_{k}", fr @ at, 34, 5, 2.4, body.get("feet", 0.9), mats["dark"], 4, 1, parent, 0.3)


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
        lift = body.get("feet", 0.9) if q["small"] else 0.0
        fr = frame((0, 0, base + lift), (1, 0, 0), (0, 1, 0))
        t = math.radians(body["hinge"] - 90)
        v = Vector((0, math.sin(t), math.cos(t)))
        # The lid swings down behind the keyboard half: its lower edge ends below the deck, just past the rear edge.
        hinge = Vector((0, deck / 2 + 0.35, base + lift - 2.4))
        lid = frame(hinge + v * (H / 2), (1, 0, 0), v)
    build_base(device, body, fr, mats, q, parent)
    lid_body = {"kind": "lid", "width": W, "height": H, "depth": thick, "radius": R, "smoothing": body.get("smoothing"), "rim": body["rim"], "edge": "flat"}
    d = slab_shell("lid", lid_body, pose["screens"], dict(mats, back=mats["body"]), q, lid, parent)
    corners = {}
    s = pose["screens"][0]
    _, corners[s["id"]], _ = add_screen(s, W, H, lid, d, q, parent, flip=tent)
    add_cutouts(s, W, H, lid, d, mats, q, parent)
    if body.get("camera", True) and q["small"] and not s.get("cutouts"):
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
        # One dark bar fills the gap. From above it is a thin line, from behind a band under the lid.
        rod("hinge", frame(Vector((0, deck / 2 + 0.7, base + lift - 1.75)), (1, 0, 0), (0, 0, 1)), 2.3, W * 0.84, mats["dark"], seg, parent)
        back = Vector((0, math.cos(t), -math.sin(t)))
        rod("hinge_back", frame(hinge + back * (thick / 2) - v * 0.2, (1, 0, 0), (0, 0, 1)), thick * 0.4, W * 0.84, mats["dark"], seg, parent)
    parent["bz_lift"] = 0.0
    return corners


def desk_set(mats, q, parent, front):
    """A keyboard and mouse in front of a desktop computer."""
    if mats.get("light_keys"):
        mats = dict(mats, key=material("BZ_KeyLight", srgb("#eceded"), 0.0, 0.5), legend=material("BZ_LegendDark", srgb("#6c6d72"), 0.0, 0.6))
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


def polygon(points, r, seg, inset=0.0):
    """A convex outline, given anticlockwise, moved inwards by `inset` and rounded."""
    n = len(points)
    lines = []
    for i in range(n):
        a, b = Vector(points[i]), Vector(points[(i + 1) % n])
        t = (b - a).normalized()
        lines.append((a + Vector((-t.y, t.x)) * inset, t))
    out = []
    r = max(0.05, r - inset)
    for i in range(n):
        (p, t), (o, u) = lines[i - 1], lines[i]
        k = ((o - p).x * u.y - (o - p).y * u.x) / (t.x * u.y - t.y * u.x)
        c = p + t * k
        turn = math.acos(max(-1.0, min(1.0, t.dot(u))))
        back = r * math.tan(turn / 2)
        centre = c - t * back + Vector((-t.y, t.x)) * r
        for j in range(seg + 1):
            a = turn * j / seg
            arm = -Vector((-t.y, t.x)) * r
            out.append(tuple(centre + Vector((arm.x * math.cos(a) - arm.y * math.sin(a), arm.x * math.sin(a) + arm.y * math.cos(a)))))
    return out


def dome_back(body, thick, D, mats, q, fr, curve, parent):
    """Back of a desk monitor: upright at its thin edge, then one long swell to a flat middle. Returns its height at any place."""
    W, H = body["width"], body["height"]
    hw, hh, step = W / 2 - 2.5, H / 2 - 2.5, 5.0
    sx, sy = min(W * 0.3, H * 0.62), H * 0.42
    ease = lambda t: 1 - (1 - max(0.0, min(1.0, t))) ** 2.5  # noqa: E731
    # The swell in both directions is multiplied, so no crease runs out to the corners.
    level = lambda x, y: thick + step + (D - thick - step) * ease((hw - abs(x)) / sx) * ease((hh - abs(y)) / sy)  # noqa: E731
    fine = q["small"]
    bay = body.get("bay")
    bx = by = ()
    if bay:
        # `x` counts from the left seen from behind, which is the right seen from the front.
        x1 = W / 2 - bay["x"]
        bx, by = (x1 - bay["w"], x1), (-hh, -H / 2 + bay["h"])

    def stops(half, near, count, extra):
        vals = {-half, half, *extra}
        for i in range(1, count):
            t = (i / count) ** 1.6 * near
            vals |= {-half + t, half - t}
        gap = 2 * (half - near)
        vals |= {-half + near + gap * i / 6 for i in range(7)}
        vals = sorted(vals)
        keep = [v for v in vals if v in extra or all(abs(v - e) > 1.5 for e in extra)]
        return [v for i, v in enumerate(keep) if i == 0 or v - keep[i - 1] > 1e-6]

    xs, ys = stops(hw, sx, 14 if fine else 5, bx), stops(hh, sy, 14 if fine else 5, by[1:])
    m = Mesh("housing", fr, curve.point if curve.on else None)
    mat = mats["body"]
    ids = {}

    def at(x, y, d=None):
        key = (round(x, 5), round(y, 5), d)
        if key not in ids:
            ids[key] = m.add([(x, y, level(x, y) if d is None else d)])[0]
        return ids[key]

    inside = lambda x, y: bay and bx[0] < x < bx[1] and y < by[1]  # noqa: E731
    for x0, x1 in zip(xs, xs[1:]):
        for y0, y1 in zip(ys, ys[1:]):
            if not inside((x0 + x1) / 2, (y0 + y1) / 2):
                m.face((at(x0, y0), at(x0, y1), at(x1, y1), at(x1, y0)), mat)
        # Upper and lower side of the thin edge.
        m.face((at(x0, hh), at(x0, hh, thick), at(x1, hh, thick), at(x1, hh)), mat)
        if not inside((x0 + x1) / 2, -hh):
            m.face((at(x0, -hh, thick), at(x0, -hh), at(x1, -hh), at(x1, -hh, thick)), mat)
    for y0, y1 in zip(ys, ys[1:]):
        m.face((at(-hw, y0), at(-hw, y0, thick), at(-hw, y1, thick), at(-hw, y1)), mat)
        m.face((at(hw, y0, thick), at(hw, y0), at(hw, y1), at(hw, y1, thick)), mat)
    floor = None
    if bay:
        floor = D - bay["depth"]
        across = [x for x in xs if bx[0] <= x <= bx[1]]
        for x0, x1 in zip(across, across[1:]):
            m.face((at(x1, by[1]), at(x1, by[1], floor), at(x0, by[1], floor), at(x0, by[1])), mat)
            m.face((at(x0, -hh, floor), at(x0, by[1], floor), at(x1, by[1], floor), at(x1, -hh, floor)), mat)
            if floor > thick:
                m.face((at(x0, -hh, thick), at(x0, -hh, floor), at(x1, -hh, floor), at(x1, -hh, thick)), mat)
        up = [y for y in ys if y <= by[1]]
        for y0, y1 in zip(up, up[1:]):
            m.face((at(bx[0], y0), at(bx[0], y0, floor), at(bx[0], y1, floor), at(bx[0], y1))[::-1], mat)
            m.face((at(bx[1], y0, floor), at(bx[1], y0), at(bx[1], y1), at(bx[1], y1, floor))[::-1], mat)
    m.build(parent, sharp=40)
    return level, floor


def build_display(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, D = body["width"], body["height"], body["depth"]
    st = body["stand"]
    lift = st["drop"]
    seg = q["corner"]
    few = max(3, seg // 2)
    curve = Curve(body["curve"], W, q["small"]) if body.get("curve") else FLAT
    warp = curve.point if curve.on else None
    fr = frame((0, -D / 2, lift + H / 2), (1, 0, 0), (0, 0, 1))
    thick = body.get("panel") or D * 0.45
    R = soft(body["radius"], body.get("smoothing"))
    panel = {"kind": "panel", "width": W, "height": H, "depth": thick, "radius": body["radius"], "smoothing": body.get("smoothing"), "rim": body["rim"], "edge": "flat"}
    case = mats["chassis"] if body.get("blackFrame") else mats["body"]
    d = slab_shell("panel", panel, pose["screens"], dict(mats, back=case, body=case, edge=case if body.get("blackFrame") else mats["edge"]), q, fr, parent, fold=curve)
    level = floor = None
    if body.get("chin"):
        mats["chin"] = material("BZ_Chin_" + mats["body"].name, tuple(a + (1 - a) * 0.45 for a in mats["body"].node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value), 0.0, 0.12)
    corners = {}
    s = pose["screens"][0]
    _, corners[s["id"]], strips = add_screen(s, W, H, fr, d, q, parent, curve)
    if strips:
        corners[s["id"] + ":strips"] = strips
    parent["bz_lift"] = 0.0
    back = back_frame(fr, 0)
    kind = body.get("housing", "box")
    ease = lambda t: t * t * (3 - 2 * t)  # noqa: E731
    rear = thick
    if kind == "dome":
        # The cover over the mounting holes is the deepest part, so the housing itself ends just before it.
        rear = D - (0.55 if body.get("mount") else 0.0)
        level, floor = dome_back(body, thick, rear, mats, q, fr, curve, parent)
    elif kind != "none":
        # What stands out behind the panel: (width, height, centre above the middle, corner radius, slope of the sides).
        w, h, up, r, slope = {
            "box": (W * 0.62, H * 0.56, 0.0, 16, 6),
            "shell": (W - 6, H - 6, 0.0, max(3.0, body["radius"] - 1), min(H * 0.15, 50)),
            "lower": (W * 0.86, H * 0.64, -H / 2 + H * 0.32 + 9, 14, 9),
        }[kind]
        rear = D
        plate = 1.2 if kind == "shell" and body.get("mount") else 0.0
        top = D - plate
        soften = min(90.0, h * 0.32) if kind == "shell" else r

        # A monitor back starts flat at a thin edge and ends flat, or the corners would show a crease. The other shapes have a rounded side.
        rise = (lambda a: ease(1 - math.sin(a))) if kind == "shell" else math.cos

        def swell(a):
            i = slope * (1 - math.sin(a))
            # The corner opens up quickly from the edge. Growing evenly, it would leave a crease along the diagonal.
            rr = soft(r + (soften - r) * (1 - math.sin(a)) ** 0.45, 0.5 if kind == "shell" else 0)
            # On a curved back the straight edges are cut at equal shares, so the cuts of all rings line up.
            straight = (w - 2 * i) / 2 - (1 + rr.s) * rr - 0.5
            cuts = [straight * (2 * j / 20 - 1) for j in range(1, 20)] if curve.on else ()
            return ring(m, w - 2 * i, h - 2 * i, rr, thick + (top - thick) * rise(a), seg, at=(0, up), xcuts=cuts)

        m = Mesh("housing", fr, warp)
        n = (12 if q["small"] else 5) if kind == "shell" else (5 if q["small"] else 2)
        prev = swell(0)
        if curve.on:
            # Upright strips between matching points of the upper and lower edge, so the plateau bends evenly.
            half = len(prev) // 2
            upper, lower = prev[:half], prev[half:][::-1]
            for j in range(half - 1):
                m.face((lower[j], lower[j + 1], upper[j + 1], upper[j]), mats["body"])
        else:
            m.cap(prev, mats["body"], back=True)
        for i in range(1, n + 1):
            cur = swell(math.pi / 2 * i / n)
            m.strip(prev, cur, mats["body"])
            prev = cur
        m.build(parent, sharp=50)
    centre = 0.0
    if body.get("mount"):
        mw, mh = body["mount"]
        # Screens with a stand on the table have their mounting holes low; a monitor has them in the middle.
        centre = -H / 2 + st["mountUp"] + mh / 2 if st.get("mountUp") else 0.0
        if kind == "dome":
            # The cover that comes with the stand hides the mounting holes behind it.
            on = back @ Matrix.Translation(Vector((0, centre * MM, -(rear + 0.05) * MM)))
            bar("mount_cover", on, mw + 23, mh + 23, 2, 0.5, mats["body"], few, 1, parent, 0.3)
            if q["small"]:
                g = Mesh("mount_seam", on)
                g.strip(ring(g, mw + 24, mh + 24, 2.5, -0.03, few), ring(g, mw + 24, mh + 24, 2.5, -0.03, few, 0.6), mats["dark"])
                g.build(parent)
        if kind == "shell":
            bar("mount_plate", back @ Matrix.Translation(Vector((0, centre * MM, -(rear - plate) * MM))), mw + 26, mh + 26, 6, plate, mats["edge"], few, min(3, q["bevel"]), parent, 0.5)
        for sx in (-1, 1):
            for sy in (-1, 1):
                m2 = Mesh(f"mount_hole_{sx}_{sy}", back)
                m2.cap(disc(m2, sx * mw / 2, centre + sy * mh / 2, 2.6, -rear - 0.02, 14 if q["small"] else 8), mats["dark"])
                m2.build(parent)
    if q["small"] and kind == "dome":
        # Air slots all along the upper side of the black frame, and in groups along the lower one.
        for name, sign in (("vents_top", 1), ("vents_low", -1)):
            v = Mesh(name)
            count = int((W - 40) / 5)
            for i in range(count):
                x = (i - (count - 1) / 2) * 5
                if sign < 0 and not (W * 0.3 < abs(x) < W * 0.45):
                    continue
                u, h, dd = curve.point(x, sign * H / 2, thick * 0.62) if curve.on else (x, sign * H / 2, thick * 0.62)
                a = x / curve.R if curve.on else 0.0
                g = fr @ Matrix(((math.cos(a), 0, -sign * 0.0, u * MM), (0, 0, -sign, h * MM), (-math.sin(a), sign, 0, dd * MM), (0, 0, 0, 1)))
                start = len(v.verts)
                ids = ring(v, 2.4, thick * 0.5, 1.0, -0.03, 3)
                v.verts[start:] = [tuple((g @ (Vector(p) * MM)) / MM) for p in v.verts[start:]]
                v.cap(ids, mats["dark"])
            v.build(parent)
    elif q["small"] and kind != "none":
        # Slots near the top of the back.
        v = Mesh("vents", back, (lambda x, y, z: (lambda p: (-p[0], p[1], -p[2]))(curve.point(-x, y, -z))) if curve.on else None)
        if kind == "lower":
            count, y, z = int(W * 0.5 / 7), -H / 2 + H * 0.64 + 9 - 26, rear
        else:
            count, y, z = int(W * 0.36 / 7), H * 0.56 / 2 - 22 if kind == "box" else H / 2 - slope - 16, top
        for i in range(count):
            v.cap(ring(v, 2.2, 11, 1.1, -z - 0.2, 4, at=((i - (count - 1) / 2) * 7, y)), mats["dark"])
        v.build(parent)
    side_ports = [o for o in body.get("openings", []) if o["side"] in ("left", "right")]
    low_ports = [o for o in body.get("openings", []) if o["side"] == "bottom" and not o.get("depth")]
    lip_ports = [o for o in body.get("openings", []) if o["side"] == "bottom" and o.get("depth")]
    rear_ports = [o for o in body.get("openings", []) if o["side"] == "back"]
    def facing_down(y, deep):
        """Places for openings that look at the table, on the bent or flat panel."""

        def place(o, k):
            x = o["at"] + k * o.get("pitch", 0) - W / 2
            a = x / curve.R if curve.on else 0.0
            dd = deep(o)
            u, v, dd = curve.point(x, y, dd) if curve.on else (x, y, dd)
            turned = Matrix.Rotation(math.pi / 2, 4, "Z") if o.get("upright") else Matrix.Identity(4)
            return fr @ Matrix(((math.cos(a), -math.sin(a), 0, u * MM), (0, 0, 1, v * MM), (-math.sin(a), -math.cos(a), 0, dd * MM), (0, 0, 0, 1))) @ turned

        return place

    if lip_ports:
        add_openings("lip", lip_ports, facing_down(-H / 2, lambda o: o["depth"]), mats, q, parent)
    if low_ports and level:
        top_y = -H / 2 + body["bay"]["h"]
        add_openings("port", low_ports, facing_down(top_y, lambda o: floor + (level(0, top_y) - floor) * 0.5), mats, q, parent)
        if q["small"]:
            # A row of fine air slots runs above the ports.
            first = W - body["bay"]["x"] - body["bay"]["w"] + 16
            inlets = [o["at"] for o in low_ports if o["type"] == "power"]
            slots = [
                {"type": "slot", "side": "bottom", "at": first + i * 4.4, "size": 5.0, "tall": 1.8, "upright": True}
                for i in range(int((body["bay"]["w"] - 32) / 4.4))
                if all(abs(first + i * 4.4 - at) > 17 for at in inlets)
            ]
            add_openings("bay_vents", slots, facing_down(top_y, lambda o: floor + (level(0, top_y) - floor) * 0.84), mats, q, parent)
    elif low_ports:
        # A ledge at the foot of the bulge; the ports sit in its underside and face the table.
        ends = [o["at"] + k * o.get("pitch", 0) - W / 2 for o in low_ports for k in (0, o.get("count", 1) - 1)]
        x0, x1 = min(ends) - 22, max(ends) + 22
        y0 = -H / 2 + 3 + slope * 0.22
        sine = 1 - (y0 + H / 2 - 3) / slope
        start = thick + (top - thick) * ease(1 - sine)
        y1 = -H / 2 + 3 + slope * 0.92
        ledge = top - 0.6
        m = Mesh("port_ledge", fr, warp)

        def facing(points, normal, mat):
            a, b, c = (Vector(p) for p in points[:3])
            # (u, v, d) is left-handed, so a face that looks along `normal` has its plain cross product the other way.
            m.face(m.add(points if (b - a).cross(c - a).dot(Vector(normal)) < 0 else points[::-1]), mat)

        n = 12 if curve.on and q["small"] else 1
        for i in range(n):
            a, b = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
            facing([(a, y0, start - 3), (b, y0, start - 3), (b, y0, ledge), (a, y0, ledge)], (0, -1, 0), mats["body"])
            facing([(a, y0, ledge), (b, y0, ledge), (b, y1, ledge), (a, y1, ledge)], (0, 0, 1), mats["body"])
        for x, s in ((x0, -1), (x1, 1)):
            facing([(x, y0, start - 3), (x, y0, ledge), (x, y1, ledge)], (s, 0, 0), mats["body"])
        m.build(parent)

        def below(o, k):
            x = o["at"] + k * o.get("pitch", 0) - W / 2
            a = x / curve.R if curve.on else 0.0
            u, v, dd = curve.point(x, y0, (start + ledge) / 2) if curve.on else (x, y0, (start + ledge) / 2)
            turned = Matrix.Rotation(math.pi / 2, 4, "Z") if o.get("upright") else Matrix.Identity(4)
            return fr @ Matrix(((math.cos(a), -math.sin(a), 0, u * MM), (0, 0, 1, v * MM), (-math.sin(a), -math.cos(a), 0, dd * MM), (0, 0, 0, 1))) @ turned

        add_openings("port", low_ports, below, mats, q, parent)
    if side_ports:
        w = W * 0.86
        add_openings("port", side_ports, lambda o, k: fr @ edge_frame(o["side"], o["at"] + k * o.get("pitch", 0), w - 2 * 9 * (1 - math.sin(math.radians(62))), H, thick + (D - thick) * 0.5), mats, q, parent)
    if rear_ports:
        # Seen from behind; `at` counts from the left there.
        def place(o, k):
            x = o["at"] + k * o.get("pitch", 0) - W / 2
            upright = Matrix.Rotation(math.pi / 2, 4, "Z") if o.get("upright") else Matrix.Identity(4)
            y = o.get("up", 20) - H / 2
            if level:
                # On the swell a part leans with the surface it sits on. Seen from the front, x is mirrored.
                def on(px, py):
                    u, v, dd = (-px, py, level(-px, py)) if not curve.on else curve.point(-px, py, level(-px, py))
                    return Vector((-u, v, -dd))

                spot = on(x, y)
                right = (on(x + 1, y) - spot).normalized()
                n = right.cross(on(x, y + 1) - spot).normalized() * -1
                up = (-n).cross(right)
                lean = Matrix(((right.x, up.x, -n.x), (right.y, up.y, -n.y), (right.z, up.z, -n.z))).to_4x4()
                lean.translation = spot * MM
                return back @ lean @ upright
            return back @ Matrix.Translation(Vector((x * MM, y * MM, -rear * MM))) @ upright

        add_openings("port", rear_ports, place, mats, q, parent)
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
    if body.get("chin"):
        # The glass over the lower part has the colour of the body behind it.
        below = rect_bottom(s) + s["rect"]["x"] - body["rim"]
        g = Mesh("chin", fr)
        low, high, half = -H / 2 + body["rim"], H / 2 - below, W / 2 - body["rim"]
        r = max(1.0, body["radius"] - body["rim"])
        g.cap(ring(g, 2 * half, high - low, (0.05, 0.05, r, r), d - 0.02, seg, at=(0, (high + low) / 2)), mats["chin"])
        g.build(parent)
    if body.get("grille") or body.get("camera"):
        if q["small"]:
            c = Mesh("webcam", fr)
            turned(c, 0, H / 2 - (body["rim"] + s["rect"]["y"]) / 2, [(1.7, d - 0.01), (1.1, d - 0.02), (0.5, d - 0.02)], [mats["dark"], mats["lens"], mats["lens"]], 20)
            c.build(parent)
    foot_t = max(4.0, min(9.0, W * 0.0085))
    front_y, rear_y = -D / 2, D / 2
    # The foot ends a little behind the column, so its depth is the depth of the whole thing.
    if st["type"] == "blade":
        col, t = st["neck"], 20.0
        near = rear_y + 9
        foot_rear = near + t + 6
        top = lift + H / 2 + centre + (body["mount"][1] / 2 + 14 if body.get("mount") else 34)
        n = Mesh("neck", frame((0, near, top / 2 + foot_t * 0.25), (1, 0, 0), (0, 0, 1)))
        nh = top - foot_t * 0.5
        a = ring(n, col, nh, 5, t, few, 1.2)
        n.cap(a, mats["body"], back=True)
        for i, dd in ((0.35, t - 0.35), (0, t - 1.2), (0, 1.2), (0.35, 0.35), (1.2, 0)):
            c = ring(n, col, nh, 5, dd, few, i)
            n.strip(a, c, mats["body"])
            a = c
        n.cap(a, mats["body"])
        n.build(parent)
        # Tilt joint between the plate on the back and the column.
        bar("joint", back_frame(frame((0, near + 1, lift + H / 2 + centre), (1, 0, 0), (0, 0, 1)), 0) @ Matrix.Rotation(math.pi, 4, "Y"), col * 0.8, 56, 7, near + 1 - rear_y + 1.0, mats["dark"], few, min(3, q["bevel"]), parent, 1.0)
        if q["small"]:
            hole = Mesh("cable_slot", back_frame(frame((0, near + t + 0.02, foot_t + lift * 0.42), (1, 0, 0), (0, 0, 1)), 0))
            o = ring(hole, col * 0.42, 34, col * 0.21, -0.02, 10)
            i = ring(hole, col * 0.42, 34, col * 0.21, -0.02, 10, 1.6)
            hole.strip(o, i, mats["edge"])
            hole.cap(i, mats["dark"])
            hole.build(parent)
        fr_foot = frame((0, foot_rear - st["footDepth"] / 2, 0), (1, 0, 0), (0, 1, 0))
        bar("foot", fr_foot, st["footWidth"], st["footDepth"], min(22, st["footDepth"] * 0.12), foot_t, mats["body"], seg, q["bevel"], parent, min(1.6, foot_t * 0.4), under=mats["dark"])
    elif st["type"] == "column":
        # A slim column that leans back a little, on a foot that narrows towards the viewer.
        col, deep = st["neck"], st["neck"] * 0.92
        rear_top = rear_y + 38 + deep
        lean = 20.0
        top = lift + H / 2 + centre + (body["mount"][1] / 2 if body.get("mount") else 40) + 34
        base_z = foot_t - 1
        n = Mesh("neck")
        rows = []
        for f, inset in ((0, 0), (1, 0), (1, 0.8)) if not q["small"] else ((0, 0), (0.5, 0), (0.994, 0), (0.998, 0.35), (1, 1.2)):
            y = rear_top - deep / 2 - lean * (1 - f)
            rows.append(n.add([(px, y + py, base_z + (top - base_z) * f) for px, py in outline(col - 2 * inset, deep - 2 * inset, 7 - inset, few)]))
        for a, b in zip(rows, rows[1:]):
            n.strip(a, b, mats["body"])
        n.cap(rows[0], mats["body"], back=True)
        n.cap(rows[-1], mats["body"])
        n.build(parent, sharp=50)
        z = lift + H / 2 + centre
        front_of = lambda zz: rear_top - deep - lean * (1 - (zz - base_z) / (top - base_z))  # noqa: E731
        reach = front_of(z) - rear_y + 2
        bar("joint", back_frame(frame((0, front_of(z) + 2, z), (1, 0, 0), (0, 0, 1)), 0) @ Matrix.Rotation(math.pi, 4, "Y"), col * 1.05, 30, 7, reach - 0.4, mats["body"], few, min(3, q["bevel"]), parent, 0.5)
        if q["small"]:
            tilt = math.atan2(lean, top - base_z)
            zz = foot_t + 44
            for name, y, turn in (("cable_slot", front_of(zz) + deep, True), ("cable_slot_front", front_of(zz), False)):
                g = frame((0, y + (0.03 if turn else -0.03), zz), (1, 0, 0), (0, math.sin(tilt), math.cos(tilt)))
                hole = Mesh(name, back_frame(g, 0) if turn else g)
                o = ring(hole, col * 0.68, 52, 5, -0.02, 8)
                i = ring(hole, col * 0.68, 52, 5, -0.02, 8, 0.8)
                hole.strip(o, i, mats["edge"])
                hole.cap(i, mats["dark"])
                hole.build(parent)
        fw, fd = st["footWidth"] / 2, st["footDepth"]
        back_y, narrow = rear_top, fw * 0.77
        shape = [(-narrow, back_y - fd), (narrow, back_y - fd), (fw, back_y - fd * 0.24), (fw, back_y), (-fw, back_y), (-fw, back_y - fd * 0.24)]
        n = Mesh("foot")
        prev = None
        for z, inset, mat in ((0, 5, "dark"), (foot_t * 0.38, 2.2, "dark"), (foot_t * 0.4, 0, "body"), (foot_t - 0.8, 0, "body"), (foot_t - 0.2, 0.3, "body"), (foot_t, 1.0, "body")):
            cur = n.add([(x, y, z) for x, y in polygon(shape, 9, few, inset)])
            if prev:
                n.strip(prev, cur, mats[mat])
            else:
                n.cap(cur, mats["dark"], back=True)
            prev = cur
        n.cap(prev, mats["body"])
        n.build(parent, sharp=35)
    elif st["type"] == "sheet":
        # Two sheets of metal: one leans down from a round hinge behind the panel, the other lies on the table.
        wide, t, barrel = st["footWidth"], 5.6, 8.0
        pin = (D / 2 + barrel + 2.2, lift + 103.0)
        rear_foot = D / 2 + 82.0
        low = (rear_foot - 22.0, t)
        v = Vector((0, pin[0] - low[0], pin[1] - low[1]))
        long = v.length
        v.normalize()
        mid = Vector((0, (pin[0] + low[0]) / 2, (pin[1] + low[1]) / 2))
        g = frame(tuple(mid), (1, 0, 0), tuple(v))
        n = Mesh("stand_leg", g)
        f = max(3, few)
        # The cable goes through a slot at the height of the power inlet.
        slot_v = (lift + 27.0 - mid.z) / v.z
        hole = lambda d, inset=0.0: ring(n, 25, 44, 12.4, d, f, inset, at=(0, slot_v))  # noqa: E731
        face = lambda d, inset=0.0: ring(n, wide, long, 1.0, d, f, inset)  # noqa: E731
        fo, fi, bo, bi = face(-t / 2, 0.5), hole(-t / 2), face(t / 2, 0.5), hole(t / 2)
        n.strip(fo, fi, mats["body"])
        n.strip(bi, bo, mats["body"])
        e0, e1 = face(-t / 2 + 0.5), face(t / 2 - 0.5)
        for a, b in ((bo, e1), (e1, e0), (e0, fo)):
            n.strip(a, b, mats["edge"] if a is e1 else mats["body"])
        n.strip(fi, bi, mats["edge"])
        n.build(parent, sharp=35)
        rod("stand_hinge", frame((0, *pin), (1, 0, 0), (0, 0, 1)), barrel, wide, mats["body"], 40 if q["small"] else 12, parent)
        for sx in (-1, 1):
            rod(f"hinge_cap_{sx}", frame((sx * wide / 2, *pin), (1, 0, 0), (0, 0, 1)), barrel * 0.68, 0.5, mats["edge"], 32 if q["small"] else 10, parent)
        bar("hinge_arm", back_frame(frame((0, D / 2 - 0.1, pin[1]), (1, 0, 0), (0, 0, 1)), 0), wide * 0.72, 9, 2, 3.4, mats["body"], few, 1, parent, 0.3)
        bar("foot", frame((0, rear_foot - st["footDepth"] / 2, 0), (1, 0, 0), (0, 1, 0)), wide, st["footDepth"], 5, t, mats["body"], seg, q["bevel"], parent, 0.7, under=mats["dark"])
    elif st["type"] == "plate":
        # A wide low plate in front, a broad neck that leans back, and a weight behind it.
        z = front_y - (st["footDepth"] - D) * 0.42 + st["footDepth"] / 2
        bar("foot", frame((0, z, 0), (1, 0, 0), (0, 1, 0)), st["footWidth"], st["footDepth"], 26, foot_t, mats["body"], seg, q["bevel"], parent, 3.0, under=mats["dark"])
        n = Mesh("neck")
        rows = []
        steps = 8 if q["small"] else 3
        for i in range(steps + 1):
            f = i / steps
            e = f * f * (3 - 2 * f)
            y, deep, wide = z + 16 - 14 * e, 74 - 44 * e, st["neck"] * (1.12 - 0.12 * e)
            rows.append(n.add([(px, y + py, foot_t - 2 + (lift + 42 - foot_t) * f) for px, py in outline(wide, deep, min(14, deep / 2), few)]))
        for a, b in zip(rows, rows[1:]):
            n.strip(a, b, mats["body"])
        n.cap(rows[0], mats["body"], back=True)
        n.cap(rows[-1], mats["body"])
        n.build(parent, sharp=50)
    elif st["type"] == "loop":
        # One round bar: down behind the panel, forward along the table and back up.
        r = st["neck"] / 2
        x = st["footWidth"] / 2 - r
        behind = goal = D / 2 + st["footDepth"] * 0.36
        ahead = behind - st["footDepth"] + 2 * r
        high = lift + H * 0.3
        for _ in range(12):
            # Rounding the bend shortens the foot, so move the corner back until the depth is right.
            path = rounded([(-x, D / 2 + r * 0.7, high), (-x, behind, r), (-x, ahead, r), (x, ahead, r), (x, behind, r), (x, D / 2 + r * 0.7, high)], min(26, x * 0.55), 10 if q["small"] else 4)
            behind += goal - max(p[1] for p in path)
        tube("loop", path, r, mats["edge"], 24 if q["small"] else 8, parent)
        # One plate on the back holds both ends, with the tilt joint in it.
        bar("clamp", back_frame(frame((0, D / 2 - 0.3, high - 11), (1, 0, 0), (0, 0, 1)), 0), st["footWidth"] + 8, 40, 10, r * 2 + 1.5, mats["body"], few, min(3, q["bevel"]), parent, 1.6)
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
        desk_set(dict(mats, light_keys=body.get("chin")), q, parent, min(-st["footDepth"] * 0.55, -D) - 34)
    return corners


def outline_reach(w, h, r, z):
    """Half the width of a rounded rectangle at height z."""
    pts = outline(w, h, r, 40)
    best = 0.0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
        if min(y0, y1) - 1e-9 <= z <= max(y0, y1) + 1e-9:
            best = max(best, x0 if abs(y1 - y0) < 1e-9 else x0 + (x1 - x0) * (z - y0) / (y1 - y0))
    return best


def watch_details(body, fr, dome, half_width, mats, q, parent):
    """Openings in the case, the parts in the dome and the keys that let go of the strap."""
    W, H, D = body["width"], body["height"], body["depth"]
    round_case = body["radius"] >= min(W, H) / 2 - 0.5

    def on_case(o, k):
        z = H / 2 - o["at"] - k * o.get("pitch", 0)
        s = 1 if o["side"] == "right" else -1
        x = half_width(z)
        a = math.atan2(z, x) if round_case else 0.0
        out, along = Vector((s * math.cos(a), math.sin(a), 0)), Vector((-s * math.sin(a), math.cos(a), 0))
        u = along
        v = (-out).cross(u)
        m = Matrix(((u.x, v.x, -out.x, s * x * MM), (u.y, v.y, -out.y, z * MM), (u.z, v.z, -out.z, o.get("depth", D / 2) * MM), (0, 0, 0, 1)))
        return fr @ m

    add_openings("case", body.get("openings", []), on_case, mats, q, parent)
    R, top = dome["radius"], dome["height"]
    level = lambda p: D + top * math.sqrt(max(0.0, 1 - (p / R) ** 2)) / math.sin(math.pi / 2 * 0.96)  # noqa: E731
    m = Mesh("sensors", fr)

    def spot(x, y, r, mat, lift=0.03):
        m.cap(m.add([(x + r * math.cos(t), y + r * math.sin(t), level(math.hypot(x + r * math.cos(t), y + r * math.sin(t))) + lift) for t in (2 * math.pi * i / 24 for i in range(24))]), mat, back=True)

    def plate(r0, r1, a0, a1, mat, n=28):
        """A piece of a ring that follows the dome."""
        rows = [[(r * math.cos(a), r * math.sin(a), level(r) + 0.03) for r in (r0 + (r1 - r0) * j / 4 for j in range(5))] for a in (a0 + (a1 - a0) * i / n for i in range(n + 1))]
        ids = [m.add(row) for row in rows]
        for a, b in zip(ids, ids[1:]):
            for j in range(4):
                m.face((a[j], b[j], b[j + 1], a[j + 1]), mat)

    kind = body.get("sensors", "none")
    if kind == "windows":
        for x in (-1, 1):
            for y in (-1, 1):
                spot(x * R * 0.23, y * R * 0.23, R * 0.158, mats["key"], 0.03)
                spot(x * R * 0.23, y * R * 0.23, R * 0.138, mats["coating"], 0.045)
        for a in (0.05, math.pi + 0.05):
            plate(R * 0.67, R * 0.925, a, a + math.pi - 0.1, mats["electrode"])
    elif kind == "lights":
        tilt = math.radians(38)
        for a in (tilt, tilt + math.pi):
            plate(R * 0.4, R * 0.8, a + 0.13, a + math.pi - 0.13, mats["plate"])
        for a in (0.35, 1.9, 3.5, 5.05):
            plate(R * 0.87, R * 0.955, a, a + 0.95, mats["plate"], 14)
        for x, y in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
            spot(x * R * 0.225, y * R * 0.225, R * 0.062, mats["coating"], 0.03)
            spot(x * R * 0.225, y * R * 0.225, R * 0.036, mats["light"], 0.045)
        for x, y in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
            spot(x * R * 0.17, y * R * 0.17, R * 0.045, mats["key"], 0.03)
    m.build(parent)
    if body.get("release"):
        for s in (-1, 1):
            at = back_frame(fr, D) @ Matrix.Translation(Vector((0, s * H * 0.3785 * MM, 0)))
            g = Mesh(f"release_{s}", at)
            a, b = ring(g, 7.9, 2.3, 1.15, -0.02, 8), ring(g, 7.9, 2.3, 1.15, -0.02, 8, 0.16)
            g.strip(a, b, mats["dark"])
            g.cap(b, mats["edge"])
            g.build(parent)


def build_watch(device, pose, mats, q, parent):
    body = pose["body"]
    W, H, D, rim = body["width"], body["height"], body["depth"], body["rim"]
    R = soft(body["radius"], body.get("smoothing"))
    fr = UPRIGHT(-D / 2)
    # Half as fine again as a phone: the outline of a round case stays within 0.01 mm of a circle.
    seg = q["corner"] * 3 // 2
    fine = q["small"]
    m = Mesh("body", fr)
    small = min(W, H)
    s = pose["screens"][0]
    rect = s["rect"]
    dome = body.get("dome") or {"radius": small * 0.32, "height": 1.3}
    # From the back: sensor dome, case, then the glass, which is still curving where the picture starts.
    steps = q["bevel"]
    prev = None
    for i in range(steps + 1):
        a = math.pi / 2 * (1 - i / steps) * 0.96
        r = dome["radius"] * math.cos(a)
        d = D + dome["height"] * math.sin(a) / math.sin(math.pi / 2 * 0.96)
        cur = ring(m, 2 * r, 2 * r, r, d, seg)
        if prev is None:
            m.cap(cur, mats["lens"], back=True)
        else:
            m.strip(prev, cur, mats["lens"] if r < dome["radius"] * 0.72 else mats["glass"])
        prev = cur
    c = body.get("edgeCurve") or {"inset": 2.0, "depth": D / 2, "power": 2}
    a, b, n = c["inset"], min(c["depth"], D / 2), c.get("power", 2)
    count = q["bevel"] * 2 + 2
    curve = []
    for i in range(count + 1):
        t = math.pi / 2 * i / count
        curve.append((a * (1 - max(0.0, math.cos(t)) ** (2 / n)), b * (1 - math.sin(t) ** (2 / n))))
    border = min(rect["x"], rect["y"])
    far = upto(curve, small / 2 - dome["radius"] - 0.6) if curve[-1][0] > small / 2 - dome["radius"] - 0.6 else curve
    near = with_stop(with_stop(upto(curve, border) if curve[-1][0] > border else curve, rim), rim + 0.09)
    for i, d in reversed(far):
        cur = ring(m, W, H, R, D - d, seg, i)
        m.strip(prev, cur, mats["body"] if i < far[-1][0] else mats["edge"])
        prev = cur
    last = 0.0
    for i, d in near:
        if i <= 1e-9 and D - 2 * b < 1e-6:
            continue
        cur = ring(m, W, H, R, d, seg, i)
        at = (i + last) / 2
        m.strip(prev, cur, mats["body"] if at < rim else mats["dark"] if at < rim + 0.09 else mats["glass"])
        prev, last = cur, i
    level = near[-1][1]
    cx, cy = rect["x"] + rect["w"] / 2 - W / 2, H / 2 - rect["y"] - rect["h"] / 2
    r = soft(s["radius"], s.get("smoothing"))
    hole = ring(m, rect["w"], rect["h"], r, level, seg, at=(cx, cy))
    m.strip(prev, hole, mats["glass"])
    m.build(parent)
    # The rest of the edge curve carries on inside the picture until the glass is flat.
    swell = [(0.0, level)] + [(i - border, d) for i, d in curve if i > border + 0.05] if level > 1e-3 else ()
    _, corners, _ = add_screen(s, W, H, fr, 0.0, dict(q, corner=seg), parent, dome=swell)
    if body.get("crown", True):
        k = body.get("controls") or {"crownAt": H * 0.115, "crownRadius": min(H * 0.085, D * 0.36), "crownProud": 2.4, "buttonAt": -H * 0.17, "buttonLength": H * 0.2, "buttonWidth": min(3.4, D * 0.3)}
        # The crown sits on a short collar that reaches into the case.
        half = lambda z: outline_reach(W, H, R, z)  # noqa: E731
        base = half(k["crownAt"]) - 1.2
        side = frame((base, 0, k["crownAt"]), (0, 1, 0), (0, 0, 1))
        rr, out = k["crownRadius"], W / 2 + k["crownProud"] - base
        g = Mesh("crown", side)
        turned(g, 0, 0, [(rr * 0.72, 0), (rr * 0.72, -1.35), (rr * 0.96, -1.4), (rr, -1.55), (rr, -out + 0.3), (rr * 0.93, -out), (rr * 0.5, -out), (rr * 0.45, -out + 0.12)], [mats["body"]] * 3 + [mats["edge"]] * 5, q["disc"])
        if fine and out > 2.2:
            ridges = 48
            for i in range(ridges):
                w = 2 * math.pi * i / ridges
                quad = [((rr + 0.03) * math.cos(w + da), (rr + 0.03) * math.sin(w + da), dd) for da, dd in ((-0.024, -1.62), (0.024, -1.62), (0.024, -out + 0.36), (-0.024, -out + 0.36))]
                g.face(g.add(quad), mats["dark"])
        g.build(parent)
        width = k.get("buttonWidth", 3.4)
        if R >= small / 2 - 0.5:
            # On a round case it follows the circle.
            a = math.asin(k["buttonAt"] / (W / 2))
            side = frame(((W / 2 - 1.3) * math.cos(a), 0, (W / 2 - 1.3) * math.sin(a)), (-math.sin(a), 0, math.cos(a)), (0, -1, 0))
            bar("button_0", side, k["buttonLength"], width, width / 2, 1.3 + 0.7, mats["body"], 6, min(3, q["bevel"]), parent, 0.35)
        else:
            base = half(k["buttonAt"]) - 1.3
            bar("button_0", frame((base, 0, k["buttonAt"]), (0, 0, 1), (0, -1, 0)), k["buttonLength"], width, width / 2, W / 2 - base + 0.45, mats["body"], 6, min(3, q["bevel"]), parent, 0.35)
    if fine:
        watch_details(body, fr, dome, half_width=lambda z: outline_reach(W, H, R, z), mats=mats, q=q, parent=parent)
    # The strap is closed, as if worn: an oval behind the case.
    sw, t = body["strapWidth"], 2.5
    b, a = H / 2 + 9.5, H * 0.6
    style = body.get("strap", "sport")
    # A flared strap starts deeper in the case and widens into it, without lugs.
    flared = style == "flared"
    start = math.asin((H * 0.35 if flared else H / 2 - 2.4) / b)
    yc = (-0.6 if flared else 1.2) + a * math.cos(start)
    n = 64 if q["small"] else 22
    near_case = [0.055 * i / 9 for i in range(9)] if q["small"] else [0.055 * i / 3 for i in range(3)]

    def flare(f):
        """1 where a flared strap enters the case, 0 from a few millimetres outside it. Same curve as frame.ts."""
        z = b * math.sin(start + (2 * math.pi - 2 * start) * min(f, 1 - f))
        return max(0.0, min(1.0, (H * 0.585 - z) / (H * 0.219))) ** 2 if flared and min(f, 1 - f) < 0.2 else 0.0

    def at(f, off):
        """Point and outward normal on the oval; f runs 0..1 from the top of the case round to the bottom."""
        ang = start + (2 * math.pi - 2 * start) * f
        y, z = yc - a * math.cos(ang), b * math.sin(ang)
        ny, nz = -math.cos(ang) / a, math.sin(ang) / b
        k = math.hypot(ny, nz)
        return y + ny / k * off, z + nz / k * off, (ny / k, nz / k)

    def band(name, f0, f1, base, wide, count, mat, full=t, tip=False):
        g = Mesh(name)
        prev = None
        e = 0.7
        places = [f0 + (f1 - f0) * i / count for i in range(count + 1)]
        if flared and name == "strap":
            places = near_case + [0.055 + 0.89 * i / count for i in range(count + 1)] + [1 - f for f in reversed(near_case)]
        for f in places:
            half = wide(f) / 2
            if flared and name == "strap" and min(f, 1 - f) < 0.2:
                # The end of the strap stays hidden inside the round case.
                z = b * math.sin(start + (2 * math.pi - 2 * start) * min(f, 1 - f))
                half = min(half, math.sqrt(H * H / 4 - z * z) - 1.7) if z < H * 0.385 else half
            thick = t + 1.7 * flare(f) if name == "strap" else full
            off = -thick / 2 if name == "strap" else base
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

    # Between the lugs the strap keeps its full width.
    held = 0.05 if style == "stitched" else 0.0
    width = lambda f: sw * (1 - 0.18 * min(1.0, 2.2 * max(0.0, min(f, 1 - f) - held))) + sw * 0.42 * flare(f)  # noqa: E731
    band("strap", 0.0, 1.0, -t / 2, width, n, mats["strap"])
    if q["small"]:
        # Overlapping tail with a buckle on the outside, near the bottom. A pin goes through a hole, and a loop holds the loose end.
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
        rod("buckle_pin", frame(Vector((0, y, z)) + Vector((0, *nrm)) * 1.75, tangent, (-1, 0, 0)), 0.75, 9.6, mats["edge"], 14, parent)
        y, z, nrm = at(0.614, -t / 2 - 0.5)
        bar("strap_loop", frame((0, y, z), (1, 0, 0), (0, nrm[1], -nrm[0])), width(0.614) + 2.2, 5, 1.1, t + 3.1, mats["strap"], 5, 3, parent, 0.6, under=mats["strap"])
        holes = Mesh("strap_holes")
        for f in (0.575, 0.653, 0.679):
            y, z, nrm = at(f, t / 2 + 2.2)
            tv = Vector((0, nrm[1], -nrm[0]))
            pts = []
            for j in range(12):
                p = Vector((0, y, z)) + Vector((1, 0, 0)) * 1.0 * math.cos(math.pi * j / 6) + tv * 1.0 * math.sin(math.pi * j / 6)
                pts.append(tuple(p))
            holes.cap(holes.add(pts), mats["dark"])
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
            # A pin through both lugs and the end of the strap. Its heads show on the outside.
            lz, ly = H / 2 - 6.5 + 10.5 * 0.66, D * 0.02 + 5.2 * 0.66 ** 2 - 0.6
            on_strap = min((at(f / 400, 0.0)[:2] for f in range(0, 60)), key=lambda p: math.hypot(p[0] - ly, p[1] - lz))
            rod(f"pin_{sz}", frame((0, 0.3 * ly + 0.7 * on_strap[0], sz * (0.3 * lz + 0.7 * on_strap[1])), (1, 0, 0), (0, 0, 1)), 0.6, sw + 2 * (1.75 + 1.55) + 0.3, mats["edge"], 16 if q["small"] else 8, parent)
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
    return {s["id"]: corners}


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


def forget_folders():
    """Blender saves the last folder of its file windows, which names the user's account. Overwrite it."""
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == "FILE_BROWSER" and space.params:
                    space.params.directory = b"/" * 1000  # a shorter text would leave the end of the old one in the file
                    space.params.directory = b"//"
