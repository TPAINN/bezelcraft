"""Render settings, lights and camera shared by previews and plates."""
import bpy
from mathutils import Vector


def setup_cycles(scene, width, height, samples=192, denoise=True):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    scene.cycles.device = "CPU"
    for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            break
    c = scene.cycles
    c.samples = samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.03
    c.adaptive_min_samples = 24
    c.use_denoising = denoise
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_use_gpu = scene.cycles.device == "GPU"
    c.max_bounces = 8
    c.glossy_bounces = 5
    c.seed = 7
    c.sample_clamp_indirect = 6
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = width, height, 100
    r.film_transparent = True
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    r.image_settings.color_depth = "16"
    # Standard keeps light additive, so reflections can be added to a screenshot later.
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"


def world(scene, strength, colour=(1, 1, 1)):
    w = bpy.data.worlds.new("World")
    scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*colour, 1)
    bg.inputs[1].default_value = strength
    return w


def look_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def softbox(name, location, target, w, h, strength, colour=(1, 1, 1), visible=True):
    """Rectangular light whose brightness is set as radiance, so scale does not matter."""
    data = bpy.data.lights.new(name, "AREA")
    data.shape = "RECTANGLE"
    data.size, data.size_y = w, h
    data.energy = strength * w * h
    data.color = colour
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    look_at(obj, target)
    obj.visible_glossy = visible
    obj.visible_camera = False
    return obj


def camera(scene, focal, sensor=36.0):
    data = bpy.data.cameras.new("Camera")
    data.lens = focal
    data.sensor_width = sensor
    data.clip_start, data.clip_end = 0.01, 100
    obj = bpy.data.objects.new("Camera", data)
    scene.collection.objects.link(obj)
    scene.camera = obj
    return obj
