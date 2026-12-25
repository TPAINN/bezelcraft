/**
 * Renders every picture used by the README and the gallery with the toolkit
 * itself, from the fictional demo app in examples/screens.
 *   node --conditions=bezelcraft-source scripts/media.mjs thumbs|views|scenes|site [device or preset ...]
 */
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Catalog, recipeFromFlags, render } from 'bezelcraft';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [task, ...only] = process.argv.slice(2);
const catalog = await Catalog.open(root);
const pick = (list) => (only.length ? list.filter((x) => only.includes(x.id)) : list);
const shot = (device, pose, dark) => `examples/screens/${device.poses.length > 1 ? `${device.id}-${pose}` : device.id}${dark ? '-dark' : ''}.png`;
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
} else if (task === 'scenes') {
  // One genuine result per preset, with the recipe that made it.
  const dress = {
    front: { devices: { device: 'phone-compact' } },
    graphite: { dark: ['device'] },
    'browser-hero': { text: 'Know when the water is yours' },
    'social-card': { text: 'Swim on the\nright tide' },
    'diagonal-pair': { text: 'Tides,\nplainly.', dark: ['back'] },
    'phone-row': { dark: ['left', 'right'] },
    'flat-lay': { dark: ['phone'] },
    isolated: { devices: { device: 'phone-max' } },
  };
  await pool(pick(catalog.registry.presets), 2, async (entry) => {
    const preset = await catalog.preset(entry.id);
    const d = dress[entry.id] ?? {};
    const screens = [];
    for (const s of preset.slots) {
      const device = await catalog.device(d.devices?.[s.id] ?? s.device);
      screens.push(`${s.id}=${shot(device, s.pose ?? device.poses[0].id, d.dark?.includes(s.id))}`);
    }
    const lead = preset.slots.find((s) => d.devices?.[s.id]);
    const recipe = await recipeFromFlags(catalog, { preset: entry.id, ...(lead ? { device: d.devices[lead.id] } : {}), screens, ...(d.text ? { text: d.text } : {}) });
    const tmp = `.cache/media/scene-${entry.id}.png`;
    await render({ recipe, out: tmp, root, catalog, overwrite: true, saveRecipe: `examples/recipes/${entry.id}.recipe.json` });
    await save(`media/scenes/${entry.id}.webp`, sharp(path.join(root, tmp)).resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 84, alphaQuality: 92, effort: 6 }));
  });
} else if (task === 'site') {
  // The home page hero stands on the page itself, so it is rendered without a background.
  const recipe = await recipeFromFlags(catalog, { preset: 'trio', screens: ['laptop=examples/screens/laptop-thin.png', 'tablet=examples/screens/tablet-11.png', 'phone=examples/screens/phone-slim.png'], background: 'transparent', size: '3200x1800' });
  await render({ recipe, out: '.cache/media/hero.png', root, catalog, overwrite: true });
  const hero = sharp(path.join(scratch, 'hero.png')).extract({ left: 320, top: 240, width: 2720, height: 1420 });
  const cut = await hero.png().toBuffer();
  for (const w of [2000, 1200, 720]) await save(`media/site/hero-${w}.webp`, sharp(cut).resize(w).webp({ quality: 84, alphaQuality: 92, effort: 6 }));
  for (const [name, w] of [['phone-slim', 420], ['laptop-thin', 960], ['tablet-11', 640]]) await save(`media/site/shot-${name}.webp`, sharp(path.join(root, `examples/screens/${name}.png`)).resize(w).webp({ quality: 84, effort: 6 }));
} else {
  console.error('Usage: media.mjs thumbs|views|scenes|site [id ...]');
  process.exitCode = 2;
}
