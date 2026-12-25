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


def lights(scene, key=14.0, fill=0.2, side=11.0, scale=1.0, target=(0, 0, 0.1), key_at=(-0.9, -0.55, 1.25), side_at=(1.25, 0.15, 0.5), back_at=(0.1, 1.2, 0.8), key_size=(0.95, 0.75)):
    """Large overhead key, tall strip from the right, soft return from behind."""
    studio.world(scene, fill)
    t = Vector(target)
    at = lambda v: t + Vector(v) * scale  # noqa: E731
    studio.softbox("key", at(key_at), t, key_size[0] * scale, key_size[1] * scale, key)
    studio.softbox("side", at(side_at), t, 0.22 * scale, 1.2 * scale, side)
    studio.softbox("back", at(back_at), t, 1.1 * scale, 0.4 * scale, side * 0.7)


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


PLATES = {
    "hero-phone": {
        "aspect": 4 / 3, "stage": hero_phone, "finishes": ["graphite", "silver"],
        "note": "Phone floating above a surface, seen from the upper right.",
        "devices": [{"slot": "phone", "device": "phone-slim", "at": (0.012, -0.072, 0.045), "pitch": -84, "roll": -5, "turn": 0}],
        "camera": {"focal": 85, "at": (0.222, -0.352, 0.438), "look": (0.004, 0.0, 0.036), "roll": 0},
    },
    "trio": {
        "aspect": 16 / 9, "stage": trio, "finishes": ["silver", "graphite"],
        "note": "Laptop, tablet and phone standing on one surface, seen slightly from above.",
        "devices": [
            {"slot": "laptop", "device": "laptop-thin", "at": (-0.034, 0.05, 0), "turn": 0},
            {"slot": "tablet", "device": "tablet-11", "at": (0.166, -0.1, 0), "pitch": -11, "turn": -13},
            {"slot": "phone", "device": "phone-slim", "at": (-0.19, -0.14, 0), "pitch": -10, "turn": 14},
        ],
        "camera": {"focal": 85, "at": (0.0, -1.6, 0.34), "look": (0.0, 0, 0.108)},
    },
    "desk": {
        "aspect": 4 / 3, "stage": desk, "finishes": ["silver", "graphite"],
        "note": "Laptop on a low round plinth, three-quarter view.",
        "devices": [{"slot": "laptop", "device": "laptop-thin", "at": (0, 0, 0.0345), "turn": 27}],
        "camera": {"focal": 85, "at": (0.0, -1.35, 0.52), "look": (0, 0, 0.115)},
    },
    "duo": {
        "aspect": 4 / 3, "stage": duo, "finishes": ["graphite", "silver"],
        "note": "Tablet with a phone in front of it, seen from the left.",
        "devices": [
            {"slot": "tablet", "device": "tablet-11", "at": (0.03, 0.03, 0), "pitch": -12, "turn": 20},
            {"slot": "phone", "device": "phone-slim", "at": (-0.085, -0.1, 0), "pitch": -12, "turn": 20},
        ],
        "camera": {"focal": 85, "at": (0.0, -1.04, 0.29), "look": (-0.02, 0, 0.116)},
    },
    "overhead": {
        "aspect": 4 / 3, "stage": overhead, "finishes": ["graphite", "silver"],
        "note": "Tablet and phone lying flat, seen from directly above in low side light.",
        "devices": [
            {"slot": "tablet", "device": "tablet-11", "at": (-0.075, -0.125, 0.0035), "pitch": -90, "turn": 0},
            {"slot": "phone", "device": "phone-slim", "at": (0.105, -0.07, 0.0045), "pitch": -90, "turn": 0},
        ],
        "camera": {"focal": 100, "at": (-0.012, -0.001, 1.36), "look": (-0.012, 0, 0), "roll": 14},
    },
}
