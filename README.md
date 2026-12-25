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

![A laptop, a tablet and a phone showing a tide app, standing in a pale photo studio](media/readme/banner.webp)

<p align="center"><sub>Made with <code>bezelcraft render --preset trio</code> and three screenshots.</sub></p>

## Try it

You need Node.js 22.18 or newer. Bezelcraft is not on npm yet, so clone this repository and run:

```sh
npm install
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

<table>
<tr>
<td align="center"><a href="catalog/README.md#classic-phone"><img src="media/readme/devices/phone-classic.webp" width="112" alt=""><br><sub>Classic phone</sub></a></td>
<td align="center"><a href="catalog/README.md#compact-phone"><img src="media/readme/devices/phone-compact.webp" width="112" alt=""><br><sub>Compact phone</sub></a></td>
<td align="center"><a href="catalog/README.md#large-phone"><img src="media/readme/devices/phone-max.webp" width="112" alt=""><br><sub>Large phone</sub></a></td>
<td align="center"><a href="catalog/README.md#slim-phone"><img src="media/readme/devices/phone-slim.webp" width="112" alt=""><br><sub>Slim phone</sub></a></td>
<td align="center"><a href="catalog/README.md#clamshell-foldable"><img src="media/readme/devices/phone-flip.webp" width="112" alt=""><br><sub>Clamshell foldable</sub></a></td>
<td align="center"><a href="catalog/README.md#book-foldable"><img src="media/readme/devices/phone-fold.webp" width="112" alt=""><br><sub>Book foldable</sub></a></td>
</tr>
</table>

**Tablets, e-readers and watches**

<table>
<tr>
<td align="center"><a href="catalog/README.md#11-inch-tablet"><img src="media/readme/devices/tablet-11.webp" width="112" alt=""><br><sub>11-inch tablet</sub></a></td>
<td align="center"><a href="catalog/README.md#13-inch-tablet"><img src="media/readme/devices/tablet-13.webp" width="112" alt=""><br><sub>13-inch tablet</sub></a></td>
<td align="center"><a href="catalog/README.md#small-tablet"><img src="media/readme/devices/tablet-mini.webp" width="112" alt=""><br><sub>Small tablet</sub></a></td>
<td align="center"><a href="catalog/README.md#e-reader"><img src="media/readme/devices/ereader.webp" width="112" alt=""><br><sub>E-reader</sub></a></td>
<td align="center"><a href="catalog/README.md#round-watch"><img src="media/readme/devices/watch-round.webp" width="112" alt=""><br><sub>Round watch</sub></a></td>
<td align="center"><a href="catalog/README.md#square-watch"><img src="media/readme/devices/watch-square.webp" width="112" alt=""><br><sub>Square watch</sub></a></td>
</tr>
</table>

**Laptops, monitors, TVs and browser windows**

<table>
<tr>
<td align="center"><a href="catalog/README.md#16-inch-laptop"><img src="media/readme/devices/laptop-studio.webp" width="112" alt=""><br><sub>16-inch laptop</sub></a></td>
<td align="center"><a href="catalog/README.md#thin-laptop"><img src="media/readme/devices/laptop-thin.webp" width="112" alt=""><br><sub>Thin laptop</sub></a></td>
<td align="center"><a href="catalog/README.md#27-inch-monitor"><img src="media/readme/devices/monitor-27.webp" width="112" alt=""><br><sub>27-inch monitor</sub></a></td>
<td align="center"><a href="catalog/README.md#ultrawide-monitor"><img src="media/readme/devices/monitor-ultrawide.webp" width="112" alt=""><br><sub>Ultrawide monitor</sub></a></td>
<td align="center"><a href="catalog/README.md#55-inch-television"><img src="media/readme/devices/tv-55.webp" width="112" alt=""><br><sub>55-inch television</sub></a></td>
<td align="center"><a href="catalog/README.md#browser-window"><img src="media/readme/devices/browser-window.webp" width="112" alt=""><br><sub>Browser window</sub></a></td>
</tr>
</table>

<!-- devices:end -->

Every device is one JSON file in millimetres. Its SVG frame, screen mask and 3D model are generated from that file, so they always agree. All are CC0: use them in client work, change them, sell what you make, no credit needed.

## What you can make

**A clean cut-out** for a web page or a slide, with a transparent background:

```sh
bezelcraft render --device phone-slim --screen shots/home.png --preset isolated --out mockups/home.png
```

**A responsive set** from three screenshots:

```sh
bezelcraft render --preset responsive --screen laptop=shots/desktop.png --screen tablet=shots/tablet.png --screen phone=shots/phone.png --out mockups/responsive.png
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
<td width="33%"><img src="media/scenes/phone-row.webp" alt="Three phones in a row, the middle one in front"></td>
<td width="33%"><img src="media/scenes/overhead.webp" alt="A tablet and a phone lying on a warm surface, seen from above"></td>
<td width="33%"><img src="media/scenes/browser-hero.webp" alt="A browser window below a headline"></td>
</tr>
<tr>
<td><img src="media/scenes/desk.webp" alt="A laptop on a round plinth"></td>
<td><img src="media/scenes/graphite.webp" alt="A phone on a dark background"></td>
<td><img src="media/scenes/duo.webp" alt="A phone and a tablet standing side by side"></td>
</tr>
</table>

