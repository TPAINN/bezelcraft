---
name: bezelcraft
description: Put screenshots of an app or website into realistic device mockups (phone, foldable, tablet, laptop, monitor, browser window, watch, e-reader, TV) and save them as PNG, WebP, JPEG, SVG or GLB, rendered on this computer. Use when someone asks for a device mockup, device frame, README hero, app store style shot, social card, or a product image made from a screenshot or a local page.
license: MIT
compatibility: Needs Node.js 22.18 or newer. The optional 3D camera and page capture also need Chrome or Edge. Works offline once installed.
metadata:
  version: "0.2.0"
---

# Bezelcraft

Bezelcraft is a command-line tool. It works on local files and uploads nothing.

## Before you start

Check that it runs:

```
npx --no-install bezelcraft --version
```

If that fails, stop and tell the user that the project needs the `bezelcraft` package. Ask before you install it. It is not on npm yet, so it has to come from a clone of the Bezelcraft repository: `npm run build` there, then `npm install --save-dev <clone>/packages/bezelcraft <clone>/packages/live` here. Do not make a stand-in picture some other way. Inside the clone itself, use `npm run bezelcraft -- <command>`.

Add `--json` to any command for one JSON object on stdout. On failure `ok` is `false` and `error` has `code`, `message` and usually `hint`. Follow the hint.

## Workflow

1. **Get a screenshot at the right size.** Ask which device the user wants, or pick one that fits the product. See its viewport:

   ```
   bezelcraft describe phone-slim --json
   ```

   Use `poses[].screens[].capture`. If the user already has a screenshot, use that, and find a device it fits: `bezelcraft search --aspect 1170x2532`. Search also takes words (`iphone`, `android` and `dynamic island` find the closest unbranded design), `--category` and `--pose`. For a page running on this computer (needs `bezelcraft-live`):

   ```
   bezelcraft capture --url http://localhost:3000 --device phone-slim --out shots/home.png
   ```

2. **Choose a scene.** `bezelcraft presets` lists them. `bezelcraft describe <scene>` shows its screens, the size each one wants and the exact command.
   - `flat` scenes are vector drawings. They take many devices, any size, and can export SVG.
   - `studio` scenes are 3D models rendered in advance with real light and shadow. Camera and devices are fixed.

3. **Render, and save a recipe** so the image can be made again after the app changes:

   ```
   bezelcraft render --preset graphite --device phone-slim --screen shots/home.png --out mockups/home.webp --save-recipe mockups/home.recipe.json --json
   ```

   Use `.webp` for a README or a web page: a studio picture is about 50 KB, and 1 MB as `.png`.

   For several screens, name each slot: `--screen laptop=a.png --screen tablet=b.png --screen phone=c.png`.

   For a folder of screenshots, one picture each: `bezelcraft batch --screens shots --device phone-slim --out-dir mockups`. Repeat `--device` to get every screenshot on each device.

4. **Look at the image.** Open the file and check it. Read `warnings` in the result: they report heavy cropping and enlarged screenshots.

5. **Report** the output path, its size, and any warning. If `credits.required` is true, give the user the credits file. Devices that ship with Bezelcraft are CC0 and need no credit.

## Choosing well

| The user wants | Use |
|---|---|
| One phone on a plain page | `--preset front` or `isolated` (transparent) |
| A README or landing page hero | `--preset trio` (laptop, tablet, phone), `workspace` (desktop computer, tablet, phone) or `browser-hero --text "..."` |
| A laptop and a phone together | `--preset laptop-phone` |
| A phone at an angle | `--preset hero-phone`, or `landscape-phone` on its side |
| Folding phones | `--preset foldables`, or `live --device phone-fold --pose book` |
| A watch app | `--preset watches` |
| A dark interface | `--preset graphite`, or `--finish silver` on a dark background |
| A social post | `--preset story-phone`, `social-card --text "..."` or `--size story` |
| A diagram-ready or editable file | `--out file.svg` with a flat scene |
| An angle no preset has | `bezelcraft live --yaw -30 --pitch 12` |
| A file for their own 3D scene | `bezelcraft fetch phone-slim --format glb --out assets` |

More detail: [commands and options](references/commands.md), [recipes](references/recipes.md).

## Rules

- Never stretch a screenshot. If the ratio is wrong, capture again at the right viewport, or use `--fit contain`. `--fit exact` fails instead of cropping.
- Do not put real customer data, names, email addresses or keys in a mockup. If a screenshot shows any, tell the user and suggest demo data.
- Devices are original and unbranded. They have the size of real hardware and are not models of a product. Do not call one an iPhone, Galaxy or MacBook, and do not add a logo to it.
- Keep every path inside the project. The tool refuses paths outside it; do not widen `--root` to get around that without asking.
- Existing files are kept. Use `--overwrite` only when replacing the user's earlier output is what they asked for.
- Capturing a site that is not on this computer needs `--allow-origin <origin>`. Ask first.
