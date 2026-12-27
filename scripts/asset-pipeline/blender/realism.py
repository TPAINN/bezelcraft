"""Surface detail for rendered pictures: grain, coatings and tiny unevenness that a small web model cannot carry.

The exported models keep their plain materials. Only the plates and the photographs use this.
"""
import bpy


def _grain(mat, size_mm, bump, rough=0.0, stretch=None):
    """Fine noise on the surface. `size_mm` is the size of a grain, `rough` how much the shine varies."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    p = nodes["Principled BSDF"]
    if p.inputs["Normal"].is_linked:
        return
    where = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1000 / size_mm
    noise.inputs["Detail"].default_value = 2
    source = where.outputs["Object"]
    if stretch:
        mapping = nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = stretch
        links.new(source, mapping.inputs["Vector"])
        source = mapping.outputs["Vector"]
    links.new(source, noise.inputs["Vector"])
    b = nodes.new("ShaderNodeBump")
    b.inputs["Strength"].default_value = bump
    b.inputs["Distance"].default_value = size_mm * 0.0002
    links.new(noise.outputs["Fac"], b.inputs["Height"])
    links.new(b.outputs["Normal"], p.inputs["Normal"])
    if rough:
        r = p.inputs["Roughness"].default_value
        spread = nodes.new("ShaderNodeMapRange")
        spread.inputs["To Min"].default_value, spread.inputs["To Max"].default_value = max(0.02, r - rough), r + rough
        wide = nodes.new("ShaderNodeTexNoise")
        wide.inputs["Scale"].default_value = 1000 / (size_mm * 60)
        links.new(where.outputs["Object"], wide.inputs["Vector"])
        links.new(wide.outputs["Fac"], spread.inputs["Value"])
        links.new(spread.outputs["Result"], p.inputs["Roughness"])


def enrich():
    """Refine every device material in the scene by its name."""
    # The two halves of a laptop are blasted with fine beads: the metal scatters light instead of mirroring the screen.
    blasted = {s.material for o in bpy.data.objects if o.name.split(".")[0] in ("base", "lid") for s in o.material_slots}
    for mat in bpy.data.materials:
        if not mat.use_nodes or "Principled BSDF" not in mat.node_tree.nodes or mat.get("bz_rich"):
            continue
        p = mat.node_tree.nodes["Principled BSDF"].inputs
        kind = mat.name.split("_")[1] if mat.name.startswith("BZ_") else None
        if kind in ("Body", "Chassis", "Trackpad"):
            if kind == "Trackpad" or (kind == "Body" and mat in blasted):
                p["Metallic"].default_value = 0.62
                p["Roughness"].default_value = 0.4 if kind == "Trackpad" else 0.48
            _grain(mat, 0.12, 0.22, 0.006)
        elif kind == "Edge":
            _grain(mat, 0.2, 0.05, 0.02)
        elif kind == "Back":
            # Etched glass: a soft surface with a clear layer deep below it.
            _grain(mat, 0.08, 0.12, 0.02)
        elif kind in ("Key", "KeyLight", "Grille", "Dark"):
            _grain(mat, 0.1, 0.25)
        elif kind == "Strap":
            _grain(mat, 0.3, 0.2, 0.05)
            p["Sheen Weight"].default_value, p["Sheen Roughness"].default_value = 0.08, 0.4
        elif kind in ("Lens", "Coating"):
            # Coated glass: hardly any shine, and what is left is violet on one element and green on the next.
            p["Specular Tint"].default_value = (0.78, 0.76, 1.0, 1) if kind == "Lens" else (0.5, 0.72, 0.85, 1)
            p["Specular IOR Level"].default_value = 0.25 if kind == "Lens" else 0.6
            p["Coat Weight"].default_value = 0.0
        elif mat.name.startswith("plate_screen") or kind in ("Glass", "Cut"):
            # Display glass is coated against reflections; the screenshot has to stay clear under it.
            p["Specular IOR Level"].default_value = 0.22
            p["Coat Weight"].default_value = 0.0
        else:
            continue
        mat["bz_rich"] = True
