"""The 15-second film: 360 frames at 24 a second, in ten takes.

blender -b --factory-startup -P film.py -- <repo> <out-dir> <take> [--tall] [--frames 0,40,80] [--scale 50] [--samples 64]

--tall is the upright version for stories, 1080 x 1920. Its devices stand in the middle, with the words above them.
Titles and sound are added by scripts/film.mjs. Beats are 12 frames apart, and every cut or hit falls on one.
"""
import argparse
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import brand_shots as shots  # noqa: E402
import realism  # noqa: E402
import studio  # noqa: E402

FPS = 24
TALL = "--tall" in sys.argv
PAPER, BLUE, SKY = shots.PAPER, "#26348f", "#aab6f0"


def clamp(t):
    return max(0.0, min(1.0, t))


def span(f, a, b):
    return clamp((f - a) / (b - a))


def out(t, p=3):
    return 1 - (1 - t) ** p


def into(t, p=3):
    return t ** p


def both(t):
    return t * t * (3 - 2 * t)


def settle(t, bounce=0.12):
    """Arrive fast, go a little too far and come to rest."""
    return 1 - math.exp(-6 * t) * math.cos(t * 9) * (1 - t) if bounce else out(t)


def turn(deg, axis="Z", about=(0, 0, 0)):
    a = Vector(about)
    return Matrix.Translation(a) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-a)


def move(*v):
    return Matrix.Translation(Vector(v))


class Track:
    """Sets one object on every frame, so that Blender only has to blend between neighbours."""

    def __init__(self, o, at):
        o.rotation_mode = "QUATERNION"
        last = None
        for f in range(FIRST - 1, LAST + 2):
            place, spin, size = at(f).decompose()
            if last and spin.dot(last) < 0:
                spin.negate()
            last = spin
            o.location, o.rotation_quaternion, o.scale = place, spin, size
            for path in ("location", "rotation_quaternion", "scale"):
                o.keyframe_insert(path, frame=f)
        curves(o)


def curves(o):
    action = o.animation_data.action
    found = getattr(action, "fcurves", None)
    if found is None:
        found = [c for layer in action.layers for strip in layer.strips for bag in strip.channelbags for c in bag.fcurves]
    for c in found:
        for k in c.keyframe_points:
            k.interpolation = "LINEAR"


def lens_track(focal, path, stop=None, shift=(0, 0)):
    """`path(f)` gives the camera's place, what it looks at and what is sharp. `shift` slides the picture without turning the camera."""
    scene = bpy.context.scene
    cam = studio.camera(scene, focal)
    cam.data.shift_x, cam.data.shift_y = shift

    def at(f):
        place, look = (Vector(v) for v in path(f)[:2])
        return Matrix.Translation(place) @ (look - place).to_track_quat("-Z", "Y").to_matrix().to_4x4()

    Track(cam, at)
    if stop:
        cam.data.dof.use_dof = True
        cam.data.dof.aperture_fstop = stop
        for f in range(FIRST - 1, LAST + 2):
            place, look, *sharp = (Vector(v) for v in path(f))
            cam.data.dof.focus_distance = ((sharp or [look])[0] - place).dot((look - place).normalized())
            cam.data.dof.keyframe_insert("focus_distance", frame=f)
    return cam


