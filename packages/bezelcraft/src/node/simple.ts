import { BezelError } from '../core/errors.ts';
import type { Background, RecipeInput } from '../core/schema.ts';
import type { Catalog } from './catalog.ts';

/** The short way to ask for a render, shared by the CLI and the MCP server. */
export interface SimpleRender {
  preset?: string | undefined;
  device?: string | undefined;
  /** "image.png" for the first screen, or "slot=image.png". */
  screens?: string[] | undefined;
  finish?: string | undefined;
  pose?: string | undefined;
  orientation?: string | undefined;
  fit?: string | undefined;
  focus?: string | undefined;
  background?: string | undefined;
  shadow?: number | undefined;
  glare?: number | undefined;
  text?: string | undefined;
  size?: string | undefined;
  quality?: number | undefined;
}

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;
function hex(value: string): string {
  const m = HEX.exec(value.trim());
  if (!m) throw new BezelError('E_USAGE', `Not a colour: "${value}"`, { hint: 'Use a hex colour such as #f4f1ea.' });
  const v = m[1]!.toLowerCase();
  return `#${v.length === 3 ? [...v].map((c) => c + c).join('') : v}`;
}

/** transparent | #hex | #from,#to[,angle] | studio:#center,#edge */
export function parseBackground(value: string): Background {
  if (value === 'transparent' || value === 'none') return { type: 'transparent' };
  const studio = value.startsWith('studio:');
  const parts = (studio ? value.slice(7) : value).split(',');
  if (studio) {
    if (parts.length !== 2) throw new BezelError('E_USAGE', 'A studio background needs two colours, for example studio:#ffffff,#d9d4c8');
    return { type: 'studio', center: hex(parts[0]!), edge: hex(parts[1]!), x: 0.5, y: 0.4, spread: 0.9 };
  }
  if (parts.length === 1) return { type: 'solid', color: hex(parts[0]!) };
  if (parts.length > 3) throw new BezelError('E_USAGE', `Background has too many parts: "${value}"`);
  const angle = parts[2] === undefined ? 180 : Number(parts[2]);
  if (!Number.isFinite(angle)) throw new BezelError('E_USAGE', `Gradient angle is not a number: "${parts[2]}"`);
  return { type: 'linear', from: hex(parts[0]!), to: hex(parts[1]!), angle };
}

const NAMED: Record<string, [number, number]> = { '4k': [3840, 2160], '1080p': [1920, 1080], og: [1200, 630], github: [1280, 640], square: [1600, 1600], portrait: [1080, 1350], story: [1080, 1920] };

/** 1600x1200, 1600 (width), x1200 (height), 2x (of the preset size) or a named size. */
export function parseSize(value: string, preset: { width: number; height: number }): { width?: number; height?: number } {
  const named = NAMED[value.toLowerCase()];
  if (named) return { width: named[0], height: named[1] };
  const times = /^(\d+(?:\.\d+)?)x$/i.exec(value);
  if (times) return { width: Math.round(preset.width * Number(times[1])), height: Math.round(preset.height * Number(times[1])) };
  const m = /^(\d+)?(?:x(\d+))?$/i.exec(value);
  if (!m || (!m[1] && !m[2])) throw new BezelError('E_USAGE', `Not a size: "${value}"`, { hint: `Use 1600x1200, 1600, x1200, 2x, or one of ${Object.keys(NAMED).join(', ')}.` });
  return { ...(m[1] ? { width: Number(m[1]) } : {}), ...(m[2] ? { height: Number(m[2]) } : {}) };
}

export async function recipeFromFlags(catalog: Catalog, o: SimpleRender): Promise<RecipeInput> {
  const preset = await catalog.preset(o.preset ?? 'front');
  const device = o.device ? catalog.entry(o.device) : undefined;
  // A studio scene has fixed devices, so the slot that holds this one is meant.
  const own = device && preset.renderer === 'studio' ? preset.slots.find((s) => s.device === device.id) : undefined;
  const main = own ?? (device ? preset.slots.find((s) => s.categories.includes(device.category)) : preset.slots[0]);
  if (!main) throw new BezelError('E_UNSUPPORTED', `Preset "${preset.id}" has no slot for a ${device!.category}`, { hint: 'Use --preset front, which takes any device.' });

  const screens = new Map<string, string>();
  for (const value of o.screens ?? []) {
    const eq = value.indexOf('=');
    const slot = eq > 0 ? value.slice(0, eq) : undefined;
    const named = slot !== undefined && preset.slots.some((s) => s.id === slot);
    if (slot !== undefined && !named && /^[a-z0-9-]+$/.test(slot)) throw new BezelError('E_USAGE', `Preset "${preset.id}" has no slot "${slot}"`, { hint: `Slots: ${preset.slots.map((s) => s.id).join(', ')}` });
    const id = named ? slot : main.id;
    if (screens.has(id)) throw new BezelError('E_USAGE', `Slot "${id}" was given two screenshots`, { hint: `Name each slot: ${preset.slots.map((s) => `--screen ${s.id}=<image>`).join(' ')}` });
    screens.set(id, named ? value.slice(eq + 1) : value);
  }
  const devices = preset.slots
    .filter((s) => screens.has(s.id) || (s.id === main.id && (o.device || o.finish || o.pose || o.orientation)))
    .map((s) => {
      const src = screens.get(s.id);
      const lead = s.id === main.id;
      return {
        slot: s.id,
        ...(lead && o.device ? { device: o.device } : {}),
        ...(o.finish && (lead || preset.renderer === 'studio') ? { finish: o.finish } : {}),
        ...(lead && o.pose ? { pose: o.pose } : {}),
        ...(lead && o.orientation ? { orientation: o.orientation as 'portrait' } : {}),
        ...(src ? { screen: { src: src.replaceAll('\\', '/'), ...(o.fit ? { fit: o.fit as 'cover' } : {}), ...(o.focus ? { focus: o.focus as 'top' } : {}) } } : {}),
      };
    });
  return {
    recipeVersion: 1,
    preset: preset.id,
    devices,
    ...(o.background ? { background: parseBackground(o.background) } : {}),
    ...(o.shadow === undefined ? {} : { shadow: { opacity: o.shadow } }),
    ...(o.glare === undefined ? {} : { glare: o.glare }),
    ...(o.text ? { text: [{ text: o.text.replaceAll('\\n', '\n') }] } : {}),
    output: { ...(o.size ? parseSize(o.size, preset.size) : {}), ...(o.quality === undefined ? {} : { quality: o.quality }) },
  };
}
