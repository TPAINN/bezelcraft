"""Joins finished frames and a sound file into an MP4: blender -b --factory-startup -P encode.py -- <frames-dir> <sound.wav> <out.mp4> <fps>"""
import os
import sys

import bpy

frames, sound, out, fps = sys.argv[sys.argv.index("--") + 1 :]
names = sorted(f for f in os.listdir(frames) if f.endswith((".png", ".jpg")))
scene = bpy.context.scene
r = scene.render
width, height = bpy.data.images.load(os.path.join(frames, names[0])).size
r.fps, r.resolution_x, r.resolution_y, r.resolution_percentage = int(fps), width, height, 100
# The frames already have their final colours.
scene.view_settings.view_transform, scene.view_settings.look = "Standard", "None"
scene.sequencer_colorspace_settings.name = "sRGB"
strips = scene.sequence_editor_create().strips
picture = strips.new_image("picture", os.path.join(frames, names[0]), 1, 1, fit_method="ORIGINAL")
for name in names[1:]:
    picture.elements.append(name)
picture.frame_final_duration = len(names)
strips.new_sound("sound", sound, 2, 1)
scene.frame_start, scene.frame_end = 1, len(names)
if hasattr(r.image_settings, "media_type"):
    r.image_settings.media_type = "VIDEO"
r.image_settings.file_format = "FFMPEG"
f = r.ffmpeg
f.format, f.codec, f.constant_rate_factor, f.ffmpeg_preset, f.gopsize = "MPEG4", "H264", "HIGH", "BEST", 24
f.audio_codec, f.audio_bitrate, f.audio_mixrate, f.audio_channels = "AAC", 192, 48000, "STEREO"
r.filepath = out
bpy.ops.render.render(animation=True)
