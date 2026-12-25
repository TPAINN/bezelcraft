---
title: Recipes
description: The file that describes one mockup, so it can be made again.
order: 3
---

# Recipes

A recipe is a JSON file that describes one picture: the scene, the devices, the screenshots, the background and the size. With the same recipe, assets and Bezelcraft version, flat and studio scenes give the same file, byte for byte, on the same platform.

```json
{
  "$schema": "../schemas/recipe.schema.json",
  "recipeVersion": 1,
  "preset": "responsive@1.0.0",
  "devices": [
    { "slot": "laptop", "screen": { "src": "../shots/desktop.png" } },
    { "slot": "tablet", "screen": { "src": "../shots/tablet.png" } },
    { "slot": "phone", "device": "phone-max@1.0.0", "finish": "silver", "screen": { "src": "../shots/phone.png", "fit": "cover", "focus": "top" } }
  ],
  "background": { "type": "linear", "from": "#eef1f0", "to": "#c9d2d0", "angle": 160 },
  "text": [{ "text": "One product, three sizes", "x": 0.5, "y": 0.08 }],
  "output": { "width": 1920, "height": 1200 }
}
```

Anything you leave out comes from the preset.

| Field | Meaning |
|---|---|
| `preset` | Scene, as `id`, `id@1` or `id@1.0.0` |
| `devices[].slot` | Which place in the scene; `bezelcraft presets <id>` lists them |
| `devices[].device`, `pose`, `finish`, `orientation` | Replace the default device or its look |
| `devices[].screen.src` | Screenshot, relative to the recipe file. It must stay inside the project |
| `devices[].screen.fit` | `cover` crops, `contain` adds bars, `exact` fails if the ratio is off by more than one percent |
| `background` | `transparent`, `solid`, `linear` or `studio` |
| `text` | Up to a few headlines. Positions are fractions of the canvas |
| `glare` | Studio scenes only: 0 removes screen reflections, 1 is normal, 2 is strong |
| `output` | Width and height in pixels. Give one and the other follows |

The full definition is in [`schemas/recipe.schema.json`](../schemas/recipe.schema.json). Fifteen working examples are in [`examples/recipes`](../examples/recipes).

`bezelcraft validate my.recipe.json` checks a recipe without rendering it. `bezelcraft credits --recipe my.recipe.json` lists what each asset is and whether it needs a credit line.
