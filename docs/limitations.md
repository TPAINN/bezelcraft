---
title: Known limits
description: What Bezelcraft does not do, and where results can differ.
order: 10
---

# Known limits

- **No named products.** The devices follow the size and layout of real hardware, but they carry no brand and are not official models. If a client needs a specific phone, use that manufacturer's own resources under its terms.
- **Accuracy has gaps.** Some screen sizes are only known from a rounded diagonal, and many details follow photos by eye. [Accuracy](accuracy.md) lists them per device.
- **Folded poses are 3D only.** The half-open clamshell, the standing book foldable and the laptop as a tent need the 3D camera or a studio scene. Their screens are bent or turned away, so there is no SVG frame for them.
- **Studio scenes have a fixed camera and fixed devices.** Use a flat scene for another device, or the 3D camera for another angle.
- **Studio scenes are 3200 pixels wide.** A larger output is enlarged and gets softer. Flat scenes stay sharp up to 8192 pixels a side and 36 megapixels.
- **The 3D camera depends on your graphics driver.** Pixels can differ slightly between computers, so tests compare it with a tolerance. Its shadow is a soft contact shadow, not a full light simulation.
- **Still pictures only.** Video and animation are on the roadmap.
- **One bundled font for headlines**, with Latin letters. Bezelcraft stops with an error if a character is missing. For other scripts, add the text in your design tool.
- **Input is PNG, JPEG or WebP**, up to 64 MB and 100 megapixels. Screenshots are treated as sRGB; a wide-gamut screenshot is converted.
- **Page capture uses Chrome or Edge.** It does not imitate Safari or Firefox, and it does not sign in to anything.
- **Platforms.** Developed and tested on Windows 11. The checks are set up for Windows, macOS and Linux and have not run on macOS or Linux yet.
