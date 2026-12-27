# Changelog

This project follows [semantic versioning](https://semver.org). Devices and presets have their own versions, and a published version of either never changes.

## 0.2.2

- The install command for Codex downloads only the folders the tool needs. The whole repository could take longer than the 30 seconds Codex allows
- The plugin's icon moved to `assets/icon.png`, so the small download includes it

## 0.2.1

Not on npm yet. The plugin for Claude Code and Codex is installed from this repository.

- The agent skill lists a complete command for every kind of picture, so most requests need one render and no lookups
- The skill recommends the plain output instead of `--json`, which is up to 18 times longer
- `render` says `transparent background` when the picture has one, and `--json` has `output.transparent`. Agents no longer need to test the file

## 0.2.0, not on npm

Devices

- Every physical device is now measured. It has the size of a published product of its class: phones, tablets, watches and the e-reader within 0.1 mm, laptops, monitors and the television within 0.5 mm. [Accuracy](docs/accuracy.md) shows the results and what is not known
- New: a standard phone between the slim and the compact one
- New: all-in-one desktop with a keyboard and mouse, and a convertible laptop that also stands like a tent
- New poses: the clamshell half open on a table, the book foldable standing half open. They exist in 3D only
- All 17 earlier 3D devices redrawn. They are now version 2.0.0, because sizes and screenshot sizes changed. They differ in more than size: camera layouts, hinges, keyboards, stands, straps, edges and thickness
- Seven new studio scenes: a laptop in low sunlight, foldables, a desk with a computer, tablet and phone, a phone on its side, a tall phone picture for stories, a tent, and two watches
- A flat scene with a laptop and a phone, `laptop-phone`. In our tests one coding agent could not make that picture and another had to glue two together
- The large phone has a pill-shaped camera area instead of a round hole, a metal back with a camera panel across its width, and an orange finish. It is now version 2.1.0
- The scene `trio` uses the standard phone, which has the pill-shaped camera area too. It is now version 1.2.0
- Camera lenses are deep and nearly black, with a thin polished ring, a stepped barrel and a coated front lens, instead of a flat black disc. In the studio pictures a sheet of glass covers them. The flash is a frosted white disc with fine rings
- The orange large phone has a copper-coloured metal body around a stronger orange glass panel, and the line between them is a fine gap instead of a black stroke. A finish can now give the glass on the back its own colour, `back`
- Clamshell foldable: the cameras on the cover screen were mirrored. They now sit in the upper left corner seen from behind, with a small flash next to them. The speaker is one long slot, and the small holes on both short edges moved to match
- The round watch has a strap that widens and runs straight into the case, instead of separate lugs. New strap type `flared`
- The backs of the monitors are matt and rise gently from a thin edge. Before, they looked like a shiny cushion
- Buttons near a rounded corner bend with the edge. On the tablets one end of the top button stood in the air
- The backs of dark tablets, phones and laptops keep their shape in the 3D camera instead of turning flat black
- Silver and white devices keep their shading in the 3D camera instead of turning flat white
- Each of the six sides of every physical device now has a record of what official pages and reviews show, with links, and says whether that is confirmed, estimated or unknown. [Accuracy](docs/accuracy.md) lists what is not known
- Parts that contradicted those sources moved. Small tablet: the buttons and speakers on the upper edge were mirrored. Convertible laptop: order and side of the ports. Both monitors: number, order and direction of the ports. Ultrawide monitor: a wider foot, and the borders above and below the screen. Book foldable: the speaker is on the other half. Clamshell foldable: both buttons sit higher. E-reader: the USB-C port is on the side with the page keys, not at the bottom
- Every device looks much closer to real hardware from every side. Phones: camera housings, flash, microphone and sensors in their real places, a notch or pill in the screen, SIM trays, screws and the right port. Tablets: camera housing, contacts and the charging area for a pencil. Laptops: a notch, round feet, a fingerprint key and air slots. Monitors: a domed back with its ports in a recess, and a column stand. Desktop computer: a sheet-metal stand and a plain area below the screen. Watches: sensors in the back and openings in the case
- Laptops: the lid now sits behind the keyboard and a little below its surface, with a dark hinge in the gap. Before, it stood on top of the keyboard half, in front of the rear edge
- The studio scenes are brighter. Pale surfaces look pale, silver looks like blasted aluminium instead of grey plastic, and screens reflect less of the room
- Glass, metal and lenses in the studio scenes have fine grain, small differences in gloss and a real lens coating

Command line and library

- `list` finds devices by pose and by the size of a screenshot, and also answers to `search`
- Searching for "iphone", "android", "ipad", "dynamic island" and similar words finds the closest unbranded device and says that it is not that product. Before, they found nothing
- `batch` renders a folder of screenshots on one or more devices
- `describe` explains a device or a scene and prints the command to use
- `--orientation landscape` for `capture` and `live`
- An existing recipe is no longer replaced by `--save-recipe` unless you add `--overwrite`
- A mockup can no longer be written over its own screenshot
- `--json` answers and MCP results no longer contain the bytes of the screenshot. One answer was 420 KB long and is now under 1 KB
- Error messages name files relative to the project. Before, a missing screenshot showed the full path on your computer

Agents

- A plugin for Claude Code and Codex, with the skill inside. It finds the tool in your project or in the plugin, and says what to run when something is missing
- The skill is now called `device-mockups`. With many skills installed, an agent sees only their names, and "bezelcraft" did not say what it does

MCP server

- `search_assets` finds devices by screen ratio, pose and accuracy. It gives the same answers as the command line, which is tested
- A tool call that takes longer than two minutes stops with `E_TIMEOUT`. Change it with `--timeout`

Gallery

- Category buttons with counts, a filter for folding devices, light, dark and transparent backgrounds, and a full-size view
- A copied command makes the view on screen, including the 3D angle
- The HTML example on each device page puts the screenshot exactly into the frame
- Each device page says who made it, how, and under which licence, how close it is to real hardware, and shows every side

Build

- `scripts/film.mjs` makes the 15-second film: Blender renders the frames, Chrome draws the titles and the sound is made in code. `--tall` makes an upright version for phones
- `scripts/ads.mjs` makes the adverts for Instagram stories and posts
- The README opens with a moving preview of the film, and shows each kind of device on a coloured card. `npm run demo` makes a first mockup without typing a long command
- Fewer files at the top level: the guides for contributors are in `.github`, the comparison with other tools is in `docs/maintainers`, and the licence for devices and pictures is `assets/LICENSE.md`
- `scripts/measure.mjs` measures the finished 3D models and the Blender sources, and `scripts/views.mjs` draws them from every side
- The tests run on Node.js 22.18, the oldest version the packages support
- Fixed versions of `css-what`, `css-select` and `domutils` for the site build. `npm audit` reports no known problem

## 0.1.0, not published

First version.

- 18 generic devices: phones, foldables, tablets, laptops, monitors, watches, an e-reader, a TV and a browser window
- 17 of them as 3D models with two levels of detail, a compressed web version and an editable Blender source
- 10 flat presets and 5 studio presets
- Output as PNG, WebP, JPEG and, for flat scenes, SVG
- Recipes that recreate a picture
- `bezelcraft` command with JSON output, page capture and a free 3D camera
- Agent skill and local MCP server
- Gallery site with filters, 3D previews and in-browser screenshots
