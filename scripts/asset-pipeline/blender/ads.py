"""Photographs for the social adverts, one idea and one colour each. Words are added by scripts/ads.mjs.

blender -b --factory-startup -P ads.py -- <repo> <out-dir> <advert> <story|post|square> [--draft]

A draft is small and uses the processor, so it can run beside another render.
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

SIZES = {"story": (1080, 1920), "post": (1080, 1350), "square": (1080, 1080)}
SKY, SUN, CORAL, YELLOW = "#a9b4f2", "#f0a985", "#e9836b", "#f2c14e"


def look(focal, eye, target, shift, stop=16, sharp=None):
    """`shift` moves the picture down, so the words fit above it."""
    cam = studio.camera(bpy.context.scene, focal)
    cam.location = eye
    studio.look_at(cam, target)
    cam.data.shift_y = shift
    cam.data.dof.use_dof = True
    cam.data.dof.aperture_fstop = stop
    cam.data.dof.focus_distance = (Vector(sharp or target) - Vector(eye)).length


def before(shape):
    """The plain screenshot behind, the same screenshot on a phone in front."""
    shots.sweep(SKY, rough=0.7)
    shots.daylight((0, 0, 0.1), key=32, fill=0.62)
    phone = shots.put("phone-max", "orange", (0.036, -0.045, 0), turn=-24, pitch=-6, shot="phone-standard")
    glass = next(o for o in phone.children_recursive if o.name.startswith("screen_"))
    flat = glass.copy()
    flat.data = glass.data.copy()
    bpy.context.scene.collection.objects.link(flat)
    shots.lit_screen(flat, os.path.join(shots.REPO, "examples", "screens", "phone-standard.png"), 1.0)
    flat.parent = None
    turned = phone.matrix_world.inverted() @ glass.matrix_world
    flat.matrix_world = Matrix.Translation((-0.041, 0.05, 0.012)) @ Matrix.Rotation(math.radians(9), 4, "Z") @ turned
    far = {"story": 0.76, "post": 0.6}[shape]
    look(70, (0, -far, 0.15), (0, 0, 0.088), {"story": 0.085, "post": 0.13}[shape])


def laptop(shape):
    """Low sun, one long shadow."""
    shots.sweep(SUN, rough=0.7)
    studio.world(bpy.context.scene, 0.5, (0.9, 0.95, 1.0))
    t = Vector((0, 0, 0.08))
    studio.softbox("sun", (-1.4, 0.1, 1.55), t, 0.08, 0.08, 4300, (1.0, 0.94, 0.86))
    studio.softbox("deck", (0.1, 0.8, 1.5), t, 1.2, 0.5, 5)
    studio.softbox("wall", (0.0, 0.3, 1.6), (0.0, 1.3, 0.3), 1.8, 0.3, 18)
    shots.put("laptop-studio", "silver", (-0.01, 0, 0), turn=-27, shot="laptop-studio")
    k = {"story": 1.24, "post": 0.9}[shape]
    b = Vector((0.026, -0.01, 0.1))
    look(85, b + (Vector((-0.1, -1.75, 0.72)) - b) * k, b, {"story": 0.085, "post": 0.12}[shape])


def lenses(shape):
    """The cameras, close enough to count the glass."""
    shots.sweep(shots.BLUE, rough=0.7)
    phone = shots.put("phone-max", "orange", (0, 0, 0), turn=180 - 14, pitch=7)
    at = shots.find(phone, "BZ_Lens")
    shots.lens_light(at)
    middle = Vector((phone.matrix_world.translation.x + 0.004, at.y, at.z - 0.02))
    k = {"story": 1.0, "post": 0.8}[shape]
    look(85, middle + Vector((0.03, -0.37, 0.05)) * k, middle, {"story": 0.175, "post": 0.275}[shape], 14, at)


def watches(shape):
    shots.sweep(CORAL, rough=0.65)
    shots.daylight((0, 0, 0.03), key=30, fill=0.7, scale=0.3)
    shots.put("watch-round", "silver", (-0.026, 0.012, 0), turn=-22, pitch=-10, shot="watch-round")
    shots.put("watch-square", "silver", (0.027, -0.014, 0), turn=20, pitch=-10, shot="watch-square")
    k = {"story": 1.0, "post": 0.74}[shape]
    b = Vector((0.001, 0, 0.03))
    look(100, b + Vector((0.0, -0.56, 0.12)) * k, b, {"story": 0.095, "post": 0.15}[shape])


def foldables(shape):
    shots.sweep(YELLOW, rough=0.65)
    shots.daylight((0, 0, 0.06), key=30, fill=0.65, scale=0.5)
    shots.put("phone-fold", "graphite", (-0.02, 0.045, 0), turn=-14, pose="book", shot="phone-fold-book")
    shots.put("phone-flip", "silver", (0.048, -0.085, 0), turn=22, pose="half", shot="phone-flip-half")
    k = {"story": 1.12, "post": 0.84}[shape]
    b = Vector((0.014, 0, 0.066))
    look(85, b + Vector((0.0, -0.98, 0.3)) * k, b, {"story": 0.085, "post": 0.1}[shape])


def everything(shape):
    """The last picture of the upright film."""
    shots.sweep(shots.PAPER)
    shots.daylight((0, 0, 0.08), key=30, fill=0.7)
    shots.logo(0.25, 0.055, (0.0, 0.03, 0), turn=-11, colour=shots.ANODISED, rough=0.24)
    shots.put("tablet-11", "silver", (-0.125, 0.15, 0), turn=16, pitch=-9, shot="tablet-11-crate")
    shots.put("phone-fold", "graphite", (0.142, 0.1, 0), turn=-20, pose="book", shot="phone-fold-book")
    phone = shots.put("phone-max", "orange", (0.112, -0.075, 0), turn=180 - 17, pitch=15)
    shots.put("phone-flip", "silver", (-0.095, -0.13, 0), turn=16, pose="half", shot="phone-flip-half")
    shots.put("watch-round", "silver", (0.02, -0.17, 0), turn=-22, pitch=-12, shot="watch-round")
    k = {"story": 1.0, "post": 0.8, "square": 0.73}[shape]
    b = Vector((0, 0, 0.12))
    eye = b + Vector((0.01, -1.85, 0.6)) * k
    shots.glint(phone, eye)
    look(85, eye, b, {"story": 0.09, "post": 0.11, "square": 0.14}[shape], 11)


ADS = {"before": before, "laptop": laptop, "lenses": lenses, "watches": watches, "foldables": foldables, "everything": everything}

ap = argparse.ArgumentParser()
ap.add_argument("repo")
ap.add_argument("out")
ap.add_argument("advert", choices=ADS)
ap.add_argument("shape", choices=SIZES)
ap.add_argument("--draft", action="store_true")
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
studio.setup_cycles(scene, *SIZES[a.shape], samples=10 if a.draft else 160)
scene.render.film_transparent = False
if a.draft:
    scene.cycles.device = "CPU"
    scene.cycles.denoising_use_gpu = False
    scene.render.resolution_percentage = 34
    scene.render.threads_mode, scene.render.threads = "FIXED", 4
shots.set_view(scene)
ADS[a.advert](a.shape)
realism.enrich()
scene.render.filepath = os.path.join(a.out, f"{a.advert}-{a.shape}.png")
bpy.ops.render.render(write_still=True)
print("ADVERT", a.advert, a.shape)
