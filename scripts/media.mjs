/**
 * Renders every picture used by the README and the gallery with the toolkit
 * itself, from the five fictional demo apps in examples/screens.
 *   node --conditions=bezelcraft-source scripts/media.mjs thumbs|views|sides|scenes|site [device or preset ...]
 */
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Catalog, recipeFromFlags, render } from 'bezelcraft';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [task, ...only] = process.argv.slice(2);
const catalog = await Catalog.open(root);
const pick = (list) => (only.length ? list.filter((x) => only.includes(x.id)) : list);
const shot = (device, pose, variant) => `examples/screens/${device.poses.length > 1 ? `${device.id}-${pose}` : device.id}${variant ? `-${variant}` : ''}.png`;
const pool = async (jobs, size, run) => {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: size }, async () => { for (let j; (j = queue.shift()); ) await run(j); }));
};
const save = async (rel, image) => {
  await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await image.toFile(path.join(root, `${rel}.tmp`));
  await rename(path.join(root, `${rel}.tmp`), path.join(root, rel));
  console.log(`${rel}  ${Math.round((await stat(path.join(root, rel))).size / 1024)} KB`);
};
const scratch = path.join(root, '.cache/media');
await mkdir(scratch, { recursive: true });

if (task === 'thumbs') {
  // Catalogue thumbnails: transparent, no shadow, trimmed to the device.
  await pool(pick(catalog.registry.devices), 3, async (entry) => {
    const device = await catalog.device(entry.id);
    const recipe = await recipeFromFlags(catalog, { preset: 'isolated', device: entry.id, screens: [shot(device, device.poses[0].id)], shadow: 0, size: '1200x1200' });
    const tmp = `.cache/media/thumb-${entry.id}.png`;
    await render({ recipe, out: tmp, root, catalog, overwrite: true });
    await save(`assets/devices/${entry.id}/${entry.version}/thumb.webp`, sharp(path.join(root, tmp)).trim({ threshold: 1 }).resize(560, 560, { fit: 'inside' }).webp({ quality: 84, alphaQuality: 95, effort: 6 }));
  });
} else if (task === 'views') {
  // Real 3D views of each model for the device pages.
  const { renderLive } = await import('bezelcraft-live');
  const angles = { angle: { yaw: -32, pitch: 14 }, front: { yaw: 0, pitch: 0 }, back: { yaw: 158, pitch: 8 } };
  const jobs = pick(catalog.registry.devices.filter((d) => d.renderers.includes('live'))).flatMap((d) => d.poses.flatMap((pose) => Object.entries(angles).map(([name, camera]) => ({ entry: d, pose, name, camera }))));
  await pool(jobs, 2, async ({ entry, pose, name, camera }) => {
    const device = await catalog.device(entry.id);
    const tmp = `.cache/media/view-${entry.id}-${pose}-${name}.png`;
    await renderLive({ catalog, root, out: tmp, device: entry.id, pose, screen: shot(device, pose), camera: { ...camera, fill: 0.84 }, background: 'transparent', size: '1400x1050', overwrite: true });
    await save(`media/views/${entry.id}${entry.poses.length > 1 ? `-${pose}` : ''}-${name}.webp`, sharp(path.join(root, tmp)).resize(1200).webp({ quality: 82, alphaQuality: 90, effort: 6 }));
  });
} else if (task === 'sides') {
  // Every side of each model to scale, close-ups, and a full turn: the pictures a review is based on.
  const dir = path.join(scratch, `sides-${process.pid}`);
  const run = spawnSync(process.execPath, ['--conditions=bezelcraft-source', '--no-warnings', path.join(root, 'scripts/views.mjs'), ...only, '--out', dir], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(run.stderr);
  await pool((await readdir(dir)).filter((f) => f.endsWith('.png')), 4, async (f) => {
    const turn = f.endsWith('.turn.png');
    await save(`media/sides/${f.replace(/\.turn\.png$/, '-turn').replace(/\.png$/, '').replace('.', '-')}.webp`, sharp(path.join(dir, f)).resize(turn ? 1600 : 2000).webp({ quality: 80, effort: 6 }));
  });
  await rm(dir, { recursive: true, force: true });
} else if (task === 'scenes') {
  // One genuine result per preset, with the recipe that made it.
  // `devices` swaps a slot's device; `screens` names a picture in examples/screens, or a variant such as "-dark".
  const dress = {
    front: { devices: { device: 'phone-compact' } },
    graphite: { devices: { device: 'phone-max' } },
    isolated: { devices: { device: 'phone-fold' } },
    'browser-hero': { text: 'A louder box of vegetables' },
    'story-phone': { screens: { phone: '-crate' } },
    'social-card': { devices: { phone: 'phone-compact' }, text: 'Catch the\nlast bus home' },
    'diagonal-pair': { text: 'Tides,\nplainly.', screens: { back: '-dark' } },
    'phone-row': { devices: { left: 'phone-classic', center: 'phone-max', right: 'phone-compact' } },
    'flat-lay': { screens: { phone: '-dark' } },
    desk: { screens: { laptop: '-crate' } },
    trio: { screens: { phone: '-tern' } },
    duo: { screens: { phone: '-dark', tablet: '-dark' } },
    overhead: { screens: { phone: '-crate', tablet: '-crate' } },
  };
  await pool(pick(catalog.registry.presets), 2, async (entry) => {
    const preset = await catalog.preset(entry.id);
    const d = dress[entry.id] ?? {};
    const screens = [];
    for (const s of preset.slots) {
      const device = await catalog.device(d.devices?.[s.id] ?? s.device);
      const other = d.screens?.[s.id];
      screens.push(`${s.id}=${other && !other.startsWith('-') ? `examples/screens/${other}.png` : shot(device, s.pose ?? device.poses[0].id, other?.slice(1) ?? (s.orientation === 'landscape' ? 'landscape' : ''))}`);
    }
    const recipe = await recipeFromFlags(catalog, { preset: entry.id, screens, ...(d.text ? { text: d.text } : {}) });
    for (const use of recipe.devices) if (d.devices?.[use.slot]) use.device = d.devices[use.slot];
    const tmp = `.cache/media/scene-${entry.id}.png`;
    await render({ recipe, out: tmp, root, catalog, overwrite: true, saveRecipe: `examples/recipes/${entry.id}.recipe.json` });
    await save(`media/scenes/${entry.id}.webp`, sharp(path.join(root, tmp)).resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 84, alphaQuality: 92, effort: 6 }));
  });
} else if (task === 'site') {
  // The home page hero stands on the page itself, so it is rendered without a background.
  const recipe = await recipeFromFlags(catalog, { preset: 'trio', screens: ['laptop=examples/screens/laptop-thin-crate.png', 'tablet=examples/screens/tablet-11-crate.png', 'phone=examples/screens/phone-standard.png'], background: 'transparent', size: '3200x1800' });
  await render({ recipe, out: '.cache/media/hero.png', root, catalog, overwrite: true });
  const hero = sharp(path.join(scratch, 'hero.png')).extract({ left: 320, top: 240, width: 2720, height: 1420 });
  const cut = await hero.png().toBuffer();
  for (const w of [2000, 1200, 800]) await save(`media/site/hero-${w}.webp`, sharp(cut).resize(w).webp({ quality: 84, alphaQuality: 92, effort: 6 }));
  for (const [name, w] of [['phone-slim', 420], ['laptop-thin-crate', 960], ['tablet-11', 640]]) await save(`media/site/shot-${name}.webp`, sharp(path.join(root, `examples/screens/${name}.png`)).resize(w).webp({ quality: 84, effort: 6 }));
} else {
  console.error('Usage: media.mjs thumbs|views|sides|scenes|site [id ...]');
  process.exitCode = 2;
}
