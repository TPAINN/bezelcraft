"""Build GLB models and editable .blend sources from the device specs.

blender -b --factory-startup -P export_models.py -- <repo> <work-dir> <device> [<device> ...]

Writes raw GLBs to <work-dir>; scripts/asset-pipeline/models.mjs optimises and validates them.
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bezel_lib as bz  # noqa: E402

repo, work, *ids = sys.argv[sys.argv.index("--") + 1 :]


def join_body(root):
    """One node per screen and one for everything else keeps draw calls to one per material."""
    parts = [o for o in root.children_recursive if o.type == "MESH" and not o.name.startswith("screen_")]
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = body.data.name = "body"
    while body.data.uv_layers:
        body.data.uv_layers.remove(body.data.uv_layers[0])


def export(path):
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_copyright="CC0-1.0 Bezelcraft contributors",
    )


for device_id in ids:
    device = bz.load_device(repo, device_id)
    if device["poses"][0]["body"]["kind"] not in bz.BUILDERS:
        continue
    many = len(device["poses"]) > 1
    for pose in device["poses"]:
        name = device_id + ("-" + pose["id"] if many else "")
        # Editable source: full detail, separate named parts.
        bpy.ops.wm.read_factory_settings(use_empty=True)
        root, _, _ = bz.build(device, pose["id"], quality=bz.DETAIL[0])
        bz.fix_normals(root.children_recursive)
        bpy.context.scene.unit_settings.length_unit = "MILLIMETERS"
        for m in bpy.data.materials:
            m.use_backface_culling = True
        source = os.path.join(repo, "assets", "sources", name + ".blend")
        os.makedirs(os.path.dirname(source), exist_ok=True)
        bpy.context.preferences.filepaths.save_version = 0
        bz.forget_folders()
        bpy.ops.wm.save_as_mainfile(filepath=source, compress=True, relative_remap=False)
        for lod in (0, 1):
            bpy.ops.wm.read_factory_settings(use_empty=True)
            root, _, _ = bz.build(device, pose["id"], quality=bz.DETAIL[lod])
            bz.fix_normals(root.children_recursive)
            for m in bpy.data.materials:
                m.use_backface_culling = True
                # Clear coat is a glTF extension; the exported files use core glTF only.
                if m.node_tree:
                    m.node_tree.nodes["Principled BSDF"].inputs["Coat Weight"].default_value = 0
            join_body(root)
            export(os.path.join(work, f"{name}.lod{lod}.glb"))
        print("EXPORTED", name)
