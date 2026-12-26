# Launch drafts

Not posted anywhere. The launch picture is `media/brand/launch.jpg`, 2400 by 1350 pixels; everything in it stands at one scale on a ruler in centimetres. Post only after the packages and gallery are online, and correct anything that has changed. One post per community, and answer the comments.

## Show HN

**Title:** Show HN: Bezelcraft, open device mockups you render locally with one command

I kept needing the same picture for READMEs: a screenshot inside a phone or laptop. The nice tools are web apps, and many use manufacturers' frames that you may not redistribute.

Bezelcraft is a library of 21 original, unbranded devices and a command that puts screenshots into them. Each device is one JSON file in millimetres. The SVG frame, the screen mask and the GLB model are generated from it, so they agree.

There are three renderers. Flat scenes are SVG and need only Node. Studio scenes were lit in Blender in advance, and your screenshot is placed into the finished picture in linear light, so they need no GPU. For free angles there is a three.js renderer that uses the Chrome you already have.

It has an agent skill and an MCP server, because my agent now makes most of these pictures. Code is MIT and devices are CC0.

What it does not do: named phone models, video, or a visual editor. I would like to hear which devices are missing and where the measurements look wrong.

## Forum or subreddit for web developers

**Title:** I made 21 CC0 device frames (SVG and GLB) and a CLI that puts screenshots in them

They are original designs with the size of real hardware, not copies of products, so you can use them in client work without credit. Everything is generated from a JSON file per device, and there is a guide for adding your own. Feedback on the schema would help most, since it is hard to change later.

## three.js community

**Title:** CC0 phone, tablet, laptop and watch models with a consistent screen mesh

Each GLB has a separate screen mesh with upright 0 to 1 texture coordinates, and the material is always named `BZ_Screen_` followed by the screen's id. The compressed versions are 52 to 147 KB. The Blender sources are in the repository.

## Short post

21 open device mockups. Your screenshot in, a studio picture out, one command, nothing uploaded. Code MIT, devices CC0. (Attach `media/readme/demo.gif` or `media/brand/launch.jpg`.)