def snap(scene):
    """A flat screenshot, a command, and then the phone it belongs to."""
    shots.sweep(SKY, rough=0.7)
    shots.daylight((0, 0, 0.12), key=32, fill=0.62, scale=1.0)
    phone = shots.put("phone-max", "orange", (0, 0, 0))
    rest = phone.matrix_world.copy()
    glass = next(o for o in phone.children_recursive if o.name.startswith("screen_"))
    card = glass.copy()
    card.data = glass.data.copy()
    scene.collection.objects.link(card)
    shots.lit_screen(card, os.path.join(shots.REPO, "examples", "screens", "phone-standard.png"), 1.0)
    held = glass.matrix_world.copy()
    card.parent = None
    middle = Vector((0, 0, 0.0817))
    hit = 72

    def pose(f):
        drift = 0.0025 * math.sin(f / 24 * 1.7)
        swing = -5 + 5 * both(span(f, 0, 44)) - 31 * both(span(f, 46, 74)) - 9 * out(span(f, 72, 120), 2)
        kick = 0.006 * math.exp(-(f - hit) / 5) * math.sin((f - hit) / 2.2) if f >= hit else 0
        lean = -4 * both(span(f, 46, 74))
        x = 0.0 if TALL else 0.066 + 0.008 * both(span(f, 46, 80))
        low = 1 - out(span(f, -1, 14), 4)
        swing -= 38 * low
        return move(x, 0, 0.034 + drift - 0.24 * low) @ turn(swing, "Z", middle) @ turn(lean, "X", middle) @ move(0, kick, 0)

    def body(f):
        away = 1 - into(span(f, 40, hit), 1.7)
        return pose(f) @ move(0.3 * away, 0.2 * away, -0.05 * away) @ turn(-70 * away, "Z", middle) @ turn(14 * away, "Y", middle) @ rest

    Track(phone, body)
    Track(card, lambda f: pose(f) @ move(0, -0.00004, 0) @ held)
    near = 0.1 if TALL else 0.0
    lens_track(70, lambda f: ((0.0, -0.7 + near + 0.03 * out(span(f, 72, 120), 2) - 0.03 * both(span(f, 0, 60)), 0.14), (0.0, 0, 0.115)), 16, (0, 0.135) if TALL else (0, 0))


def lenses(scene):
    """A slow glide over the cameras while a light travels across the metal."""
    shots.sweep(BLUE, rough=0.7)
    phone = shots.put("phone-max", "orange", (0, 0, 0), turn=180, pitch=0)
    rest = phone.matrix_world.copy()
    at = shots.find(phone, "BZ_Lens")
    key, strip = shots.lens_light(at)
    n = LAST - FIRST
    p = lambda f: (f - FIRST) / n  # noqa: E731
    pose = lambda f: turn(-34 + 24 * both(p(f)) + 6 * p(f)) @ turn(-7, "X")  # noqa: E731
    Track(phone, lambda f: pose(f) @ rest)
    for light, a, b in ((key, (-0.62, -0.34, 0.42), (-0.12, -0.6, 0.5)), (strip, (0.5, -0.3, 0.12), (0.18, -0.62, 0.24))):
        Track(light, lambda f, a=a, b=b: (lambda c: Matrix.Translation(c) @ (at - c).to_track_quat("-Z", "Y").to_matrix().to_4x4())(Vector(a).lerp(Vector(b), p(f))))

    def path(f):
        t = p(f)
        look = at + Vector((-0.004 - 0.014 * t, 0, -0.006 - 0.016 * t))
        place = at + Vector((0.13 - 0.12 * both(t), -0.27 - 0.11 * out(t, 2), 0.035 + 0.02 * t))
        if TALL:
            look = pose(f) @ Vector((0, at.y, at.z - 0.02))
        return place, look, at + Vector((0, 0.002, 0))

    lens_track(85, path, 13, (0, 0.17) if TALL else (0, 0))


