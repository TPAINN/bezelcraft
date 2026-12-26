/**
 * Builds everything derived from the hand-written device and preset files:
 * SVG frames, screen masks, JSON Schemas and catalog/registry.json with
 * checksums. Run with --check in CI to fail when generated files are stale.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as z from 'zod';
import * as core from '../packages/bezelcraft/src/core/index.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const stale = [];
const sha = (b) => createHash('sha256').update(b).digest('hex');
const readJson = async (p) => JSON.parse(await readFile(path.join(root, p), 'utf8'));
const listJson = async (p) => (existsSync(path.join(root, p)) ? (await readdir(path.join(root, p))).filter((f) => f.endsWith('.json')).sort() : []);

async function emit(rel, text) {
  const file = path.join(root, rel);
  const old = await readFile(file, 'utf8').catch(() => undefined);
  if (old === text) return;
  if (check) return void stale.push(rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
}

const RATIOS = [[19.5, 9], [20, 9], [21, 9], [22, 9], [16, 9], [16, 10], [3, 2], [4, 3], [1, 1], [21.5, 9], [32, 9], [8, 7], [7, 6], [6, 5], [18, 9]];
function aspectLabel(w, h) {
  const r = Math.max(w, h) / Math.min(w, h);
  const [off, long, short] = RATIOS.map(([a, b]) => [Math.abs(a / b / r - 1), a, b]).sort((p, q) => p[0] - q[0])[0];
  if (off > 0.012) return h > w ? `1:${r.toFixed(2)}` : `${r.toFixed(2)}:1`;
  return h > w ? `${short}:${long}` : `${long}:${short}`;
}

async function fileRecord(rel, extra) {
  const data = await readFile(path.join(root, rel));
  return { ...extra, path: rel, bytes: data.length, sha256: sha(data) };
}

/* ---- schemas ---- */
const schemas = { device: core.deviceSchema, preset: core.presetSchema, plate: core.plateSchema, recipe: core.recipeSchema, registry: core.registrySchema };
for (const [name, schema] of Object.entries(schemas)) {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  await emit(`schemas/${name}.schema.json`, `${JSON.stringify({ title: `Bezelcraft ${name}`, ...json }, null, 2)}\n`);
}

/* ---- presets and plates ---- */
const { version: release } = await readJson('packages/bezelcraft/package.json');
const presets = [];
const plates = new Map();
for (const f of await listJson('catalog/presets')) {
  const preset = core.parseWith(core.presetSchema, await readJson(`catalog/presets/${f}`), `catalog/presets/${f}`);
  if (`${preset.id}.json` !== f) throw new Error(`catalog/presets/${f} has id "${preset.id}"`);
  let bytes = (await stat(path.join(root, 'catalog/presets', f))).size;
  if (preset.renderer === 'studio') {
    const plate = core.parseWith(core.plateSchema, await readJson(`assets/plates/${preset.plate}/plate.json`), `plate ${preset.plate}`);
    for (const rec of [...Object.values(plate.beauty), plate.mask]) {
      const data = await readFile(path.join(root, 'assets/plates', preset.plate, rec.file));
      if (sha(data) !== rec.sha256) throw new Error(`assets/plates/${preset.plate}/${rec.file} does not match plate.json`);
      bytes += data.length;
    }
    plates.set(preset.id, plate);
  }
  presets.push({ preset, bytes });
}

