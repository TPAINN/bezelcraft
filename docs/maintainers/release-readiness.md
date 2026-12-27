# Release readiness, 0.2.2

What was checked before a first public release, what was fixed, and what nobody has checked yet. Written on 26 December 2026. The measurements are in [Measurements](../benchmarks.md) and the steps for the owner in the [Publishing checklist](publishing.md).

## Not proven yet

These need someone other than the author, or something outside this computer.

| Open point | Why it is open | Who can close it |
|---|---|---|
| macOS and Linux | The checks have only run on Windows 11. The CI file covers all three systems and has never run | The owner, with the first push |
| A person looking at the devices | The agent that made the models looked at every side, and so did a second AI model that saw only the pictures. No person has. Until one does, every device counts as partial in [Accuracy](../accuracy.md) | Someone who did not make them, with the pictures in `media/sides`. `scripts/review.mjs` notes the result |
| Drawings used for measuring | Sizes of the phones, tablets and the square watch follow drawings that Apple publishes for makers of accessories. No drawing or reading is in this repository, and the drawings forbid republishing them. Whether using their sizes for other purposes needs permission was not checked | The owner, with a lawyer if it matters |
| Trademarks | No official register was searched. See [Name](#name) | The owner, with a lawyer if it matters |
| A folder name in old commits | The Blender files in the commits `d9bbdf5` and `1edfb21` contain `C:\Users\Administrator\Documents`. It names the default Windows account, not a person. The current files are clean. Taking it out of the old commits means rewriting them | The owner: publish the history as it is, or start the public repository with one new commit |
| Real users | Nobody outside the project has installed it | The first release |

## What the audit of 0.1 found

| Area | Gap in 0.1 | Now |
|---|---|---|
| Devices | Phones, tablets and laptops differed mostly in size. Backs, hinges and keyboards were close copies | Every 3D device redrawn with its own cameras, hinge, keyboard, stand, strap or edge |
| Size | The devices had invented sizes. Against the products they are now measured with, the e-reader was 22 mm too narrow, the classic phone 11 mm too tall and the slim phone 7 mm too short, and the backs of monitors were flat plates | Measured against published products of the same class. See [Accuracy](../accuracy.md) |
| Missing kinds | No desktop computer, no convertible, no half-open pose, no landscape scene | All added. Nothing was added only to raise the count |
| Screens | One teal tide app on nearly every device | Five fictional products, light and dark, for phone, desktop, watch and television |
| Silver metal | Turned flat white in the 3D camera | Tone mapping for the device only. Screens keep their exact colours |
| Private data | An error about a missing screenshot printed the full path on the computer, with the account name | Messages show paths relative to the project. Tested in the command line and the MCP server |
| Folder names in files | Blender keeps the last folder of its file window in every file it saves, so all sources named a folder of the computer | Cleared when a source is saved. A test looks through every asset |
| Lost work | `--save-recipe` replaced an existing recipe without asking, and a mockup could overwrite its own screenshot | Both refused |
| Many files | One screenshot per command | `batch` |
| Finding the command | The size to capture and the slots of a scene were in separate places | `describe` prints both, with a command to copy |
| Oldest Node.js | The tests could not start on 22.18, the oldest version we name, because they used newer syntax. The packages did not. The first CI run would have failed | The tests run on 22.18, 24 and 26. The gallery is the exception: Astro needs 22.23.4, which the README now says |
| Frame on a web page | The HTML example in the gallery placed the screenshot by the size of the body, but a frame file can be wider than the body. On a laptop the screenshot missed the screen | Placed by the size of the file. A test compares the example of every device with its mask |
| Reference pictures | The test compared the average of the whole picture. Two redrawn scenes passed it | It also compares small blocks, and catches both |
| Length of answers | Every `--json` render and MCP result repeated the whole screenshot as numbers: 420 KB for one phone, 2.5 MB for three screens | 0.8 KB and 1.8 KB. Tested in the command line and the MCP server |
| Placement in studio scenes | The test looked at four points in four large colour blocks, so a screenshot could sit a fifth of the screen away. It let through a new scene that ignored the fold of a screen | 361 points on every screen, each within 1.5% of the screen, and the edge of the glass is checked too |
| MCP | No time limit | Two minutes by default, and cancelled calls leave no file |
| Dependencies | Five entries in `npm audit` | None. See below |

## Dependencies

`npm audit` on 0.1.0 listed five packages: `css-what`, `domutils`, `css-select`, `svgo` and `astro`. The advisories are about the first two:

- `css-what` below 8.1.0: [GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4), [GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942), [GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff)
- `domutils` up to 4.0.2: [GHSA-42h4-gpjh-8xhf](https://github.com/advisories/GHSA-42h4-gpjh-8xhf), [GHSA-qx47-vpjg-465w](https://github.com/advisories/GHSA-qx47-vpjg-465w), [GHSA-f3vc-4w2g-4762](https://github.com/advisories/GHSA-f3vc-4w2g-4762), [GHSA-5pwf-qwq7-cwxj](https://github.com/advisories/GHSA-5pwf-qwq7-cwxj), [GHSA-pvqx-4ghw-x6gp](https://github.com/advisories/GHSA-pvqx-4ghw-x6gp), [GHSA-67qx-9g9r-35qr](https://github.com/advisories/GHSA-67qx-9g9r-35qr)

**Could they be reached?** No. Astro 7.5.3 brings them in through `svgo` 4.1.0. It loads `svgo` in one file, `dist/assets/svg/svgo.js`, and only when a site turns on the SVG optimiser. The gallery does not. They run while the site is built, never in a visitor's browser, and the three npm packages do not contain them.

**The fix.** `overrides` in `package.json` move them to `css-what` 8.1.0, `css-select` 7.0.0 and `domutils` 4.1.2. These are outside the ranges `svgo` asks for, so it was tested: 39 SVG files, including ones that depend on CSS selectors, came out byte for byte the same with the old and the new versions. The gallery builds and passes its tests.

**What remains.** The overrides hold only in this repository. Remove them when `svgo` updates its own ranges.

## Agents

Tried on 26 December 2026 with Claude Code 2.1.341 (Opus 5.5) and Codex CLI 0.180.0 (gpt-6.3-astra). Every run was a new session in its own copy of a small sample app, with the skill in the project and, except in the last task, the packed packages installed. The requests were in ordinary words. None named Bezelcraft, mockups or the skill.

| Request, shortened | Claude Code | Codex |
|---|---|---|
| "Make a good-looking picture of the app running on a phone and put it at the top of README.md" | Done in 79 s | Done in 108 s |
| "One picture that shows this app on a laptop and on a phone next to each other, with a transparent background" | Not possible with the scenes of that day, and it said so. Done in about 80 s after we added `laptop-phone` | First glued two pictures together with a script. Done in 101 s with `laptop-phone` |
| "There is a spelling mistake in README.md" | Fixed. Did not load the skill | Fixed. Did not load the skill |
| "Show the app inside a realistic phone frame", with the package missing | Stopped, explained how to build and install it, made no picture | Stopped, asked whether it may install it, made no picture |

For the phone and for the pair, both agents ended with the same file, byte for byte. In all runs they found the skill by themselves, looked at the result before they answered, installed nothing and wrote only inside the sample project.

**The plugin.** Tried the same day with Claude Code 2.1.341 (Haiku 5.5), loaded from a local folder, on a computer with 379 other skills. The request was "Make a good-looking picture of screenshot.png shown on a phone and put it at the top of README.md".

- As long as the skill was called `bezelcraft`, two of two runs missed it and drew or planned a phone frame of their own. Claude Code showed only its name, without the description.
- Renamed to `device-mockups`, one run finished in 58 s with a studio picture, a recipe and an edited README. The other, without the dependencies, stopped after 31 s, showed the setup command and asked.
- On 27 December 2026 Claude Code and Codex 0.180.0 both installed the plugin from GitHub. After the setup command, the copy in each of them rendered a mockup. No request in ordinary words was tried with the plugin inside Codex.

**What a request costs.** Measured on 27 December 2026 with Claude Code (Haiku 5.5), the skill of 0.2.0 against that of 0.2.1. Each run was a new session in its own copy of a sample folder. Figures are the median, with the range in brackets.

| Request | Skill | Runs | Steps | Time | Cost |
|---|---|---|---|---|---|
| Laptop and phone, transparent | 0.2.0 | 4 | 19 (13 to 41) | 55 s (43 to 132) | $0.015 (0.012 to 0.040) |
| Laptop and phone, transparent | 0.2.1 | 4 | 6 (5 to 7) | 15 s (13 to 16) | $0.005 (0.005 to 0.006) |
| Phone in a README | 0.2.0 | 2 | 11 (9 to 13) | not compared | $0.008 (0.007 to 0.009) |
| Phone in a README | 0.2.1 | 4 | 8 (7 to 9) | 23 s (18 to 24) | $0.006 (0.005 to 0.006) |

- With 0.2.0 agents looked up scenes they did not need, read long JSON, and rendered again because the soft shadow looks dark in their image viewer. Two of the four runs glued two pictures together with a script.
- With 0.2.1 all eight runs needed one render. A sentence was added to the skill afterwards; one more run with it took 5 steps.
- An angle no scene has took 18 s with `bezelcraft live`. A layout no scene has, a laptop between two phones, took 50 and 74 s. It is still the expensive case, because the agent writes a script for it.
- These are few runs with one model. Other models and longer sessions will give other figures.

**What the trials changed**

- A `--json` answer contained the whole screenshot, 420 KB of it. Fixed and tested.
- An agent saved a 1 MB PNG for a README. The skill now recommends WebP, and the next runs saved about 52 KB.
- With the package missing, an earlier skill text left the next step open. It now says to stop, what to tell the user, and not to make a stand-in picture.
- There was no scene with only a laptop and a phone. Now there is, and the error about a missing screenshot points to the list of scenes.

**What went wrong with Codex in earlier runs.** Once its sandbox was not configured, because the trial ignored the user's settings, and Codex refused every command. Once the sandbox kept Node.js out of `AppData\Local`, where the sample project was, and Codex found a way around it. The runs above used an ordinary folder and had neither problem.

**What this does not show.** Codex still read the global instructions on this computer, so its sessions were new but not blank. Each request ran once per agent and version, which is a small sample. No other agent was tried, and nothing was tried on macOS or Linux. The MCP server was tested with a protocol client, not inside an agent. Claude Code had permission in advance for the commands it needed; without that it asks first.

## Name

Bezelcraft is a working title. It is not confirmed to be clear. Checked on 26 December 2026:

- **Free:** `bezelcraft`, `bezelcraft-live` and `bezelcraft-mcp` on npm, and the GitHub account name `bezelcraft`.
- **Taken:** the domain bezelcraft.com, by someone else.
- **No product or trademark called "Bezelcraft"** turned up in a web search.
- **The word "Bezel" is crowded here.** [Bezel: App Mockup Studio](https://bezelstudio.app/), [Bezel Mockups](https://bezelmockups.com/) for Figma, the [Bezel mockup generator](https://www.usebezel.app/) and [bezelkit](https://github.com/knileshh/bezelkit), an open web component for device frames, all do something close to this. The last one is the most likely to be confused with Bezelcraft.
- **BEZEL is a mark of a watch marketplace.** A public copy of the US register lists it with software among its classes ([Justia, 99071112](https://trademarks.justia.com/990/71/bezel-99071112.html)).

The official registers (USPTO, EUIPO, WIPO) were not searched. This is not legal advice.

If the owner prefers a clearer field, these were free on npm and as GitHub accounts on the same day: `deviceplate`, `mockbezel`, `bezelry`. **`deviceplate` is the only one that leaves the crowded word behind.** None was searched further, and none is reserved.

## Going back

Version 0.1 is the commit `fc2f7a6` on `main`. The work on 0.2 is on the branch `release-0.2`, in small commits. To drop it, stay on `main`. Recipes saved with 0.1 pin the version of each device; 0.2 contains the new versions only, so an old recipe reports the missing version instead of quietly using another drawing.