All 15 scenes, with a recipe for each, are in [`examples/recipes`](examples/recipes).

## Look around first

The gallery shows every device from three sides, turns the 3D models, and puts your own screenshot into a device without sending it anywhere. It is not online yet. To open it on your computer:

```sh
npm run gallery
```

![The gallery's page for the slim phone, with buttons for the view, the finish, 3D and your own screenshot](media/readme/gallery-device.webp)

## With a coding agent

Copy the [skill](skills/bezelcraft) into your project, for example to `.claude/skills/bezelcraft`, and ask:

> Capture our home page on a phone and a laptop, and make a hero image for the README.

The skill teaches the agent to pick a device, capture at the right size, render, look at the result and save a recipe so the picture can be made again. If your agent works through MCP, there is a [local server](docs/agents.md#the-mcp-server) with the same abilities, limited to one folder. Every command has a `--json` mode with stable error codes and never asks a question.

## What works today

| | Flat scenes | Studio scenes | Free 3D camera |
|---|---|---|---|
| Devices | All 18 | Set by the scene | 17, all but the browser window |
| Output | PNG, WebP, JPEG, SVG | PNG, WebP, JPEG | PNG, WebP, JPEG |
| Transparent background | Yes | Yes | Yes |
| Same file from the same recipe | Yes | Yes | Close, but depends on the graphics driver |
| Needs | Node.js | Node.js | Node.js, and Chrome or Edge |
| Works offline | Yes | Yes | Yes |

Tested on Windows 11. The automated checks are written for Windows, macOS and Linux but have not run on macOS or Linux yet.

Planned, not working yet: npm packages, a hosted gallery, short animations and more devices. See the [roadmap](ROADMAP.md) and the [known limits](docs/limitations.md).

## Why another mockup tool

Good ones exist, and [we compared them](COMPETITIVE-ANALYSIS.md). Most are apps with a fixed set of devices, and many of those devices come from a manufacturer's design files, which may not be redistributed. Bezelcraft starts from the devices instead: an open, versioned library with a licence, a checksum and a source for every file. The renderer is one way to use it.

## Contribute

A new device starts with one JSON file. [Add a device](docs/add-a-device.md) takes you from measurements to a 3D model, and [CONTRIBUTING.md](CONTRIBUTING.md) covers everything else. If you need a device but cannot draw it, open an asset request.

## Licences

Code is [MIT](LICENSE). Devices, scenes and example pictures are [CC0 1.0](ASSET-LICENSES.md). Bundled fonts are under the SIL Open Font License; see [third-party notices](THIRD-PARTY-NOTICES.md).

The devices are generic and are not copies of products. Bezelcraft is not affiliated with, sponsored by or approved by any device manufacturer.
