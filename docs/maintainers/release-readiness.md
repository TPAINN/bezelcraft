# Release readiness, 0.2.0

What was checked before a first public release, what was fixed, and what nobody has checked yet. Written on 26 December 2026. The measurements are in [Measurements](../benchmarks.md) and the steps for the owner in the [Publishing checklist](publishing.md).

## Not proven yet

These need someone other than the author, or something outside this computer.

| Open point | Why it is open | Who can close it |
|---|---|---|
| macOS and Linux | The checks have only run on Windows 11. The CI file covers all three systems and has never run | The owner, with the first push |
| Independent visual review | Every picture was looked at by the agent that made it. That is a self-review | A designer who has not seen the project |
| Trademarks | No official register was searched. See [Name](#name) | The owner, with a lawyer if it matters |
| Real users | Nobody outside the project has installed it | The first release |

## What the audit of 0.1 found

| Area | Gap in 0.1 | Now |
|---|---|---|
| Devices | Phones, tablets and laptops differed mostly in size. Backs, hinges and keyboards were close copies | Every 3D device redrawn at 1.1.0 with its own cameras, hinge, keyboard, stand, strap or edge |
| Missing kinds | No desktop computer, no convertible, no half-open pose, no landscape scene | All added. Nothing was added only to raise the count |
| Screens | One teal tide app on nearly every device | Five fictional products, light and dark, for phone, desktop, watch and television |
| Silver metal | Turned flat white in the 3D camera | Tone mapping for the device only. Screens keep their exact colours |
| Private data | An error about a missing screenshot printed the full path on the computer, with the account name | Messages show paths relative to the project. Tested in the command line and the MCP server |
| Lost work | `--save-recipe` replaced an existing recipe without asking, and a mockup could overwrite its own screenshot | Both refused |
| Many files | One screenshot per command | `batch` |
| Finding the command | The size to capture and the slots of a scene were in separate places | `describe` prints both, with a command to copy |
| Oldest Node.js | The tests could not start on 22.18, the oldest version we name, because they used newer syntax. The packages did not. The first CI run would have failed | The tests run on 22.18, 24 and 26 |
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

Tried on 26 December 2026 with Claude Code 2.1.341 (Sonnet 5.5) and Codex CLI 0.180.0. Each got a new session and its own copy of a small sample app, with the packed packages installed and the skill in the project. The request asked for "a good-looking picture of the app running on a phone" at the top of the README. It did not mention Bezelcraft, mockups or the skill.

| | Claude Code | Codex |
|---|---|---|
| Found the skill by itself | Yes, as its first step | Yes, as its first step |
| Captured the running app, rendered, looked at the picture | Yes | Yes |
| Put the picture into the README with a text description | Yes | Yes |
| Installed anything or wrote outside the project | No | No |
| Runs | 2 of 2 succeeded, the first in 40 seconds | 1 of 2 succeeded, see below |

Both used the scene `hero-phone`, and the two pictures have the same checksum.

**What the trials changed.** The first run showed that a `--json` answer contained the whole screenshot, 420 KB of it. That is fixed and tested. The agent also saved a 1 MB PNG for a README; the skill now recommends WebP, and the next runs saved 53 KB.

**What went wrong with Codex.** In the first run its sandbox was not configured, because the trial ignored the user's settings, and Codex refused every command. In the second run the sandbox kept Node.js out of `AppData\Local`, where the sample project was, and Codex found a way around it. The same commands run without help in that sandbox from an ordinary folder.

**What this does not show.** Codex still read the global instructions on this computer, so its session was new but not blank. Three successful runs with one simple request are a small sample. No other agent was tried, and nothing was tried on macOS or Linux. The MCP server was tested with a protocol client, not inside an agent.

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

Version 0.1 is the commit `0acc469` on `main`. The work on 0.2 is on the branch `release-0.2`, in small commits. To drop it, stay on `main`. Recipes saved with 0.1 pin the version of each device; 0.2 contains the new versions only, so an old recipe reports the missing version instead of quietly using another drawing.
