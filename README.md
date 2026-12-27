<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/brand/wordmark-dark.svg">
    <img src="media/brand/wordmark-light.svg" height="52" alt="Bezelcraft">
  </picture>
</p>

<p align="center"><b>Your screenshot, on a realistic device, from one command.</b><br>Runs on your computer. Free for any use. Built for people and coding agents.</p>

![A laptop, a folding phone, an orange phone, a watch and a book-style foldable around a large blue metal letter b](media/brand/hero.webp)

<p align="center"><a href="media/brand/film.mp4">Watch the 15-second film</a> or <a href="media/brand/film-story.mp4">its upright version for phones</a></p>

## Try it

You need [Node.js](https://nodejs.org) 22.18 or newer. In a clone of this repository:

```sh
npm install
npm run bezelcraft -- render --preset hero-phone --screen examples/screens/phone-slim.png --out mockup.png
```

| Your screenshot | Your mockup |
|:---:|:---:|
| <img src="media/readme/before.webp" width="190" alt="Plain screenshot of a tide app"> | <img src="media/readme/after.webp" width="540" alt="The same screenshot on a phone that floats at an angle above a pale surface"> |

It takes about three seconds, and nothing is uploaded.

## Made to be looked at closely

<table>
<tr>
<td width="33%"><img src="media/brand/camera.webp" alt="Close-up of the three camera lenses, the flash and the side buttons of an orange phone in front of dark blue"></td>
<td width="33%"><img src="media/brand/crown.webp" alt="Close-up of a round watch with a ridged crown and a brown strap"></td>
<td width="33%"><img src="media/brand/keys.webp" alt="Close-up of a laptop keyboard, its speaker holes and the trackpad"></td>
</tr>
</table>

Every device is measured against a published product of its class: phones, tablets, watches and the e-reader to 0.1 mm, larger devices to 0.5 mm. [See the measurements, and what is still unknown](docs/accuracy.md).

<sub>These pictures are Blender renders of the 3D models in this repository, not photographs of products.</sub>

## 21 devices

![Five phones side by side at one scale: the back and the front of the large phone in orange, the standard phone in silver, the slim phone in graphite and the compact phone in sage](media/readme/phones.webp)

Looking for one you know? `bezelcraft search iphone`, `android` or `ipad` finds the closest unbranded device.

<!-- devices:start -->

**Phones and foldables**

<a href="catalog/README.md#classic-phone"><img src="media/readme/devices/phone-classic.webp" width="112" alt="Classic phone"></a>
<a href="catalog/README.md#compact-phone"><img src="media/readme/devices/phone-compact.webp" width="112" alt="Compact phone"></a>
<a href="catalog/README.md#large-phone"><img src="media/readme/devices/phone-max.webp" width="112" alt="Large phone"></a>
<a href="catalog/README.md#slim-phone"><img src="media/readme/devices/phone-slim.webp" width="112" alt="Slim phone"></a>
<a href="catalog/README.md#standard-phone"><img src="media/readme/devices/phone-standard.webp" width="112" alt="Standard phone"></a>
<a href="catalog/README.md#clamshell-foldable"><img src="media/readme/devices/phone-flip.webp" width="112" alt="Clamshell foldable"></a>
<a href="catalog/README.md#book-foldable"><img src="media/readme/devices/phone-fold.webp" width="112" alt="Book foldable"></a>

**Laptops and desktops**

<a href="catalog/README.md#convertible-laptop"><img src="media/readme/devices/laptop-convertible.webp" width="112" alt="Convertible laptop"></a>
<a href="catalog/README.md#16-inch-laptop"><img src="media/readme/devices/laptop-studio.webp" width="112" alt="16-inch laptop"></a>
<a href="catalog/README.md#thin-laptop"><img src="media/readme/devices/laptop-thin.webp" width="112" alt="Thin laptop"></a>
<a href="catalog/README.md#all-in-one-desktop"><img src="media/readme/devices/desktop-aio.webp" width="112" alt="All-in-one desktop"></a>
<a href="catalog/README.md#27-inch-monitor"><img src="media/readme/devices/monitor-27.webp" width="112" alt="27-inch monitor"></a>
<a href="catalog/README.md#ultrawide-monitor"><img src="media/readme/devices/monitor-ultrawide.webp" width="112" alt="Ultrawide monitor"></a>

**Tablets and e-readers**

<a href="catalog/README.md#11-inch-tablet"><img src="media/readme/devices/tablet-11.webp" width="112" alt="11-inch tablet"></a>
<a href="catalog/README.md#13-inch-tablet"><img src="media/readme/devices/tablet-13.webp" width="112" alt="13-inch tablet"></a>
<a href="catalog/README.md#small-tablet"><img src="media/readme/devices/tablet-mini.webp" width="112" alt="Small tablet"></a>
<a href="catalog/README.md#e-reader"><img src="media/readme/devices/ereader.webp" width="112" alt="E-reader"></a>

**Watches, TVs and browser windows**

<a href="catalog/README.md#round-watch"><img src="media/readme/devices/watch-round.webp" width="112" alt="Round watch"></a>
<a href="catalog/README.md#square-watch"><img src="media/readme/devices/watch-square.webp" width="112" alt="Square watch"></a>
<a href="catalog/README.md#55-inch-television"><img src="media/readme/devices/tv-55.webp" width="112" alt="55-inch television"></a>
<a href="catalog/README.md#browser-window"><img src="media/readme/devices/browser-window.webp" width="112" alt="Browser window"></a>

<!-- devices:end -->

Each one comes as an SVG frame, a screen mask and, except for the browser window, a 3D model. [Open the catalogue](catalog/README.md).

## Give it to your agent

Install the plugin, then ask for a picture in your own words.

**Claude Code**

```text
claude plugin install bezelcraft --marketplace TPAINN/bezelcraft
```

**Codex**

```text
codex plugin marketplace add TPAINN/bezelcraft
codex plugin add bezelcraft@bezelcraft
```

> Capture our home page on a phone and a laptop, and make a hero image for the README.

There is also an [MCP server](docs/agents.md#the-mcp-server) and a [skill you can copy](docs/agents.md#the-skill-alone).

## 23 scenes

<table>
<tr>
<td width="33%"><img src="media/scenes/foldables.webp" alt="A clamshell phone standing half open next to a book-style foldable"></td>
<td width="33%"><img src="media/scenes/workspace.webp" alt="A desktop computer, a tablet and a phone showing a dark dashboard"></td>
<td width="33%"><img src="media/scenes/sunlit.webp" alt="A laptop in low sunlight with one long shadow, showing a dark dashboard"></td>
</tr>
<tr>
<td><img src="media/scenes/overhead.webp" alt="A tablet and a phone lying on a warm surface, seen from above"></td>
<td><img src="media/scenes/watches.webp" alt="A round and a square watch side by side"></td>
<td><img src="media/scenes/trio.webp" alt="A laptop, a tablet and a phone showing a greengrocer's website"></td>
</tr>
</table>

You can also [turn a 3D model to any angle, render a whole folder, or browse everything in the gallery](docs/getting-started.md).

## Good to know

- Bezelcraft is not on npm yet, so you need a clone or the plugin.
- It is tested on Windows 11. The checks for macOS and Linux have not run yet.
- Free 3D angles and page capture need Chrome or Edge. Everything else needs only Node.js.

[Known limits](docs/limitations.md) and [roadmap](ROADMAP.md) say more. To add a device, start with [this guide](docs/add-a-device.md).

## Licence

Code is [MIT](LICENSE). Devices, scenes and example pictures are [CC0](ASSET-LICENSES.md): use them in client work, change them, no credit needed. Fonts have [their own licences](THIRD-PARTY-NOTICES.md).

The devices carry no brand. Bezelcraft is not affiliated with, sponsored by or approved by any device manufacturer.