/* ---- devices ---- */
const devices = [];
for (const f of await listJson('catalog/devices')) {
  const device = core.parseWith(core.deviceSchema, await readJson(`catalog/devices/${f}`), `catalog/devices/${f}`);
  if (`${device.id}.json` !== f) throw new Error(`catalog/devices/${f} has id "${device.id}"`);
  const dir = `assets/devices/${device.id}/${device.version}`;
  const files = [];
  const add = async (rel, extra) => {
    if (existsSync(path.join(root, rel))) files.push(await fileRecord(rel, extra));
  };
  for (const pose of device.poses) {
    if (!core.hasFrame(pose)) continue;
    const orientation = core.naturalOrientation(pose);
    const many = device.poses.length > 1 ? `-${pose.id}` : '';
    await emit(`${dir}/mask${many}.svg`, core.maskSvg(device, { pose: pose.id }));
    await add(`${dir}/mask${many}.svg`, { role: 'mask', format: 'svg', pose: pose.id, orientation });
    for (const finish of device.finishes) {
      const rel = `${dir}/frame${many}-${finish.id}.svg`;
      await emit(rel, core.frameSvg(device, { pose: pose.id, finish: finish.id, uid: `${device.id}-${pose.id}-${finish.id}` }));
      await add(rel, { role: 'frame', format: 'svg', pose: pose.id, finish: finish.id, orientation });
    }
  }
  const models = existsSync(path.join(root, dir, 'models.json')) ? await readJson(`${dir}/models.json`) : [];
  for (const m of models) {
    await add(`${dir}/${m.file}`, { role: 'model', format: 'glb', lod: m.lod, compression: m.compression, triangles: m.triangles, materials: m.materials, textures: m.textures, ...(m.pose ? { pose: m.pose } : {}) });
  }
  await add(`${dir}/thumb.webp`, { role: 'thumbnail', format: 'webp' });
  const inStudio = [...plates.values()].some((p) => p.screens.some((s) => s.device === device.id));
  devices.push({
    id: device.id,
    name: device.name,
    category: device.category,
    version: device.version,
    status: device.status,
    fidelity: device.fidelity,
    summary: device.summary,
    tags: device.tags,
    license: device.provenance.license,
    attributionRequired: device.provenance.attributionRequired,
    orientations: device.orientations,
    poses: device.poses.map((p) => p.id),
    only3d: device.poses.filter((p) => !core.hasFrame(p)).map((p) => p.id),
    finishes: device.finishes.map((x) => x.id),
    screens: device.poses.flatMap((p) => p.screens.map((s) => ({ pose: p.id, id: s.id, aspect: Math.round((s.rect.w / s.rect.h) * 1e4) / 1e4, aspectLabel: aspectLabel(s.rect.w, s.rect.h) }))),
    renderers: ['flat', ...(inStudio ? ['studio'] : []), ...(models.length ? ['live'] : [])],
    files,
  });
}

const known = new Map(devices.map((d) => [d.id, d]));
for (const { preset } of presets) {
  for (const slot of preset.slots) {
    const d = known.get(slot.device);
    if (!d) throw new Error(`Preset ${preset.id} uses unknown device "${slot.device}"`);
    if (!slot.categories.includes(d.category)) throw new Error(`Preset ${preset.id} slot ${slot.id} does not accept its own default device`);
  }
  const plate = plates.get(preset.id);
  for (const s of plate?.screens ?? []) {
    if (known.get(s.device)?.version !== s.deviceVersion) throw new Error(`Plate ${plate.id} was rendered with ${s.device}@${s.deviceVersion}; render it again`);
  }
}

const order = core.CATEGORIES;
devices.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.id.localeCompare(b.id));
const registry = {
  registryVersion: 1,
  release,
  devices,
  presets: presets.map(({ preset: p, bytes }) => ({
    id: p.id,
    name: p.name,
    version: p.version,
    status: p.status,
    renderer: p.renderer,
    summary: p.summary,
    tags: p.tags,
    slots: p.slots.map((s) => ({ id: s.id, label: s.label, device: s.device, ...(s.pose ? { pose: s.pose } : {}), ...(s.orientation ? { orientation: s.orientation } : {}), categories: s.categories, optional: s.optional })),
    size: p.size,
    bytes,
  })),
};
core.parseWith(core.registrySchema, registry, 'generated registry');
await emit('catalog/registry.json', `${JSON.stringify(registry, null, 1)}\n`);

if (stale.length) {
  console.error(`Generated files are out of date. Run \`npm run catalog\` and commit:\n  ${stale.join('\n  ')}`);
  process.exit(1);
}
console.log(`${check ? 'Checked' : 'Built'} ${devices.length} devices, ${presets.length} presets, ${devices.reduce((n, d) => n + d.files.length, 0)} files`);
