"""Studio scenes. Distances are metres, angles are degrees. All props are original geometry."""
import math

import bpy
from mathutils import Vector

import bezel_lib as bz
import studio


def ground(size=6.0):
    bpy.ops.mesh.primitive_plane_add(size=size)
    p = bpy.context.object
    p.name = "ground"
    p.is_shadow_catcher = True
    p.data.materials.append(bz.material("ground", (0.8, 0.8, 0.8, 1), 0, 0.9))
    return p


# White paper has to come out white: with less light every metal looks like grey plastic.
GAIN = 1.9
# A smaller key draws the edge of a shadow. One is as soft as an overcast sky.
CRISP = 0.6


def lights(scene, key=14.0, fill=0.2, side=11.0, scale=1.0, target=(0, 0, 0.1), key_at=(-0.9, -0.55, 1.25), side_at=(1.25, 0.15, 0.5), back_at=(0.1, 1.2, 0.8), key_size=(0.95, 0.75)):
    """Overhead key, tall strip from the right, soft return from behind."""
    studio.world(scene, fill * GAIN)
    t = Vector(target)
    at = lambda v: t + Vector(v) * scale  # noqa: E731
    studio.softbox("key", at(key_at), t, key_size[0] * scale * CRISP, key_size[1] * scale * CRISP, key * GAIN / CRISP**2)
    studio.softbox("side", at(side_at), t, 0.22 * scale, 1.2 * scale, side * GAIN)
    studio.softbox("back", at(back_at), t, 1.1 * scale, 0.4 * scale, side * 0.7 * GAIN)


def plinth(radius, height, z=0.0, colour="#d9d6cf"):
    """Low turned disc with a soft edge."""
    m = bz.Mesh("plinth")
    seg, steps, e = 160, 8, min(6.0, height * 300)
    R, H = radius * 1000, height * 1000
    rings = [(R, 0.0)] + [(R - e * (1 - math.cos(t)), H - e * (1 - math.sin(t))) for t in [math.pi / 2 * i / steps for i in range(steps + 1)]]
    mat = bz.material("plinth", bz.srgb(colour), 0, 0.72)
    prev = None
    for r, h in rings:
        cur = m.add([(r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), h + z * 1000) for i in range(seg)])
        if prev:
            m.strip(prev, cur, mat)
        prev = cur
    m.cap(prev, mat)
    return m.build()


def hero_phone(scene):
    ground()
    # The key sits far enough back that its reflection only crosses the lower left corner of the glass.
    lights(scene, key=15, fill=0.24, side=16, scale=0.42, target=(0, 0, 0.03), key_at=(-1.5, 0.15, 1.15), side_at=(1.3, -0.5, 0.75), back_at=(-0.2, 1.4, 0.7))


def trio(scene):
    ground()
    lights(scene, key=10, fill=0.26, side=12, scale=0.8, target=(0, 0, 0.1), key_at=(-0.9, -0.5, 1.5))


def desk(scene):
    ground()
    lights(scene, key=10, fill=0.24, side=13, scale=0.75, target=(0, 0, 0.12), key_at=(-1.0, -0.35, 1.5))
    return [plinth(0.225, 0.034)]


def duo(scene):
    ground()
    lights(scene, key=10, fill=0.25, side=13, scale=0.6, target=(0, 0, 0.1), key_at=(-1.0, -0.5, 1.45))


def overhead(scene):
    ground()
    lights(scene, key=26, fill=0.3, side=5, scale=0.9, target=(0, 0, 0), key_at=(-1.1, 0.75, 0.95), side_at=(1.2, -0.4, 1.0), back_at=(0.4, 1.3, 0.9), key_size=(0.42, 0.34))


def foldables(scene):
    ground()
    lights(scene, key=11, fill=0.25, side=14, scale=0.5, target=(0, 0, 0.06), key_at=(-1.1, -0.2, 1.5), side_at=(1.3, 0.45, 0.7), back_at=(0.1, 0.8, 1.9))


def workspace(scene):
    ground(9)
    lights(scene, key=11, fill=0.27, side=11, scale=1.25, target=(0, 0, 0.15), key_at=(-1.0, -0.4, 1.5))


def landscape_phone(scene):
    ground()
    lights(scene, key=12, fill=0.22, side=16, scale=0.36, target=(0, 0, 0.05), key_at=(-1.2, -0.1, 1.4), side_at=(1.35, -0.2, 0.6))
    return [plinth(0.108, 0.02)]


