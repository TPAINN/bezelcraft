# bezelcraft

Puts your screenshots into open, unbranded device frames, on your own computer. 21 devices and 22 scenes are included, and rendering needs no browser, graphics card or network.

```sh
npx bezelcraft render --preset hero-phone --screen shots/home.png --out mockups/home.png
```

```js
import { Catalog, recipeFromFlags, render } from 'bezelcraft';

const catalog = await Catalog.open();
const recipe = await recipeFromFlags(catalog, { device: 'phone-slim', screens: ['shots/home.png'] });
await render({ recipe, catalog, out: 'mockups/home.png' });
```

- `npx bezelcraft presets` lists the scenes and `npx bezelcraft list` the devices. `npx bezelcraft describe hero-phone` explains one of them.
- `npx bezelcraft batch --screens shots --out-dir mockups/all` renders every screenshot in a folder.
- `--json` prints one object. Error codes are stable and there are no prompts.
- `--save-recipe` writes a file that recreates the picture.

Add `bezelcraft-live` for free 3D angles and page capture, or `bezelcraft-mcp` for a local MCP server.

Needs Node.js 22.18 or newer. Code is MIT. Devices and scenes are CC0 1.0. The devices are unbranded and follow the size and layout of real hardware. The project is not affiliated with any manufacturer.
