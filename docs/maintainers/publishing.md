# Publishing checklist

Nothing here has been done. Each step needs the owner.

## Before the first push

1. Decide the owner and the final name. Check npm, GitHub and trademarks again on the day.
2. Read the history with `git log -p` for anything private.
3. Run `npm audit`. On 25 December 2026 it reported five issues, all in the SVG optimiser that Astro uses while building the site (`svgo`, `css-select`, `css-what`, `domutils`). They concern hostile SVG or HTML input, and the site build reads only files from this repository. No Astro release had a fix. The three packages for npm had none.
4. Add `repository`, `homepage` and `bugs` to the three `package.json` files.

## On GitHub

1. Create the repository, push `main`, and wait for the checks on all three systems. Fix what fails before announcing anything.
2. Update the platform line in `README.md` and `docs/limitations.md` with what really passed.
3. Settings: turn on **private vulnerability reporting**, because `SECURITY.md` and `CODE_OF_CONDUCT.md` depend on it. Upload `media/brand/social-preview.jpg` as the social preview.
4. Description: `Open device mockups for people and coding agents. 18 CC0 devices, rendered on your own computer with one command.`
5. Topics: `device-mockup`, `mockup-generator`, `device-frame`, `3d-assets`, `gltf`, `threejs`, `agent-skills`, `mcp`, `open-source`, `developer-tools`, `app-showcase`.
6. Create the labels in `.github/labels.json`, then the [good first issues](good-first-issues.md).
7. Add the CI badge to the README once the workflow has run on `main`.

## The gallery

Run the **Gallery** workflow by hand. It builds with the repository's address and deploys to GitHub Pages. Then link the site from the README.

## npm

1. `npm run build` and `npm run test:pack`.
2. Publish in this order: `bezelcraft`, `bezelcraft-live`, `bezelcraft-mcp`.
3. Replace the clone instructions in `README.md`, `docs/getting-started.md`, `docs/agents.md` and the skill with `npx bezelcraft`.
4. Tag the release and copy its section from `CHANGELOG.md`.