def story_phone(scene):
    ground()
    lights(scene, key=11, fill=0.24, side=15, scale=0.42, target=(0, 0, 0.09), key_at=(-1.15, -0.15, 1.35), side_at=(1.25, -0.15, 0.55))
    return [plinth(0.054, 0.028)]


def tent(scene):
    ground()
    lights(scene, key=10, fill=0.25, side=13, scale=0.72, target=(0, 0, 0.09), key_at=(-1.0, -0.3, 1.5))


def watches(scene):
    ground()
    lights(scene, key=12, fill=0.24, side=15, scale=0.24, target=(0, 0, 0.03), key_at=(-1.1, -0.3, 1.4), side_at=(1.3, -0.2, 0.6))


def sunlit(scene):
    """Low sun through a window: one small, strong source, blue sky from the other side, white cards for the metal."""
    ground()
    studio.world(scene, 0.46, (0.88, 0.94, 1.0))
    t = Vector((0, 0, 0.08))
    studio.softbox("sun", (-1.4, 0.5, 1.75), t, 0.075, 0.075, 5600, (1.0, 0.95, 0.88))
    studio.softbox("deck", (0.1, 1.5, 1.15), t, 1.5, 0.7, 7)
    studio.softbox("side", (1.5, -0.5, 0.6), t, 0.3, 1.4, 5)


