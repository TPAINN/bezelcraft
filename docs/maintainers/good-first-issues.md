# Good first issues

Copy these into the issue tracker after the repository is public. Label them `good first issue`.

1. **Preset: two browser windows, one behind the other.** Copy `catalog/presets/browser-hero.json`. Done when `bezelcraft validate` accepts it and a reference picture is added.
2. **Preset: square card for social posts, 1080 by 1080.** Start from `social-card`.
3. **Finish: a warm white for `phone-compact`.** Add it to `finishes`, run `npm run catalog`, attach a render.
4. **Device: 32-inch monitor.** Same body type as `monitor-27`. Needs dimensions with a stated basis.
5. **Device: small 10-inch laptop.** Same body type as `laptop-thin`.
6. **Device: browser window with a dark toolbar and tabs on top.** Uses the `browser` body type.
7. **`bezelcraft presets --category phone`.** List only presets that accept a category of device.
8. **Docs: use a frame in a Vue component.** Add a tested example next to the HTML one in `docs/javascript.md`.
9. **Test on Linux with Edge.** Run `npm test`, report what fails and which driver is in use.

Each device issue should link to [Add a device](../add-a-device.md).
