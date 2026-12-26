# Competitive analysis

Checked on 25 December 2026 from public pages, repositories and licence files. Star counts and prices change; follow the links before relying on them. No product was copied, and no asset from any of them is in this repository.

## Tools that make mockups

| Tool | What it is | Strong at | Where it stops |
|---|---|---|---|
| [app-preview-craft-skill](https://github.com/imshaikot/app-preview-craft-skill) | Agent skill, MIT code, 16 stars | 3D stills and video from one skill, and it accepts your own GLB | Needs a WebGL browser. Its phone and laptop models are named products under CC BY, so credit is due |
| [DeviceMock](https://devicemock.app/connect) | Free local MCP server, no account | The shortest path for an agent. Mockups are saved and can be edited later | The device files are part of the product, not a library you can reuse |
| [Presenta](https://presenta.design/) | Browser studio with a paid tier | Polish and ease for a person at a desk | Asks for a window at least 1200 pixels wide. Not a repeatable build step |
| [Monkr](https://github.com/blaineam/Monkr) | Open browser app, AGPL-3.0, 22 stars | More than 20 frames, private by design | Includes Apple's own bezels, whose terms are discussed below |
| [MockupStudio](https://github.com/yusuftuhh/mockup-studio) | Desktop app, MIT, 5 stars | Video and an MCP connection | macOS on Apple silicon only |
| [React Bits Center Stage](https://reactbits.dev/tools/center-stage) | Web tool in a 55,000 star library | Presentation. The bar for how such a page should feel | MIT with the Commons Clause, and it needs its web editor |

## Frames as code

| Library | Licence | Note |
|---|---|---|
| [bezelkit](https://github.com/knileshh/bezelkit) | MIT, new in September 2026 | One HTML tag with 41 named devices and careful fitting of the screenshot. Best choice for live content inside a page. It draws in the browser and does not write picture files or 3D models |
| [devices.css](https://github.com/picturepan2/devices.css) | MIT, 2,432 stars | Pure CSS and easy to add. Last change December 2023 |
| [react-mockframe](https://github.com/mbdev3/react-mockframe) | MIT, 13 stars | 12 named devices in about 21 KB, for React |
| [PommePlate](https://github.com/ephread/PommePlate) | CC0 | Vector templates. Archived in 2020 |

## 3D assets

| Source | Licence | Lesson |
|---|---|---|
| [Tevy](https://tevy.dev/models) | CC0 | The best delivery we found: levels of detail, pinned addresses, checksums and an `llms.txt`. A general library with one smartphone |
| [Vinish](https://vinish.dev/free-3d-models/phone-and-laptop-mockups) | CC BY 4.0 | 12 device models. Each needs credit |
| [Mint](https://mint.gg/free-3d-models/collection/phones-and-computers) | CC0 | 30 models of about 19,000 triangles and 1 to 3 MB. Heavy for a web page, and no shared rule for where the screen is |
| [Poly Haven](https://polyhaven.com/license) | CC0 | The standard for clear terms. Not a device library |

## Why manufacturers' artwork is not here

Apple's design resources are the usual source of accurate frames. Their licence allows mockups of software for Apple's own systems. It also says: "You may not embed the Apple Design Resources in any software programs or other products". A toolkit that ships them is exactly that. We did not look for ways around it.

## What was missing

1. **Devices as a library.** Tools keep their devices inside. Asset sites keep no rule for the screen. Nobody we found publishes devices with one schema for the screen's position, corner, cameras and matching page size.
2. **Terms you can hand to a client.** Several tools mix free code with frames that carry other terms.
3. **Results without a graphics card.** The best looking tools need a WebGL browser, which build servers often lack.
4. **The same picture again.** Few tools save a file that recreates a mockup exactly.

## What we decided

| Gap | Answer |
|---|---|
| Devices as a library | One JSON file per device, in millimetres. Frame, mask, model and page size come from it |
| Clear terms | Unbranded devices drawn from scratch, CC0, with a provenance record for each |
| No graphics card | Flat scenes in pure Node.js, and studio scenes lit in advance in Blender |
| Repeatability | Recipes with pinned versions, and checksums for every file |
| Agents | One skill first, an MCP server second, both on the same commands |

## Where others are better today

- Presenta and Center Stage are more fun for a person who wants to try things by hand.
- app-preview-craft-skill and MockupStudio make video. Bezelcraft makes still pictures.
- If you must show a particular phone model, a tool with named devices is the right choice.
- DeviceMock installs with one command today. Bezelcraft is not on npm yet.

## The name

Bezelcraft is a working title. The name is free on npm and GitHub, but "Bezel" is crowded in exactly this field. The findings, the open questions and the alternatives are in [Release readiness](docs/maintainers/release-readiness.md#name). Nothing has been reserved.
