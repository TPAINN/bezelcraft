---
title: Add a device
description: From measurements to a frame, a mask and a 3D model.
order: 6
---

# Add a device

One JSON file describes a device in millimetres. Its SVG frames, screen masks and 3D model are generated from it, so they always agree.

## 1. Check that it can be included

- Draw it yourself from measurements, or describe a common format. Do not trace a manufacturer's artwork, marketing picture or CAD file.
- Leave out logos, brand names and distinctive decoration. Name it for what it is, such as "Compact phone".
- State where the numbers come from in `provenance.dimensionBasis`. Use `fidelity: generic` for common proportions.
- `fidelity: measured` needs a record in [`references/devices`](../references/README.md): the product you compared with, each number with its source, date and tolerance, and what you could not find out. `node scripts/measure.mjs my-device` then compares the finished model with it. Write down facts only. Do not add drawings or photos.
- If any part is someone else's work, its licence must be on the [accepted list](licensing.md#accepted-licences). If you are not sure, open an asset request instead of a pull request.

## 2. Write the file

Copy the closest device in [`catalog/devices`](../catalog/devices), change `id`, `name` and `summary`, and set `version` to `1.0.0` and `status` to `beta`. Then edit the body and the screen:

- `body.kind` is `slab`, `laptop`, `display`, `watch` or `browser`.
- `screens[].rect` is the lit area, measured from the top left corner of the body.
- `screens[].capture.viewport` is the page size a browser would report. Keep its ratio within one percent of the screen.
- `cutouts` are cameras that cover the screen. `safeArea` is where content should keep clear of them.

[Device files](device-schema.md) lists every field. Check your work as you go:

```powershell
bezelcraft validate catalog/devices/my-device.json
```

## 3. Generate the 2D files

```powershell
npm run catalog
```

This writes the frames and masks, updates the registry and records a SHA-256 for each file.

## 4. Generate the 3D model

This step needs [Blender](https://www.blender.org) 5.3 on your path. Skip it if you do not have Blender, and say so in the pull request.

```powershell
node scripts/asset-pipeline/models.mjs my-device
```

It builds the model, saves the editable `.blend` file in `assets/sources`, exports three GLB files, and stops if the Khronos validator, the screen mapping or the size limits fail. Run `npm run catalog` again to record the files.

## 5. Look at it

Render it with a real screenshot, in every finish and pose:

```powershell
bezelcraft render --device my-device --screen examples/screens/phone-slim.png --out out/my-device.png
```

Look at the model from every side. This writes one sheet with six flat views, a ruler and close-ups, and one with a full turn:

```powershell
node --conditions=bezelcraft-source scripts/views.mjs my-device
```

Then run the tests. They check that the four corners of a test image land on the four corners of your screen, within three quarters of a pixel.

```powershell
npm test
```

Attach one front and one angled picture to the pull request.
