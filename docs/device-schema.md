---
title: Device files
description: Fields of a device manifest and the rules they follow.
order: 7
---

# Device files

Each device is `catalog/devices/<id>.json`, checked against [`schemas/device.schema.json`](../schemas/device.schema.json). Lengths are millimetres.

| Field | Meaning |
|---|---|
| `id`, `version` | Stable name and semantic version. A published version never changes; a fix gets a new number |
| `status` | `stable`, `beta` or `deprecated` |
| `fidelity` | `generic`: common proportions, no specific product. `measured`: an unbranded device with the size and layout of a published product of its class, checked against a [reference record](accuracy.md). `approximate`: resembles a class of product, not measured. `licensed-exact`: a specific product, from a source whose licence allows it. None of the last two ship today |
| `poses[]` | Ways the device can stand, such as open and closed. The first is the default |
| `poses[].body` | Shape and size of the hardware |
| `poses[].screens[].rect`, `radius` | The lit area and its corner radius |
| `poses[].screens[].cutouts`, `safeArea` | What covers the screen, and the margin content should keep |
| `poses[].screens[].capture` | Viewport and pixel density for a matching screenshot |
| `poses[].screens[].mesh` | Name of the screen in the 3D model |
| `finishes[]` | Colours. The same values drive the SVG gradients and the 3D materials |
| `provenance` | Licence, author, method, date, sources and whether a credit is required |

## The registry

`catalog/registry.json` lists every device and preset with each file's size and SHA-256. It is generated. Before it uses a model, a studio scene or a downloaded file, Bezelcraft checks the hash and refuses one that differs.

A device's files sit in a folder named for the version, such as `assets/devices/phone-slim/2.0.0`. A link to that folder keeps meaning the same thing after the device is improved.

## 3D models

| File | For |
|---|---|
| `lod0.glb` | Close-ups and editing |
| `lod1.glb` | Several devices in one scene |
| `lod0.web.glb` | Web pages. Compressed with meshopt, so the loader needs a meshopt decoder |

One unit is one metre, Y points up and the screen faces +Z. Phones, tablets and watches are centred on the origin. Laptops, monitors and TVs stand on it.
