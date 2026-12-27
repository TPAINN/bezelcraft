# Contributing

New devices, presets, fixes and clearer words are all welcome. For anything large, open an issue first so nobody works in vain.

## Set up

You need Node.js 22.18 or newer, and 22.23.4 or newer for the site, because Astro asks for it.

```sh
npm install
npm test
```

Tests that use a browser need Chrome or Edge and are skipped without one. Blender 5.3 is needed only to build 3D models or studio scenes.

| Command | What it does |
|---|---|
| `npm run bezelcraft -- <command>` | Runs the tool from source |
| `npm test` | Unit, command line, safety, picture and MCP tests |
| `npm run typecheck` | Checks types |
| `npm run catalog` | Rebuilds frames, masks, checksums and the registry from the device files |
| `npm run docs` | Rebuilds the command reference and catalogue pages |
| `npm run build` | Compiles the packages |
| `npm run gallery` | Opens the site locally while you edit it |
| `npm run test:gallery` | Builds the site and checks it in a browser |

## Where things are

| Folder | Contents |
|---|---|
| `catalog` | Devices and presets. Edit these |
| `assets` | Files made from the catalogue. Do not edit by hand |
| `packages/bezelcraft` | Library and command line. `src/core` runs anywhere, `src/node` uses files |
| `packages/live` | The 3D camera and page capture |
| `packages/mcp` | The MCP server |
| `skills/device-mockups` | The agent skill |
| `apps/gallery` | The website |
| `scripts/asset-pipeline` | Blender models and studio scenes |
| `scripts/film.mjs` | The 15-second film: Blender frames, titles and a soundtrack made in code. `--tall` makes the upright version |
| `scripts/ads.mjs` | The adverts for Instagram stories and posts: Blender photographs and titles |

## Add a device or preset

Follow [Add a device](../docs/add-a-device.md). A preset is one file in `catalog/presets`; copy the closest one.

## Rights

By contributing you agree that your code is released under the MIT licence and your devices, scenes and pictures under CC0 1.0, and you confirm that you made them or have the right to release them this way. You keep your copyright in code. Record the author name you want in the device file. A pseudonym is fine.

If any part comes from elsewhere, name the source and its licence in the pull request. Work with unclear rights is not merged.

## Pull requests

- Keep each one about a single thing.
- Add or change a test when behaviour changes.
- Do not loosen a test to make it pass. If a reference picture has to change, include the old and new picture and say why.
- Never add screenshots of real people, clients or private data. Use the demo app in `examples`.

If you want a first task, see [good first issues](../docs/maintainers/good-first-issues.md).