def flash_card(colour, device, finish, focal, eye, look, stop=16, spin=30, key=30, scale=0.5, fill=0.6, near=1.0, upright=None, **how):
    """One device for one beat: it swings in quickly and slows down before the cut. `near` moves the camera for the upright film, `upright` gives it a view of its own."""

    def stage(scene):
        shots.sweep(colour, rough=0.65)
        thing = shots.put(device, finish, (0, 0, 0), **how)
        rest = thing.matrix_world.copy()
        shots.daylight(look, key=key, fill=fill, scale=scale)
        n = LAST - FIRST + 1
        t = lambda f: clamp((f - FIRST + 1) / n)  # noqa: E731
        Track(thing, lambda f: turn(spin * (1 - out(t(f), 4)) - 2.5 * t(f)) @ rest)
        a, b = (Vector(v) for v in (upright if TALL and upright else (eye, look)))
        if TALL:
            a = b + (a - b) * near
        # In the wide film the device stands right of the middle and leaves room for the words.
        lens_track(focal, lambda f: (b + (a - b) * (1.0 + 0.16 * (1 - out(t(f), 3))), b), stop, (0, 0.09) if TALL else (-0.13, 0))

    return stage


def finale(scene):
    """Everything lands around the logo."""
    shots.sweep(PAPER)
    shots.daylight((0, 0, 0.08), key=30, fill=0.7)
    logo = shots.logo(0.25, 0.055, (0.0, 0.03, 0), turn=-11, colour=shots.ANODISED, rough=0.24)
    if TALL:
        cast = [
            (logo, 0, (0, 0, 0.5), 24),
            (shots.put("tablet-11", "silver", (-0.125, 0.15, 0), turn=16, pitch=-9, shot="tablet-11-crate"), 5, (-0.5, 0.0, 0), -30),
            (shots.put("phone-fold", "graphite", (0.142, 0.1, 0), turn=-20, pose="book", shot="phone-fold-book"), 8, (0.5, 0.0, 0), 28),
            (shots.put("phone-max", "orange", (0.112, -0.075, 0), turn=180 - 17, pitch=15), 11, (0.0, -0.1, 0.9), 60),
            (shots.put("phone-flip", "silver", (-0.095, -0.13, 0), turn=16, pose="half", shot="phone-flip-half"), 13, (-0.4, -0.3, 0), -50),
            (shots.put("watch-round", "silver", (0.02, -0.17, 0), turn=-22, pitch=-12, shot="watch-round"), 15, (0.4, -0.35, 0), 60),
        ]
    else:
        cast = [
            (logo, 0, (0, 0, 0.42), 24),
            (shots.put("laptop-thin", "silver", (-0.272, 0.08, 0), turn=18, shot="laptop-thin-crate"), 5, (-0.75, 0.0, 0), -20),
            (shots.put("phone-fold", "graphite", (0.312, 0.06, 0), turn=-18, pose="book", shot="phone-fold-book"), 8, (0.7, 0.0, 0), 28),
            (shots.put("phone-max", "orange", (0.126, -0.062, 0), turn=180 - 17, pitch=15), 11, (0.0, -0.1, 0.8), 60),
            (shots.put("phone-flip", "silver", (-0.082, -0.125, 0), turn=16, pose="half", shot="phone-flip-half"), 13, (-0.5, -0.3, 0), -50),
            (shots.put("watch-round", "silver", (0.218, -0.12, 0), turn=-22, pitch=-12, shot="watch-round"), 15, (0.5, -0.25, 0), 60),
        ]
    # Before anything moves: the lamp belongs to the place where the phone comes to rest.
    shots.glint(cast[3][0], (0.01, -1.85, 0.72) if TALL else (0.01, -2.06, 0.4))
    for o, start, far, spin in cast:
        rest = o.matrix_world.copy()
        at = rest.translation.copy()

        def path(f, rest=rest, at=at, start=start, far=far, spin=spin):
            left = 1 - out(span(f - FIRST, start - 5, start + 9), 4)
            return move(*(c * left for c in far)) @ turn(spin * left, "Z", at) @ rest

        Track(o, path)
    # Everything stands low in the picture; the name goes above it.
    end = lambda f: out(span(f, FIRST, LAST), 2)  # noqa: E731
    if TALL:
        lens_track(85, lambda f: ((-0.02 + 0.03 * end(f), -1.95 + 0.1 * end(f), 0.72), (0, 0, 0.12)), 11, (0, 0.09))
    else:
        lens_track(85, lambda f: ((-0.02 + 0.03 * end(f), -2.18 + 0.12 * end(f), 0.4), (-0.026, 0, 0.142)), 11, (0, 0.045))


