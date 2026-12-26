---
title: Commands
description: Every command, option and exit status.
order: 4
---

# Commands

Generated from `bezelcraft <command> --help`. Every command also takes `--json`, `--root <dir>` and `--help`.

## render

```text
Put screenshots into devices and save an image

Usage: bezelcraft render --screen <image> [--device <id>] [--preset <id>] --out <file>
       bezelcraft render --recipe <recipe.json> --out <file>

  --screen <image>                      Screenshot (PNG, JPEG, WebP). For several screens: --screen phone=a.png --screen laptop=b.png
  --device <id>                         Device to use; see `bezelcraft list`
  --preset <id>                         Scene to use; see `bezelcraft presets` (default: front)
  --out <file>                          .png, .webp, .jpg, or .svg for flat scenes
  --finish, --pose, --orientation       Device options; see `bezelcraft inspect <id>`
  --fit cover|contain|exact             cover crops, contain pads, exact fails on a mismatch. Never stretches (default: cover)
  --focus top|center|bottom|left|right  Which part survives a crop (default: top)
  --bg <value>                          transparent, #hex, #from,#to[,angle] or studio:#center,#edge
  --size <value>                        1600x1200, 1600, x1200, 2x, 4k, og, github, square, portrait, story
  --shadow 0..1, --glare 0..2           Shadow strength (flat) and screen reflections (studio)
  --text <headline>                     Headline drawn with a bundled font; \n starts a new line
  --recipe <file>                       Render a saved recipe exactly
  --save-recipe <file>                  Save this render as a recipe with pinned versions
  --overwrite                           Replace the output and the saved recipe if they exist
  --blank                               Allow screens without a screenshot
```

## batch

```text
Render a folder of screenshots, one picture each

Usage: bezelcraft batch --screens <folder> --out-dir <folder> [--device <id>]...

  --screens <folder>               Folder with PNG, JPEG or WebP screenshots; subfolders are not read
  --out-dir <folder>               Where the pictures go. They keep the screenshot’s name
  --device <id>                    Repeat it to render every screenshot on several devices
  --format png|webp|jpg|svg        File type (default: png)
  --preset <id>                    A scene with one screen (default: front)
  --fit, --focus, --bg, --size, …  The look options of `render`
  --overwrite                      Replace pictures that exist
```

## list

```text
Find devices

Usage: bezelcraft list [words] [--category phone] [--license CC0] [--max-size 1MB]
       bezelcraft search [words]

  --category <name>                     phone, foldable, tablet, laptop, desktop, browser, watch, ereader, tv
  --renderer flat|studio|live           Only devices this renderer supports
  --format svg|glb                      Only devices with this kind of file
  --max-size <size>                     Largest acceptable file, such as 300KB
  --aspect <w:h>                        Screen ratio, such as 16:10, or the size of your screenshot, such as 1170x2532
  --pose <id>                           Only devices with this pose, such as open, half or tent
  --license, --orientation, --fidelity  Further filters
  --limit <n>, --offset <n>             Paging (default 20)
```

## presets

```text
List scenes and the screens each one takes

Usage: bezelcraft presets [id]

  --renderer flat|studio  flat is vector 2D; studio is a pre-rendered 3D scene
```

## inspect

```text
Show one device or scene: screens, capture size, files, licence

Usage: bezelcraft inspect <device or preset>
       bezelcraft describe <device or preset>
```

## fetch

```text
Save a frame, mask or 3D model into your project

Usage: bezelcraft fetch <device> --out <folder> [--format svg|glb] [--lod 1]

  --out <folder>         Folder inside your project
  --format svg|glb|webp  Vector frame, 3D model or preview (default: svg)
  --mask                 Save the screen mask instead of the frame
  --lod <n>              3D detail: 0 is full, 1 is light (default: 1)
  --finish, --pose       Which variant
  --registry <url>       Asset host for files that are not bundled
  --overwrite            Replace an existing file
```

## validate

```text
Check a 3D model, recipe, device or preset file

Usage: bezelcraft validate <file.glb | file.json>
```

## credits

```text
Show the licence and credit for each asset in a recipe or device

Usage: bezelcraft credits --recipe <file> | bezelcraft credits <device>
```

## capture

```text
Screenshot a local page at a device viewport (needs bezelcraft-live)

Usage: bezelcraft capture --url http://localhost:3000 --device phone-slim --out <file.png>

  --url <url>                http(s) page. Only this computer unless --allow-origin names the site
  --device <id>              Use this device’s capture size
  --pose, --orientation      For foldables, or for a phone or tablet on its side
  --color-scheme light|dark  Ask the page for this theme
  --wait <ms>                Extra time after load, up to 10000
  --allow-origin <origin>    Permit one non-local site, such as https://example.com
  --overwrite                Replace an existing file
```

## live

```text
Render a device from any angle with WebGL (needs bezelcraft-live)

Usage: bezelcraft live --device phone-slim --screen <image> --yaw -30 --pitch 12 --out <file.png>

  --yaw, --pitch, --roll <degrees>                Camera angle around the device
  --focal <mm>                                    Lens length; higher is flatter (default 85)
  --fill 0.1..1.5                                 How much of the image the device fills (default 0.8)
  --lod 0|1                                       Model detail (default 0)
  --orientation landscape                         Turn a phone or tablet on its side
  --bg, --size, --finish, --pose, --fit, --focus  As in `render`
  --overwrite                                     Replace an existing file
```

## doctor

```text
Check the installation by rendering test images

Usage: bezelcraft doctor
```

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Done |
| 1 | Unexpected error (`E_INTERNAL`) |
| 2 | Wrong usage (`E_USAGE`) |
| 3 | A file does not match its schema (`E_SCHEMA`) |
| 4 | Device, preset or file not found (`E_NOT_FOUND`) |
| 5 | Path outside the project (`E_PATH_SCOPE`) |
| 6 | Output exists (`E_EXISTS`) |
| 7 | Unreadable or unsuitable input (`E_INPUT`) |
| 8 | Too large (`E_LIMIT`) |
| 9 | Checksum mismatch (`E_INTEGRITY`) |
| 10 | Network problem or refused site (`E_NETWORK`) |
| 11 | Not supported by this preset or device (`E_UNSUPPORTED`) |
| 12 | Optional package or browser missing (`E_MISSING_OPTIONAL`) |
| 13 | Validation failed (`E_VALIDATION`) |
| 130 | Cancelled (`E_CANCELLED`) |
