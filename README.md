<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/brand/wordmark-dark.svg">
    <img src="media/brand/wordmark-light.svg" height="52" alt="Bezelcraft">
  </picture>
</p>

<p align="center">Put your screenshots into open, unbranded phones, tablets, laptops and more.<br>One command, on your own computer. Made for people and coding agents.</p>

<p align="center">
  <a href="catalog/README.md">Devices</a> ·
  <a href="docs/getting-started.md">Get started</a> ·
  <a href="skills/bezelcraft/SKILL.md">Agent Skill</a> ·
  <a href="docs/commands.md">CLI</a> ·
  <a href="docs/agents.md#the-mcp-server">MCP</a> ·
  <a href="docs/device-schema.md">Asset schema</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

![A laptop, a tablet and a phone showing a greengrocer's website, standing in a pale photo studio](media/readme/banner.webp)

<p align="center"><sub>Made with <code>bezelcraft render --preset trio</code> and three screenshots.</sub></p>

## Try it

You need Node.js 22.18 or newer. Bezelcraft is not on npm yet.

1. Clone this repository and open a terminal in it.
2. Install what it needs:

   ```sh
   npm install
   ```

3. Make a picture:

   ```sh
   npm run bezelcraft -- render --preset hero-phone --screen examples/screens/phone-slim.png --out mockup.png
   ```

`mockup.png` is ready in about three seconds. No account, no browser and no upload. See the [measurements](docs/benchmarks.md).

| Screenshot | Mockup |
|:---:|:---:|
| <img src="media/readme/before.webp" width="190" alt="Plain screenshot of a tide app"> | <img src="media/readme/after.webp" width="540" alt="The same screenshot on a phone that floats at an angle above a pale surface"> |

To use it in your own project, see [Get started](docs/getting-started.md).

<details>
<summary>Watch it run (8 seconds, no sound)</summary>
<br>
<img src="media/readme/demo.gif" width="720" alt="A screenshot is shown, the render command is typed below it, and the finished mockup replaces the screenshot">
</details>

## Devices

<!-- devices:start -->

**Phones and foldables**

<a href="catalog/README.md#classic-phone"><img src="media/readme/devices/phone-classic.webp" width="132" alt="Classic phone"></a>
<a href="catalog/README.md#compact-phone"><img src="media/readme/devices/phone-compact.webp" width="132" alt="Compact phone"></a>
<a href="catalog/README.md#large-phone"><img src="media/readme/devices/phone-max.webp" width="132" alt="Large phone"></a>
<a href="catalog/README.md#slim-phone"><img src="media/readme/devices/phone-slim.webp" width="132" alt="Slim phone"></a>
<a href="catalog/README.md#standard-phone"><img src="media/readme/devices/phone-standard.webp" width="132" alt="Standard phone"></a>
<a href="catalog/README.md#clamshell-foldable"><img src="media/readme/devices/phone-flip.webp" width="132" alt="Clamshell foldable"></a>
<a href="catalog/README.md#book-foldable"><img src="media/readme/devices/phone-fold.webp" width="132" alt="Book foldable"></a>

**Laptops and desktops**

<a href="catalog/README.md#convertible-laptop"><img src="media/readme/devices/laptop-convertible.webp" width="132" alt="Convertible laptop"></a>
<a href="catalog/README.md#16-inch-laptop"><img src="media/readme/devices/laptop-studio.webp" width="132" alt="16-inch laptop"></a>
<a href="catalog/README.md#thin-laptop"><img src="media/readme/devices/laptop-thin.webp" width="132" alt="Thin laptop"></a>
<a href="catalog/README.md#all-in-one-desktop"><img src="media/readme/devices/desktop-aio.webp" width="132" alt="All-in-one desktop"></a>
<a href="catalog/README.md#27-inch-monitor"><img src="media/readme/devices/monitor-27.webp" width="132" alt="27-inch monitor"></a>
<a href="catalog/README.md#ultrawide-monitor"><img src="media/readme/devices/monitor-ultrawide.webp" width="132" alt="Ultrawide monitor"></a>

**Tablets and e-readers**

<a href="catalog/README.md#11-inch-tablet"><img src="media/readme/devices/tablet-11.webp" width="132" alt="11-inch tablet"></a>
<a href="catalog/README.md#13-inch-tablet"><img src="media/readme/devices/tablet-13.webp" width="132" alt="13-inch tablet"></a>
<a href="catalog/README.md#small-tablet"><img src="media/readme/devices/tablet-mini.webp" width="132" alt="Small tablet"></a>
<a href="catalog/README.md#e-reader"><img src="media/readme/devices/ereader.webp" width="132" alt="E-reader"></a>

**Watches, TVs and browser windows**

<a href="catalog/README.md#round-watch"><img src="media/readme/devices/watch-round.webp" width="132" alt="Round watch"></a>
<a href="catalog/README.md#square-watch"><img src="media/readme/devices/watch-square.webp" width="132" alt="Square watch"></a>
<a href="catalog/README.md#55-inch-television"><img src="media/readme/devices/tv-55.webp" width="132" alt="55-inch television"></a>
<a href="catalog/README.md#browser-window"><img src="media/readme/devices/browser-window.webp" width="132" alt="Browser window"></a>

<!-- devices:end -->

Every device is one JSON file in millimetres. Its SVG frame, screen mask and 3D model are generated from that file, so they always agree. All are CC0: use them in client work, change them, sell what you make, no credit needed.

### Looking for a phone you know?

`bezelcraft search iphone`, `android`, `ipad` or `"dynamic island"` finds the devices with that kind of screen. The standard and the large phone have the pill-shaped camera area of current iPhones, the slim and the compact one the round camera hole of most Android phones. They are still our own designs, without a logo or a product name.

![Five phones side by side at one scale: the back and the front of the large phone in orange, the standard phone in silver, the slim phone in graphite and the compact phone in sage](media/readme/phones.webp)

### Drawn to real size

The devices are our own designs, but their size is not made up. Each one except the browser window is measured against a published product of its class: phones, tablets, watches and the e-reader to 0.1 mm, laptops, monitors and the television to 0.5 mm. A script measures the finished 3D files again in every test run.

![The standard phone from the front, back, left, right, top and bottom at one scale with a ruler, two angled views and four close-ups](media/sides/phone-standard.webp)

That does not make them models of those products. Cameras, housings and stands are ours, and some details are only known from photos. [Accuracy](docs/accuracy.md) shows what was checked for each device, and what is still open.

## What you can make

**A clean cut-out** for a web page or a slide, with a transparent background:

```sh
bezelcraft render --device phone-slim --screen shots/home.png --preset isolated --out mockups/home.png
```

**A laptop and a phone** side by side:

```sh
bezelcraft render --preset laptop-phone --screen laptop=shots/desktop.png --screen phone=shots/phone.png --out mockups/pair.png
```

**A whole folder**, one picture for each screenshot and device:

```sh
bezelcraft batch --screens shots --device phone-slim --device tablet-11 --out-dir mockups/all
```

**Any angle**, from the 3D model:

```sh
bezelcraft live --device laptop-thin --screen shots/desktop.png --yaw -35 --pitch 15 --out mockups/angle.png
```

**Just the file**, for your own page or scene:

```sh
bezelcraft fetch phone-slim --format glb --out assets
```

<table>
<tr>
<td width="33%"><img src="media/scenes/foldables.webp" alt="A clamshell phone standing half open next to a book-style foldable"></td>
<td width="33%"><img src="media/scenes/workspace.webp" alt="A desktop computer, a tablet and a phone showing a dark dashboard"></td>
<td width="33%"><img src="media/scenes/desk.webp" alt="A laptop on a round plinth showing a greengrocer's website"></td>
</tr>
<tr>
<td><img src="media/scenes/overhead.webp" alt="A tablet and a phone lying on a warm surface, seen from above"></td>
<td><img src="media/scenes/watches.webp" alt="A round and a square watch side by side"></td>
<td><img src="media/scenes/duo.webp" alt="A phone and a tablet with dark screens standing side by side"></td>
</tr>
<tr>
<td><img src="media/scenes/landscape-phone.webp" alt="A phone standing on its long edge showing a music app"></td>
<td><img src="media/scenes/tent.webp" alt="A convertible laptop standing like a tent"></td>
<td><img src="media/scenes/browser-hero.webp" alt="A browser window below a headline"></td>
</tr>
</table>

All 22 scenes, with a recipe for each, are in [`examples/recipes`](examples/recipes).

## Look around first

The gallery filters the devices by kind and features, shows each one from several sides on light, dark or no background, turns the 3D models, and puts your own screenshot into a device without sending it anywhere. The command it copies makes the view you see. It is not online yet. To open it on your computer, with Node.js 22.23.4 or newer:

```sh
npm run gallery
```

![The gallery's page for the slim phone, with buttons for the view, the finish, 3D and your own screenshot](media/readme/gallery-device.webp)

## With a coding agent

Copy the [skill](skills/bezelcraft) into your project, to `.claude/skills/bezelcraft` for Claude Code or `.agents/skills/bezelcraft` for Codex, and ask:

> Capture our home page on a phone and a laptop, and make a hero image for the README.

The skill teaches the agent to pick a device, capture at the right size, render, look at the result and save a recipe so the picture can be made again. If your agent works through MCP, there is a [local server](docs/agents.md#the-mcp-server) with the same abilities, limited to one folder. Every command has a `--json` mode with stable error codes and never asks a question. We [tried it](docs/maintainers/release-readiness.md#agents) with Claude Code and Codex on Windows.

## What works today

| | Flat scenes | Studio scenes | Free 3D camera |
|---|---|---|---|
| Devices | All 21 | Set by the scene | 20, all but the browser window |
| Folded and tent poses | No | Yes | Yes |
| Output | PNG, WebP, JPEG, SVG | PNG, WebP, JPEG | PNG, WebP, JPEG |
| Transparent background | Yes | Yes | Yes |
| Same file from the same recipe | Yes | Yes | Close, but depends on the graphics driver |
| Needs | Node.js | Node.js | Node.js, and Chrome or Edge |
| Works offline | Yes | Yes | Yes |

Tested on Windows 11. The automated checks are written for Windows, macOS and Linux but have not run on macOS or Linux yet.

Planned, not working yet: npm packages, a hosted gallery and short animations. See the [roadmap](ROADMAP.md) and the [known limits](docs/limitations.md).

## Why another mockup tool

Good ones exist, and [we compared them](COMPETITIVE-ANALYSIS.md). Most are apps with a fixed set of devices, and many of those devices come from a manufacturer's design files, which may not be redistributed. Bezelcraft starts from the devices instead: an open, versioned library with a licence, a checksum and a source for every file. The renderer is one way to use it.

## Contribute

A new device starts with one JSON file. [Add a device](docs/add-a-device.md) takes you from measurements to a 3D model, and [CONTRIBUTING.md](CONTRIBUTING.md) covers everything else. If you need a device but cannot draw it, open an asset request.

## Licences

Code is [MIT](LICENSE). Devices, scenes and example pictures are [CC0 1.0](ASSET-LICENSES.md). Bundled fonts are under the SIL Open Font License; see [third-party notices](THIRD-PARTY-NOTICES.md).

The devices are original designs, not copies of products. Bezelcraft is not affiliated with, sponsored by or approved by any device manufacturer.
