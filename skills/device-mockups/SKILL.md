---
name: device-mockups
description: Put screenshots of an app or website onto a realistic phone, laptop, tablet, foldable, monitor, browser window, watch, e-reader or TV. Use whenever a picture should show a screenshot on one device or several together, such as a mockup, device frame, README hero, app store shot, social card or product image.
license: MIT
compatibility: Needs Node.js 22.18 or newer. The optional 3D camera and page capture also need Chrome or Edge. Works offline once installed.
metadata:
  version: "0.2.2"
---

# Bezelcraft

A command-line tool that works on local files and uploads nothing. `bezelcraft` below stands for this launcher, run from the user's project folder. `<skill>` is the folder of this file:

```
node "<skill>/scripts/bezelcraft.mjs" render --preset hero-phone --screen shot.png --out mockups/home.webp --save-recipe mockups/home.recipe.json
```

That is a complete render. Pick the scene from the table, run it, look at the picture once, and report. Most requests need nothing else.

If the tool is not set up yet, it names the one command that fetches the dependencies. Show that to the user and ask before you run it. Do not make a stand-in picture some other way.

Read the plain output: it has every size, note, error and hint. `--json` is for scripts and up to 18 times longer.

## Scenes

| The user wants | Arguments |
|---|---|
| A phone, for a README or a page | `--preset hero-phone --screen a.png` |
| Any one device, straight on | `--preset front --device phone-slim --screen a.png`, or `--preset isolated` for a transparent background |
| A laptop and a phone next to each other | `--preset laptop-phone --screen laptop=a.png --screen phone=b.png` |
| A README or landing page hero | `--preset trio --screen laptop=a.png --screen tablet=b.png --screen phone=c.png` |
| Every screen size | `--preset workspace --screen desktop=a.png --screen tablet=b.png --screen phone=c.png` |
| A website in a browser | `--preset browser-hero --screen a.png --text "Headline"` |
| A phone on its side | `--preset landscape-phone --screen a.png` |
| Folding phones | `--preset foldables --screen book=a.png --screen flip=b.png` |
| A watch app | `--preset watches --screen round=a.png --screen square=b.png` |
| A dark interface | `--preset graphite --device phone-slim --screen a.png` |
| A social post | `--preset story-phone --screen a.png`, or `--preset social-card --screen a.png --text "Headline"` |
| An angle no scene has | `bezelcraft live --device phone-slim --screen a.png --yaw -30 --pitch 12 --out b.png` |
| A file for their own 3D scene | `bezelcraft fetch phone-slim --format glb --out assets` |
| A folder of screenshots, one picture each | `bezelcraft batch --screens shots --device phone-slim --out-dir mockups` |

`bezelcraft presets` lists all scenes, `bezelcraft list` the devices, 20 at a time, `bezelcraft describe <id>` one of either.

For a layout no scene offers, render each device with `--preset isolated` and join the pictures with a short Node.js script. The image library `sharp` is already there: `<skill>/../../node_modules/sharp` in the plugin, or `node_modules/sharp` in the project. Devices in a scene may overlap a little; that still counts as next to each other.

## Options

- `--bg transparent` or `--bg "#dfe6f2"`, `--finish silver`, `--size 1600x900`. All others: `bezelcraft render --help`.
- `.webp` for a README or a web page: a 3D picture is about 50 KB, and 1 MB as `.png`. Scenes drawn flat can also be saved as `.svg`.
- The output says `transparent background` when it is, so there is no need to test the file. The soft see-through shadow can look like a dark smudge in an image viewer and is right as it is. `--shadow 0` leaves it out.
- To compare scenes, render with `--size 800`: small pictures cost fewer tokens to look at.
- `--save-recipe` lets the image be made again after the app changes: [recipes](references/recipes.md).

## Screenshots

A `Note:` in the output means heavy cropping or an enlarged screenshot. Then find a device that fits, `bezelcraft search --aspect 1170x2532`, or capture again. Search also takes words: `iphone`, `android` and `dynamic island` find the closest unbranded design.

With no screenshot yet, capture a page that runs on this computer at the size of the device (needs `bezelcraft-live`):

```
bezelcraft capture --url http://localhost:3000 --device phone-slim --out shots/home.png
```

## Rules

- Report the path, the size and any note. If the output says `Credit required`, pass on the credits file.
- Never stretch a screenshot. `--fit contain` adds a margin, `--fit exact` fails instead of cropping.
- Keep real customer data, names, email addresses and keys out of mockups. If a screenshot shows any, tell the user and suggest demo data.
- Devices are unbranded and not official models of any product. Do not call one an iPhone, Galaxy or MacBook, and do not add a logo.
- Keep every path inside the project. Ask before widening `--root`.
- Use `--overwrite` for your own drafts. Ask before replacing a picture the user already had.
- Capturing a site that is not on this computer needs `--allow-origin <origin>`. Ask first.
