---
title: JavaScript
description: Render mockups from your own Node.js code.
order: 5
---

# JavaScript

The `bezelcraft` package is the same code the command line uses. It is written in TypeScript and includes its types.

```js
import { Catalog, recipeFromFlags, render } from 'bezelcraft';

const catalog = await Catalog.open();
const recipe = await recipeFromFlags(catalog, {
  preset: 'graphite',
  device: 'phone-slim',
  screens: ['shots/home.png'],
});

const result = await render({ recipe, catalog, out: 'mockups/home.png', overwrite: true });
console.log(result.output.width, result.output.sha256, result.warnings);
```

`render` takes any [recipe](recipes.md) object, so you can also write one by hand. `root` sets the project folder that paths may not leave. It defaults to the current folder. `signal` accepts an `AbortSignal`.

`renderBatch` does the same for a folder. A file that cannot be read is reported and the rest are still made:

```js
import { Catalog, renderBatch } from 'bezelcraft';

const catalog = await Catalog.open();
const { made, failed } = await renderBatch({ catalog, screens: 'shots', devices: ['phone-slim'], outDir: 'mockups/all', size: '800' });
console.log(made, failed);
```

Errors are instances of `BezelError` with `code`, `message` and usually `hint`.

## Frames in your own page

`frameSvg(device, { finish, pose, orientation })` returns the frame as an SVG string with a real hole where the screen is, and `maskSvg` returns the screen shape. Both work in a browser.

```js
import { Catalog, frameSvg } from 'bezelcraft';

const catalog = await Catalog.open();
const svg = frameSvg(await catalog.device('phone-slim'), { finish: 'silver' });
```

## 3D

`renderLive` from `bezelcraft-live` renders from any angle in Chrome or Edge. The class it uses, `Stage` from `bezelcraft-live/stage`, runs in a web page and is what the gallery's 3D preview is built on.

If you use the GLB files in your own three.js scene, the display is a separate mesh. Its material is named `BZ_Screen_<screen id>`, its texture coordinates run from 0 to 1 with the image upright, and its size matches the screen in the device file. Set your screenshot as the emissive map to keep its colours exact.
