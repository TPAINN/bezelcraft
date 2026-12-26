import { CATEGORIES, type Registry, type RegistryDevice } from '../core/schema.ts';
import type { Recipe } from '../core/schema.ts';
import type { Catalog } from './catalog.ts';
import { creditsFor, creditsText, type Credit } from './credits.ts';

/** Compact descriptions shared by the CLI and the MCP server, so both say the same thing. */

export function deviceSummary(d: RegistryDevice) {
  const models = d.files.filter((f) => f.role === 'model').map((f) => f.bytes);
  return {
    id: d.id,
    name: d.name,
    category: d.category,
    version: d.version,
    license: d.license,
    screens: d.screens.map((s) => s.aspectLabel),
    finishes: d.finishes,
    renderers: d.renderers,
    ...(d.poses.length > 1 ? { poses: d.poses } : {}),
    ...(d.only3d.length ? { only3d: d.only3d } : {}),
    ...(models.length ? { modelBytes: Math.min(...models) } : {}),
  };
}

export async function deviceDetail(catalog: Catalog, id: string) {
  const entry = catalog.entry(id);
  const d = await catalog.device(id);
  return {
    id: d.id,
    name: d.name,
    version: d.version,
    category: d.category,
    fidelity: d.fidelity,
    summary: d.summary,
    orientations: d.orientations,
    finishes: d.finishes.map((f) => f.id),
    poses: d.poses.map((p) => ({
      id: p.id,
      ...(entry.only3d.includes(p.id) ? { only3d: true } : {}),
      bodyMm: { width: p.body.width, height: p.body.height },
      screens: p.screens.map(({ id: sid, label, rect, radius, safeArea, capture, mesh }) => ({ id: sid, label, rectMm: rect, radiusMm: radius, safeAreaMm: safeArea, capture, mesh })),
    })),
    renderers: entry.renderers,
    presets: catalog.registry.presets.filter((p) => p.slots.some((s) => (p.renderer === 'flat' ? s.categories.includes(d.category) : s.device === d.id))).map((p) => p.id),
    files: entry.files,
    license: d.provenance.license,
    attributionRequired: d.provenance.attributionRequired,
    ...(d.provenance.credit ? { credit: d.provenance.credit } : {}),
    warnings: d.warnings,
  };
}

export function presetSummary(p: Registry['presets'][number]) {
  return {
    id: p.id,
    renderer: p.renderer,
    slots: p.slots.map((s) => ({ id: s.id, device: s.device, ...(s.pose ? { pose: s.pose } : {}), ...(s.orientation ? { orientation: s.orientation } : {}), ...(p.renderer === 'flat' && s.categories.length < CATEGORIES.length ? { accepts: s.categories } : {}), ...(s.optional ? { optional: true } : {}) })),
    size: `${p.size.width}x${p.size.height}`,
    summary: p.summary,
  };
}

/** Credits for every device a recipe draws, including slots left at their default. */
export async function recipeCredits(catalog: Catalog, recipe: Recipe): Promise<{ required: boolean; items: Credit[]; text: string }> {
  const preset = await catalog.preset(recipe.preset);
  const refs = preset.slots.filter((s) => !s.optional || recipe.devices.some((d) => d.slot === s.id)).map((s) => recipe.devices.find((d) => d.slot === s.id)?.device ?? s.device);
  return deviceCredits(catalog, refs);
}

export async function deviceCredits(catalog: Catalog, refs: string[]): Promise<{ required: boolean; items: Credit[]; text: string }> {
  const items = creditsFor(await Promise.all(refs.map((r) => catalog.device(r))));
  return { required: items.some((c) => c.required), items, text: creditsText(items) };
}
