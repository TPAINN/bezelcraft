---
title: Design decisions
description: The choices that would be expensive to change, and why they were made.
order: 10
---

# Design decisions

## One file describes a device

Frames, masks, models and page viewports are generated from one JSON file in millimetres. The alternative was to draw each output by hand, which looks a little better at first and drifts apart with every edit. A change of mind would need evidence that generated shapes cannot reach the quality people want.

## Three renderers

- **Flat** draws SVG and needs only Node.js. It is the default because it always works.
- **Studio** places a screenshot in a picture that was rendered in advance with Blender. It gives real light without a graphics card or a browser. The cost is a fixed camera.
- **Live** uses three.js in the user's own Chrome or Edge, for free angles.

The strongest alternative was live 3D for everything, as other tools do. It would be one code path, but every user and every build server would need a working WebGL browser, and pictures would differ between machines. If studio scenes prove too rigid in practice, more plates can be added without changing the recipe format.

## Screenshots keep their colours

The glass only adds light on top of a screenshot, and tone mapping is off. Tests fail if a flat colour moves by more than a few levels. Renderers tuned for drama usually wash out the interface that the picture is meant to show.

## Close to the real thing, without its name

People want mockups that look like the hardware they know, so size, camera layout, ports and buttons follow published products. Names, logos, colour names, regulatory text and manufacturers' own artwork stay out, and no file from a manufacturer is redistributed.

The cost is risk. The shape of a product can be protected as a design even without its logo, and the closer a device comes, the more that matters. The strongest alternative was to keep visibly different camera layouts and housings, which is safer and looks less real. A complaint from a rights holder or legal advice would change this decision. The registry has fields for licensed exact models, so one can be added when its rights are clear.

## The page never uploads

The gallery is a static site. Trying a screenshot happens in the browser tab. There is no server to send it to, no account and no analytics.

## MCP does not capture pages

See [Use with agents](agents.md#the-mcp-server).
