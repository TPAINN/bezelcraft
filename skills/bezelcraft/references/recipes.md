# Recipes

A recipe is a small JSON file that describes one image. The same recipe, assets and Bezelcraft version give the same file, byte for byte, on the same platform.

```json
{
  "recipeVersion": 1,
  "preset": "responsive@1.0.0",
  "devices": [
    { "slot": "laptop", "screen": { "src": "../shots/desktop.png" } },
    { "slot": "tablet", "screen": { "src": "../shots/tablet.png" } },
    { "slot": "phone", "device": "phone-max@2.0.0", "finish": "ink", "screen": { "src": "../shots/phone.png", "fit": "cover", "focus": "top" } }
  ],
  "background": { "type": "linear", "from": "#eef1f0", "to": "#c9d2d0", "angle": 160 },
  "text": [{ "text": "One product, three sizes", "x": 0.5, "y": 0.08 }],
  "output": { "width": 1920, "height": 1200 }
}
```

- `src` is relative to the recipe file and must stay inside the project.
- `preset` and `device` accept `id`, `id@1` or `id@1.0.0`. Saved recipes pin the exact version.
- Leave out anything you want the preset to decide.
- `background` types: `transparent`, `solid` (`color`), `linear` (`from`, `to`, `angle`), `studio` (`center`, `edge`, `x`, `y`, `spread`).
- `text` positions are fractions of the canvas. `size` is a fraction of its height, `align` is `left`, `center` or `right`.

Render it with `bezelcraft render --recipe mockups/home.recipe.json --out mockups/home.png`. To refresh a set of images after the app changes, replace the screenshots and render each recipe again with `--overwrite`.

Check a recipe without rendering: `bezelcraft validate mockups/home.recipe.json`.
