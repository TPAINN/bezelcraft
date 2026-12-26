import { readFile, stat } from 'node:fs/promises';
import { BezelError } from '../core/errors.ts';
import { drawFrame, hasFrame } from '../core/frame.ts';
import { deviceSchema, parseWith, presetSchema, recipeSchema, type Device, type Preset, type Recipe } from '../core/schema.ts';
import type { Catalog } from './catalog.ts';
import { LIMITS } from './image.ts';
import { resolveInput } from './paths.ts';

export interface JsonReport {
  ok: true;
  kind: 'recipe' | 'device' | 'preset';
  id: string;
  /** What the file describes, for people. */
  text: string;
  warnings: string[];
}

/** Checks a recipe, device or preset file; which one it is follows from its fields. */
export async function checkJson(catalog: Catalog, root: string, name: string): Promise<JsonReport> {
  const file = await resolveInput(root, name, 'File');
  if ((await stat(file)).size > LIMITS.recipeBytes) throw new BezelError('E_LIMIT', `${name} is larger than ${LIMITS.recipeBytes / 1024} KB`);
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    throw new BezelError('E_SCHEMA', `${name} is not valid JSON: ${(error as Error).message}`);
  }
  if (value === null || typeof value !== 'object') throw new BezelError('E_SCHEMA', `${name} must contain a JSON object`);
  if ('recipeVersion' in value) {
    const recipe = parseWith(recipeSchema, value, name) as Recipe;
    await catalog.preset(recipe.preset);
    for (const d of recipe.devices) if (d.device) catalog.entry(d.device);
    return { ok: true, kind: 'recipe', id: recipe.preset, text: `Valid recipe for preset ${recipe.preset}, slots: ${recipe.devices.map((d) => d.slot).join(', ')}`, warnings: [] };
  }
  if ('poses' in value) {
    const device = parseWith(deviceSchema, value, name) as Device;
    // Drawing every variant catches measurements the schema alone cannot judge.
    for (const pose of device.poses) for (const orientation of device.orientations) for (const finish of device.finishes) {
      if (!hasFrame(pose) || (orientation !== device.orientations[0] && pose.body.kind !== 'slab')) continue;
      drawFrame(device, { pose: pose.id, finish: finish.id, orientation });
    }
    const warnings = device.poses.flatMap((p) =>
      p.screens.flatMap((s) => {
        if (!s.capture) return [`Pose "${p.id}", screen "${s.id}" has no capture size, so \`bezelcraft capture\` cannot use it`];
        const off = s.capture.viewport.width / s.capture.viewport.height / (s.rect.w / s.rect.h) - 1;
        return Math.abs(off) > 0.01 ? [`Pose "${p.id}", screen "${s.id}": the capture viewport ratio is ${(off * 100).toFixed(1)}% off the screen ratio, so captures will be cropped`] : [];
      }),
    );
    return { ok: true, kind: 'device', id: device.id, text: `Valid device ${device.id}@${device.version}: ${device.poses.length} pose(s), ${device.finishes.length} finish(es), ${device.provenance.license}`, warnings };
  }
  if ('slots' in value) {
    const preset = parseWith(presetSchema, value, name) as Preset;
    for (const s of preset.slots) catalog.entry(s.device);
    return { ok: true, kind: 'preset', id: preset.id, text: `Valid ${preset.renderer} preset ${preset.id}@${preset.version}, slots: ${preset.slots.map((s) => s.id).join(', ')}`, warnings: [] };
  }
  throw new BezelError('E_SCHEMA', `${name} is not a recipe, device or preset file`, { hint: 'A recipe has "recipeVersion", a device has "poses" and a preset has "slots"' });
}
