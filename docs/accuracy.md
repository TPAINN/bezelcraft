---
title: Accuracy
description: How close the devices are to real hardware, how that was measured, and what is not known.
order: 9
---

# Accuracy

Each physical device is an original, unbranded design with the measured size of a published product of its class. It is **not a model of that product**: camera layouts, housings, stands, textures and colours are our own.

In a device file this is `fidelity: measured`. The browser window is `generic`. No device is `licensed-exact`.

## What was checked

| Check | Passed when |
|---|---|
| Size | Every published or drawn measure is within 0.1 mm for phones, tablets, watches and readers, and within 0.5 mm for laptops, monitors, computers and TVs |
| Screen | The lit area is within the same limits, its proportion is within 0.2% of the pixels, and a picture fills it upright and not mirrored |
| Every side | A person who did not make the model has looked at front, back, left, right, top, bottom, two angles, close-ups and a full turn in 24 steps |
| Rights | No logo, name, colour name or copied artwork, and every source of a number is recorded |

A device with an open check is called **partial**, even if everything measured is right. So far that is every device, because no person has looked at them for this check yet. A separate AI model has: it got only the pictures, in a new session, and was told to look for faults. That finds faults, but it does not close the check.

Many manufacturers publish only a rounded screen diagonal. For those devices the shape of the screen is sure and its size is not.

## Results

<!-- results:start -->

Measurements within tolerance: 465 of 465. Physical devices with all four checks passed: 0 of 20.

| Device | Measurements within tolerance | Largest difference from a published size | Allowed | Screen | Every side | Overall |
|---|---|---|---|---|---|---|
| [Classic phone](../references/README.md#classic-phone) | 39 of 39 | 0.04 mm | 0.1 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [Compact phone](../references/README.md#compact-phone) | 39 of 39 | 0.01 mm | 0.1 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [Large phone](../references/README.md#large-phone) | 39 of 39 | 0.03 mm | 0.1 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [Slim phone](../references/README.md#slim-phone) | 39 of 39 | 0.02 mm | 0.1 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [Standard phone](../references/README.md#standard-phone) | 39 of 39 | 0.05 mm | 0.1 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [Clamshell foldable](../references/README.md#clamshell-foldable) | 28 of 28 | under 0.01 mm | 0.1 mm | Shape sure, size from a rounded diagonal | Passed by a separate AI, no person yet | Partial |
| [Book foldable](../references/README.md#book-foldable) | 28 of 28 | under 0.01 mm | 0.1 mm | Shape sure, size from a rounded diagonal | Passed by a separate AI, no person yet | Partial |
| [11-inch tablet](../references/README.md#11-inch-tablet) | 30 of 30 | 0.01 mm | 0.1 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [13-inch tablet](../references/README.md#13-inch-tablet) | 17 of 17 | 0.03 mm | 0.1 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [Small tablet](../references/README.md#small-tablet) | 29 of 29 | 0.05 mm | 0.1 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [Convertible laptop](../references/README.md#convertible-laptop) | 20 of 20 | under 0.01 mm | 0.5 mm | Shape sure, size from a rounded diagonal | Passed by a separate AI, no person yet | Partial |
| [16-inch laptop](../references/README.md#16-inch-laptop) | 10 of 10 | under 0.01 mm | 0.5 mm | Shape sure, size from a rounded diagonal | Passed by a separate AI, no person yet | Partial |
| [Thin laptop](../references/README.md#thin-laptop) | 10 of 10 | under 0.01 mm | 0.5 mm | Shape sure, size from a rounded diagonal | Passed by a separate AI, no person yet | Partial |
| [All-in-one desktop](../references/README.md#all-in-one-desktop) | 11 of 11 | 0.01 mm | 0.5 mm | Shape sure, size from a rounded diagonal | Passed by a separate AI, no person yet | Partial |
| [27-inch monitor](../references/README.md#27-inch-monitor) | 15 of 15 | 0.02 mm | 0.5 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [Ultrawide monitor](../references/README.md#ultrawide-monitor) | 15 of 15 | 0.20 mm | 0.5 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [Round watch](../references/README.md#round-watch) | 7 of 7 | 0 mm | 0.1 mm | Estimated from photos | Passed by a separate AI, no person yet | Partial |
| [Square watch](../references/README.md#square-watch) | 25 of 25 | under 0.01 mm | 0.1 mm | Size and shape | Passed by a separate AI, no person yet | Partial |
| [E-reader](../references/README.md#e-reader) | 10 of 10 | under 0.01 mm | 0.1 mm | Shape sure, size from a rounded diagonal | Passed by a separate AI, no person yet | Partial |
| [55-inch television](../references/README.md#55-inch-television) | 15 of 15 | 0.20 mm | 0.5 mm | Shape sure, size from a rounded diagonal | Passed by a separate AI, no person yet | Partial |

<!-- results:end -->

The [reference records](../references/README.md) list every number, its source and what stays unknown.

## How it is measured

`scripts/measure.mjs` reads the finished GLB file and measures its triangles. It never reads the numbers the model was built from, so a wrong number in a device file shows up. It does the same with the mesh inside the Blender source, before any export, and with the light and the compressed model.

```sh
node scripts/measure.mjs                  # compare every model with its record
node scripts/measure.mjs phone-slim       # one device, with every measure
node --conditions=bezelcraft-source scripts/views.mjs phone-slim   # pictures of every side, in out/views
```

## What this does not say

- Nobody held a real device next to the model. The numbers come from data sheets, drawings and photos.
- Curves between measured points, port shapes, vents, keys and hinges follow photos by eye.
- Colours and materials are not measured.
- A manufacturer can change a product. The date in each record says when its page was read.
