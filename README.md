<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/brand/wordmark-dark.svg">
    <img src="media/brand/wordmark-light.svg" height="52" alt="Bezelcraft">
  </picture>
</p>

<h3 align="center">Your screenshot, on a realistic device, from one command.</h3>

<p align="center">
  <a href="https://github.com/user-attachments/assets/2cf8d742-5ba6-4146-8fe4-3c9c3f83902b">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="media/brand/film-still.webp">
      <img src="media/brand/film-preview.webp" width="100%" alt="The Bezelcraft film without sound: a screenshot becomes a phone, followed by a watch, a laptop, a foldable, a tablet and a desktop computer">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/user-attachments/assets/2cf8d742-5ba6-4146-8fe4-3c9c3f83902b"><img src="media/readme/button-watch.webp" height="44" alt="Watch with sound"></a>&nbsp;
  <a href="#try-it"><img src="media/readme/button-try.webp" height="44" alt="Try it"></a>&nbsp;
  <a href="#give-it-to-your-agent"><img src="media/readme/button-agents.webp" height="44" alt="Give it to your agent"></a>
</p>

<p align="center">Runs on your computer. Nothing is uploaded. Free for any use.</p>

## Try it

![A plain screenshot of a tide app on the left, and the same screenshot on a floating phone on the right](media/readme/demo.webp)

With [Node.js](https://nodejs.org) 22.18 or newer, in a clone of this repository:

```sh
npm install
npm run demo
```

That makes `mockup.png`, the picture on the right, in about three seconds. Now use your own screenshot:

```sh
npm run bezelcraft -- render --preset hero-phone --screen shots/home.png --out hero.png
```

## 21 devices

<p><a href="catalog/README.md#phones"><img src="media/readme/cards/phones.webp" width="33.3%" alt="Phones: the back of an orange phone with three cameras"></a><a href="catalog/README.md#foldables"><img src="media/readme/cards/foldables.webp" width="33.3%" alt="Foldables: a book-style phone standing half open"></a><a href="catalog/README.md#laptops"><img src="media/readme/cards/laptops.webp" width="33.3%" alt="Laptops: a silver laptop seen from its keyboard"></a><br>
<a href="catalog/README.md#tablets-and-e-readers"><img src="media/readme/cards/tablets.webp" width="33.3%" alt="Tablets: a tablet with a tide map"></a><a href="catalog/README.md#watches"><img src="media/readme/cards/watches.webp" width="33.3%" alt="Watches: a round watch with a brown strap"></a><a href="catalog/README.md#desktops-monitors-and-tvs"><img src="media/readme/cards/desktops.webp" width="33.3%" alt="Desktops: an all-in-one computer with keyboard and mouse"></a></p>

![Five phones side by side at one scale: the back and the front of the large phone in orange, the standard phone in silver, the slim phone in graphite and the compact phone in sage](media/readme/phones.webp)

Each comes as an SVG frame, a screen mask and, except for the browser window, a 3D model. Looking for one you know? `bezelcraft search iphone`, `android` or `ipad` finds the closest unbranded device.

<details>
<summary><b>See all 21, one by one</b></summary>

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

</details>

## Made to be looked at closely

<p><img src="media/readme/camera.webp" width="33.3%" alt="Close-up of the three camera lenses, the flash and the side buttons of an orange phone"><img src="media/readme/crown.webp" width="33.3%" alt="Close-up of a round watch with a ridged crown and a brown strap"><img src="media/readme/keys.webp" width="33.3%" alt="Close-up of a laptop keyboard, its speaker holes and the trackpad"></p>

Every device is measured against a published product of its class: phones, tablets, watches and the e-reader to 0.1 mm, larger devices to 0.5 mm. [See the measurements, and what is still unknown](docs/accuracy.md).

<sub>These are Blender renders of the 3D models in this repository, not photographs of products.</sub>

## 23 scenes

<p><img src="media/readme/scenes/tent.webp" width="33.3%" alt="A convertible laptop standing like a tent on coral"><img src="media/readme/scenes/foldables.webp" width="33.3%" alt="A clamshell phone standing half open next to a book-style foldable"><img src="media/readme/scenes/flat-lay.webp" width="33.3%" alt="A tablet and a phone lying on a green surface"><br>
<img src="media/readme/scenes/desk.webp" width="33.3%" alt="A laptop with a greengrocer's website on a round pale stand"><img src="media/readme/scenes/watches.webp" width="33.3%" alt="A round and a square watch side by side"><img src="media/readme/scenes/sunlit.webp" width="33.3%" alt="A laptop in low sunlight with one long shadow"></p>

[See every scene](catalog/README.md#presets), or [turn a 3D model to any angle, render a whole folder and browse the gallery](docs/getting-started.md).

## Give it to your agent

![A request to an agent, "Capture our home page on a phone and a laptop, and make a hero image for the README", next to the scene with a laptop and a phone](media/readme/agents.webp)

Install the plugin once, then ask in your own words.

**Claude Code**

```text
claude plugin install bezelcraft --marketplace TPAINN/bezelcraft
```

**Codex**

```text
codex plugin marketplace add TPAINN/bezelcraft --sparse .agents --sparse .codex-plugin --sparse skills --sparse packages --sparse catalog --sparse assets/devices --sparse assets/plates
codex plugin add bezelcraft@bezelcraft
```

The long command leaves out films and source files. Codex stops a download after 30 seconds, and the whole repository can take longer.

Other agents can use the [MCP server](docs/agents.md#the-mcp-server) or a [skill you can copy](docs/agents.md#the-skill-alone).

## Good to know

- **Private.** Rendering makes no connections. There is no account and no telemetry.
- **Free.** Code is [MIT](LICENSE). Devices, scenes and example pictures are [CC0](assets/LICENSE.md): use them in client work, no credit needed. Fonts have [their own licences](THIRD-PARTY-NOTICES.md).
- **Light.** Everything needs only Node.js, except free 3D angles and page capture, which use Chrome or Edge.
- **Early.** Tested on Windows 11; the checks for macOS and Linux have not run yet. It is not on npm, so you need a clone or the plugin. See the [known limits](docs/limitations.md) and the [roadmap](ROADMAP.md).

Want a device that is missing? [Add it](docs/add-a-device.md), or read [how to contribute](.github/CONTRIBUTING.md).

<sub>The devices carry no brand. Bezelcraft is not affiliated with, sponsored by or approved by any device manufacturer.</sub>
