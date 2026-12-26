"""Write the finished meshes of the editable sources as plain triangles, so they can be measured without the exporter.

blender -b --factory-startup -P dump_sources.py -- <out-dir> <file.blend> [...]

Each source gives <name>.json (parts, materials) and <name>.bin (float32 millimetres and texture
coordinates, uint32 corners), in the axes of glTF: x right, y up, z towards the viewer.
"""
import json
import os
import sys

import bpy
import numpy as np

out, *files = sys.argv[sys.argv.index("--") + 1 :]
os.makedirs(out, exist_ok=True)
for file in files:
    bpy.ops.wm.open_mainfile(filepath=file, load_ui=False)
    graph = bpy.context.evaluated_depsgraph_get()
    name = os.path.splitext(os.path.basename(file))[0]
    parts, chunks, at = [], [], 0

    def put(array):
        global at
        chunks.append(array.tobytes())
        start = at
        at += array.nbytes
        return [start, int(array.size)]

    for o in bpy.context.scene.objects:
        if o.type != "MESH" or o.hide_render:
            continue
        made = o.evaluated_get(graph)
        mesh = made.to_mesh()
        mesh.calc_loop_triangles()
        co = np.empty(len(mesh.vertices) * 3, dtype=np.float64)
        mesh.vertices.foreach_get("co", co)
        m = np.array(o.matrix_world)
        world = (co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]) * 1000
        world = np.stack([world[:, 0], world[:, 2], -world[:, 1]], axis=1)
        loops = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get("vertex_index", loops)
        tri = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int32)
        mesh.loop_triangles.foreach_get("loops", tri)
        slot = np.empty(len(mesh.loop_triangles), dtype=np.int32)
        mesh.loop_triangles.foreach_get("material_index", slot)
        uv = None
        if mesh.uv_layers:
            uv = np.empty(len(mesh.loops) * 2, dtype=np.float32)
            mesh.uv_layers[0].uv.foreach_get("vector", uv)
            uv = uv.reshape(-1, 2)
            uv[:, 1] = 1 - uv[:, 1]
        tri = tri.reshape(-1, 3)
        for k in np.unique(slot):
            corners = tri[slot == k].reshape(-1)
            used, order = np.unique(corners, return_inverse=True)
            material = mesh.materials[k].name if len(mesh.materials) else ""
            part = {"node": o.name, "material": material, "points": put(world[loops[used]].astype(np.float32)), "order": put(order.astype(np.uint32))}
            if uv is not None:
                part["uv"] = put(uv[used].astype(np.float32))
            parts.append(part)
        made.to_mesh_clear()
    with open(os.path.join(out, f"{name}.bin"), "wb") as f:
        f.write(b"".join(chunks))
    with open(os.path.join(out, f"{name}.json"), "w") as f:
        json.dump({"parts": parts}, f)
    print("DUMPED", name, len(parts))