PLATES = {
    "sunlit": {
        "version": "1.0.0",
        "aspect": 4 / 3, "stage": sunlit, "finishes": ["silver", "graphite"],
        "note": "Large laptop in low sun that throws one long, crisp shadow, three-quarter view from the right.",
        "devices": [{"slot": "laptop", "device": "laptop-studio", "at": (-0.03, 0, 0), "turn": -31}],
        "camera": {"focal": 85, "at": (0.0, -1.7, 0.85), "look": (0.03, 0, 0.098)},
    },
    "hero-phone": {
        "version": "2.0.0",
        "aspect": 4 / 3, "stage": hero_phone, "finishes": ["graphite", "silver"],
        "note": "Phone floating above a surface, seen from the upper right.",
        "devices": [{"slot": "phone", "device": "phone-slim", "at": (0.012, -0.072, 0.045), "pitch": -84, "roll": -5, "turn": 0}],
        "camera": {"focal": 85, "at": (0.222, -0.352, 0.438), "look": (0.004, 0.0, 0.036), "roll": 0},
    },
    "trio": {
        "version": "2.0.0",
        "aspect": 16 / 9, "stage": trio, "finishes": ["silver", "graphite"],
        "note": "Laptop, tablet and phone standing on one surface, seen slightly from above.",
        "devices": [
            {"slot": "laptop", "device": "laptop-thin", "at": (-0.034, 0.05, 0), "turn": 0},
            {"slot": "tablet", "device": "tablet-11", "at": (0.166, -0.1, 0), "pitch": -11, "turn": -13},
            {"slot": "phone", "device": "phone-standard", "at": (-0.202, -0.14, 0), "pitch": -10, "turn": 14},
        ],
        "camera": {"focal": 85, "at": (0.0, -1.6, 0.34), "look": (0.0, 0, 0.108)},
    },
    "desk": {
        "version": "2.0.0",
        "aspect": 4 / 3, "stage": desk, "finishes": ["silver", "graphite"],
        "note": "Laptop on a low round plinth, three-quarter view.",
        "devices": [{"slot": "laptop", "device": "laptop-thin", "at": (0, 0, 0.0345), "turn": 27}],
        "camera": {"focal": 85, "at": (0.0, -1.35, 0.52), "look": (0, 0, 0.115)},
    },
    "duo": {
        "version": "2.0.0",
        "aspect": 4 / 3, "stage": duo, "finishes": ["graphite", "silver"],
        "note": "Tablet with a phone in front of it, seen from the left.",
        "devices": [
            {"slot": "tablet", "device": "tablet-11", "at": (0.03, 0.03, 0), "pitch": -12, "turn": 20},
            {"slot": "phone", "device": "phone-slim", "at": (-0.096, -0.1, 0), "pitch": -12, "turn": 20},
        ],
        "camera": {"focal": 85, "at": (0.0, -1.04, 0.29), "look": (-0.02, 0, 0.116)},
    },
    "overhead": {
        "version": "2.0.0",
        "aspect": 4 / 3, "stage": overhead, "finishes": ["graphite", "silver"],
        "note": "Tablet and phone lying flat, seen from directly above in low side light.",
        "devices": [
            {"slot": "tablet", "device": "tablet-11", "at": (-0.075, -0.125, 0.0035), "pitch": -90, "turn": 0},
            {"slot": "phone", "device": "phone-slim", "at": (0.105, -0.07, 0.0045), "pitch": -90, "turn": 0},
        ],
        "camera": {"focal": 100, "at": (-0.012, -0.001, 1.36), "look": (-0.012, 0, 0), "roll": 14},
    },
    "foldables": {
        "version": "2.0.0",
        "aspect": 4 / 3, "stage": foldables, "finishes": ["graphite", "silver"],
        "note": "Book-style foldable standing half open behind a half-open flip phone.",
        "devices": [
            {"slot": "book", "device": "phone-fold", "pose": "book", "at": (-0.052, 0.045, 0), "turn": 10},
            {"slot": "flip", "device": "phone-flip", "pose": "half", "at": (0.082, -0.03, 0), "turn": -20},
        ],
        "camera": {"focal": 85, "at": (0.0, -0.86, 0.385), "look": (0.006, 0, 0.066)},
    },
    "workspace": {
        "version": "2.0.0",
        "aspect": 16 / 9, "stage": workspace, "finishes": ["silver", "graphite"],
        "note": "All-in-one desktop with keyboard and mouse, a tablet and a phone on one table.",
        "devices": [
            {"slot": "desktop", "device": "desktop-aio", "at": (-0.02, 0.06, 0), "turn": 0},
            {"slot": "tablet", "device": "tablet-13", "at": (0.368, -0.03, 0), "pitch": -14, "turn": -17},
            {"slot": "phone", "device": "phone-max", "at": (-0.345, -0.12, 0), "pitch": -14, "turn": 17},
        ],
        "camera": {"focal": 85, "at": (0.03, -2.55, 0.74), "look": (0.036, 0, 0.205)},
    },
    "landscape-phone": {
        "version": "2.0.0",
        "aspect": 16 / 9, "stage": landscape_phone, "finishes": ["ink", "graphite"],
        "note": "Large phone in landscape, leaning back on a low round plinth.",
        "devices": [{"slot": "phone", "device": "phone-max", "landscape": True, "at": (0, -0.012, 0.0203), "pitch": -17, "turn": 21}],
        "camera": {"focal": 85, "at": (0.0, -0.74, 0.2), "look": (0, 0, 0.047)},
    },
    "story-phone": {
        "version": "2.0.0",
        "aspect": 9 / 16, "width": 2160, "stage": story_phone, "finishes": ["sand", "graphite"],
        "note": "Phone standing on a small plinth in a tall frame, seen from slightly above.",
        "devices": [{"slot": "phone", "device": "phone-slim", "at": (0, 0.004, 0.0283), "pitch": -9, "turn": 24}],
        "camera": {"focal": 85, "at": (0.0, -0.66, 0.2), "look": (0, 0, 0.088)},
    },
    "tent": {
        "version": "2.0.0",
        "aspect": 4 / 3, "stage": tent, "finishes": ["ink", "silver"],
        "note": "Convertible laptop standing like a tent, screen facing the viewer.",
        "devices": [{"slot": "laptop", "device": "laptop-convertible", "pose": "tent", "at": (0, 0, 0), "turn": 24}],
        "camera": {"focal": 85, "at": (0.0, -1.3, 0.4), "look": (0, 0, 0.09)},
    },
    "watches": {
        "version": "2.0.0",
        "aspect": 4 / 3, "stage": watches, "finishes": ["silver", "graphite"],
        "note": "Round and square watch standing on their closed straps.",
        "devices": [
            {"slot": "round", "device": "watch-round", "at": (-0.031, 0.006, 0), "pitch": -12, "turn": 22},
            {"slot": "square", "device": "watch-square", "at": (0.032, -0.006, 0), "pitch": -12, "turn": -20},
        ],
        "camera": {"focal": 100, "at": (0.0, -0.43, 0.13), "look": (0.0015, 0, 0.034)},
    },
}