# take: first frame, last frame, stage
TAKES = {
    "snap": (0, 119, snap),
    "lenses": (120, 191, lenses),
    "watch": (192, 203, flash_card("#e9836b", "watch-round", "silver", 100, (0.05, -0.34, 0.075), (0, 0, 0.03), scale=0.3, upright=((0.064, -0.35, 0.079), (0.013, 0, 0.032)), turn=-24, pitch=-10, shot="watch-round")),
    "keys": (204, 215, flash_card("#c9c3e6", "laptop-studio", "silver", 70, (-0.12, -0.62, 0.36), (-0.01, -0.03, 0.045), spin=16, key=40, upright=((-0.3, -1.72, 0.72), (0, -0.01, 0.1)), turn=-24, shot="laptop-studio")),
    "fold": (216, 227, flash_card("#f2c14e", "phone-fold", "graphite", 85, (0.0, -0.86, 0.2), (0, 0, 0.074), turn=-16, near=0.83, pose="book", shot="phone-fold-book")),
    "tablet": (228, 239, flash_card("#9fb8a2", "tablet-11", "silver", 85, (0.0, -1.2, 0.22), (0, 0, 0.12), near=0.83, turn=24, pitch=-9, shot="tablet-11", scale=0.7)),
    "flip": (240, 251, flash_card("#8f9df0", "phone-flip", "silver", 85, (0.0, -0.54, 0.21), (0, -0.01, 0.04), turn=26, pose="half", upright=((0.009, -0.56, 0.22), (0.009, -0.01, 0.046)), shot="phone-flip-half", scale=0.4)),
    "monitor": (252, 263, flash_card("#d9a9c4", "desktop-aio", "silver", 85, (0.0, -2.35, 0.45), (0, 0, 0.225), turn=-20, near=1.04, shot="desktop-aio", scale=1.1)),
    "finale": (264, 359, finale),
}

ap = argparse.ArgumentParser()
ap.add_argument("repo")
ap.add_argument("out")
ap.add_argument("take", choices=TAKES)
ap.add_argument("--tall", action="store_true")
ap.add_argument("--frames")
ap.add_argument("--scale", type=int, default=100)
ap.add_argument("--samples", type=int, default=32)
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])

FIRST, LAST, stage = TAKES[a.take]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
studio.setup_cycles(scene, *((1080, 1920) if TALL else (1920, 1080)), samples=a.samples)
r = scene.render
r.resolution_percentage, r.fps = a.scale, FPS
r.film_transparent, r.use_persistent_data = False, True
r.image_settings.color_mode, r.image_settings.color_depth = "RGB", "8"
r.image_settings.compression = 30
r.use_motion_blur, r.motion_blur_shutter = True, 0.45
scene.cycles.adaptive_threshold, scene.cycles.adaptive_min_samples = 0.03, 12
# The accurate prefilter takes longer than the picture itself, but small lenses turn grainy without it.
scene.cycles.denoising_prefilter = "ACCURATE" if a.take == "finale" else "FAST"
scene.cycles.max_bounces, scene.cycles.glossy_bounces, scene.cycles.diffuse_bounces = 6, 4, 3
scene.frame_start, scene.frame_end = FIRST, LAST
shots.set_view(scene)
stage(scene)
realism.enrich()
frames = [int(f) for f in a.frames.split(",")] if a.frames else range(FIRST, LAST + 1)
for f in frames:
    target = os.path.join(a.out, f"{f:04}.png")
    # A stopped run goes on where it ended.
    if not a.frames and os.path.exists(target):
        continue
    scene.frame_set(f)
    r.filepath = target
    bpy.ops.render.render(write_still=True)
    print("FRAME", f, flush=True)
