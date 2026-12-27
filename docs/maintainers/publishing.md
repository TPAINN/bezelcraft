# Publishing checklist

Nothing here has been done. Each step needs the owner.

## Before the first push

1. Decide the owner and the final name. Check npm, GitHub and trademarks again on the day.
2. Read the history with `git log -p` for anything private. Two old commits contain a folder name in their Blender files; [Release readiness](release-readiness.md#not-proven-yet) says which and what the choices are.
3. Run `npm audit`. On 26 December 2026 it found nothing. Until then it reported five entries, all from the SVG optimiser that Astro ships. [Release readiness](release-readiness.md#dependencies) explains them and the `overrides` that fixed them.
4. Add `repository`, `homepage` and `bugs` to the three `package.json` files.

## On GitHub

1. Create the repository, push `main`, and wait for the checks on all three systems. Fix what fails before announcing anything.
2. Update the platform line in `README.md` and `docs/limitations.md` with what really passed.
3. Settings: turn on **private vulnerability reporting**, because `SECURITY.md` and `CODE_OF_CONDUCT.md` depend on it. Upload `media/brand/social-preview.jpg` as the social preview. `media/brand/avatar.png` is the picture for an organisation or account.
4. Description: `Open device mockups for people and coding agents. 21 CC0 devices, rendered on your own computer with one command.`
5. Topics: `device-mockup`, `mockup-generator`, `device-frame`, `3d-assets`, `gltf`, `threejs`, `agent-skills`, `mcp`, `open-source`, `developer-tools`, `app-showcase`.
6. Create the labels in `.github/labels.json`, then the [good first issues](good-first-issues.md).
7. Add the CI badge to the README once the workflow has run on `main`.

8. Update the plugin from the public repository in Claude Code and in Codex, with the commands in `docs/agents.md`, and make one mockup with each. An update reaches installed plugins only when the version in both `plugin.json` files is higher.

## The film in the README

GitHub does not play a video file from the repository; its page only offers a download. The README therefore links to a copy uploaded in a comment on [the first pull request](https://github.com/TPAINN/bezelcraft/pull/1). Keep that comment.

After a remake of `media/brand/film.mp4`, attach the new file to a GitHub comment, post it, and put the new `user-attachments` address in both film links in `README.md`. The address answers 404 to visitors until the comment is posted.

## The gallery

Run the **Gallery** workflow by hand. It builds with the repository's address and deploys to GitHub Pages. Then link the site from the README.

## npm

1. `npm run build` and `npm run test:pack`.
2. Publish in this order: `bezelcraft`, `bezelcraft-live`, `bezelcraft-mcp`.
3. Replace the clone instructions in `README.md`, `docs/getting-started.md`, `docs/agents.md` and the skill with `npx bezelcraft`.
4. Tag the release and copy its section from `CHANGELOG.md`.
