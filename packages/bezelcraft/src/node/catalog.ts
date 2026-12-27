import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BezelError } from '../core/errors.ts';
import { deviceSchema, parseWith, plateSchema, presetSchema, registrySchema, type Device, type Plate, type Preset, type Registry, type RegistryDevice, type RegistryFile } from '../core/schema.ts';

export const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A git clone uses the repository's own catalog; an installed package uses its bundled copy. */
export function defaultDataRoot(): string {
  const repo = path.resolve(packageRoot, '..', '..');
  if (existsSync(path.join(repo, 'catalog', 'registry.json')) && existsSync(path.join(repo, 'packages', 'bezelcraft'))) return repo;
  return path.join(packageRoot, 'data');
}

export function packageInfo(): Promise<{ version: string; registryBase: string | null }> {
  return readFile(path.join(packageRoot, 'package.json'), 'utf8').then((t) => {
    const pkg = JSON.parse(t) as { version: string; bezelcraft?: { registryBase?: string | null } };
    return { version: pkg.version, registryBase: pkg.bezelcraft?.registryBase ?? null };
  });
}

export interface DeviceFilter {
  query?: string | undefined;
  category?: string | undefined;
  license?: string | undefined;
  renderer?: string | undefined;
  orientation?: string | undefined;
  fidelity?: string | undefined;
  /** A pose the device must have, such as "half" or "tent". */
  pose?: string | undefined;
  format?: string | undefined;
  /** Largest acceptable file, in bytes, among files of `format` (or of the 3D model). */
  maxBytes?: number | undefined;
  /** Width divided by height, matched within 3%. */
  aspect?: number | undefined;
  offset?: number | undefined;
  limit?: number | undefined;
}

/** Reads "16:10", "9/19.5" or the pixel size of a screenshot, "1170x2532". */
export function parseRatio(text: string): number {
  const [w, h = '1'] = text.split(/[:/x]/);
  const ratio = Number(w) / Number(h);
  if (!Number.isFinite(ratio) || ratio <= 0) throw new BezelError('E_USAGE', `Not a ratio: "${text}"`, { hint: 'Write it as 16:10, or as the size of a screenshot, such as 1170x2532.' });
  return ratio;
}

/** People ask for a product by name. The devices are unbranded, so a name finds the ones with the same kind of screen. */
const MEANT: [RegExp, string, string?][] = [
  [/\bdynamic[ -]?island\b/g, 'pill-cutout'],
  [/\b(?:apple[ -]?watch)\b/g, 'watch-square', 'an Apple Watch'],
  [/\b(?:pixel|galaxy)[ -]?watch\b/g, 'watch-round', 'one of those watches'],
  [/\bmac ?books?\b/g, 'laptop', 'a MacBook'],
  [/\bimacs?\b/g, 'all-in-one', 'an iMac'],
  [/\bipads?\b/g, 'tablet', 'an iPad'],
  [/\biphone[ -]?se\b/g, 'phone front-key', 'an iPhone'],
  [/\biphones?\b/g, 'phone pill-cutout', 'an iPhone'],
  [/\bkindles?\b/g, 'ereader', 'a Kindle'],
  [/\b(?:android|samsung|galaxy|pixel)\b/g, 'phone punch-hole', 'one of those phones'],
];

/** `words` must all be there. `model` is the rest of a product name, such as "17 pro max": it only picks the closest of several. */
function meant(query: string): { words: string[]; model: string[]; note?: string } {
  let note: string | undefined;
  const kinds: string[] = [];
  let text = query.toLowerCase();
  for (const [name, kind, product] of MEANT) {
    const next = text.replace(name, ' ');
    if (next === text) continue;
    kinds.push(...kind.split(' '));
    if (product) note ??= `No device here is ${product}. These are unbranded designs with the same kind of screen.`;
    text = next;
  }
  const rest = text.split(/\s+/).filter(Boolean);
  return note ? { words: kinds, model: rest.flatMap((w) => w.split('-')), note } : { words: [...kinds, ...rest], model: [] };
}

export interface Page<T> {
  total: number;
  offset: number;
  limit: number;
  items: T[];
  next?: number;
  note?: string;
}

export class Catalog {
  readonly root: string;
  readonly registry: Registry;
  #devices = new Map<string, Device>();
  #presets = new Map<string, Preset>();

  private constructor(root: string, registry: Registry) {
    this.root = root;
    this.registry = registry;
  }

  static async open(root = defaultDataRoot()): Promise<Catalog> {
    let raw: string;
    try {
      raw = await readFile(path.join(root, 'catalog', 'registry.json'), 'utf8');
    } catch {
      throw new BezelError('E_NOT_FOUND', 'The device catalog is missing', { hint: 'In a clone, run `npm run catalog`. In a project, reinstall the package.' });
    }
    return new Catalog(root, parseWith(registrySchema, JSON.parse(raw), 'catalog/registry.json'));
  }

  list(filter: DeviceFilter = {}): Page<RegistryDevice> {
    const { words, model, note } = meant(filter.query ?? '');
    const about = (d: RegistryDevice) => `${d.id} ${d.name} ${d.category} ${d.summary} ${d.tags.join(' ')}`.toLowerCase();
    let matches = this.registry.devices.filter((d) => {
      if (filter.category && d.category !== filter.category) return false;
      if (filter.license && d.license.toLowerCase() !== filter.license.toLowerCase() && !(filter.license.toLowerCase() === 'cc0' && d.license === 'CC0-1.0')) return false;
      if (filter.renderer && !d.renderers.includes(filter.renderer as never)) return false;
      if (filter.orientation && !d.orientations.includes(filter.orientation)) return false;
      if (filter.fidelity && d.fidelity !== filter.fidelity) return false;
      if (filter.pose && !d.poses.includes(filter.pose)) return false;
      if (filter.aspect && !d.screens.some((s) => Math.abs(s.aspect / filter.aspect! - 1) < 0.03)) return false;
      const files = d.files.filter((f) => (filter.format ? f.format === filter.format : f.role === 'model'));
      if (filter.format && files.length === 0) return false;
      if (filter.maxBytes !== undefined && files.length > 0 && !files.some((f) => f.bytes <= filter.maxBytes!)) return false;
      const text = about(d);
      return words.every((w) => text.includes(w));
    });
    if (model.length > 0) {
      const near = matches.map((d) => model.filter((w) => `${d.id} ${d.name} ${d.summary}`.toLowerCase().split(/[^a-z0-9.:]+/).includes(w)).length);
      matches = matches.filter((_, i) => near[i] === Math.max(...near));
    }
    return { ...page(matches, filter.offset, filter.limit), ...(note && matches.length > 0 ? { note } : {}) };
  }

  entry(ref: string): RegistryDevice {
    const [id, version] = ref.split('@');
    const found = this.registry.devices.find((d) => d.id === id);
    if (!found) throw new BezelError('E_NOT_FOUND', `No device "${id}"`, { hint: this.#suggest(id!, this.registry.devices.map((d) => d.id), 'list') });
    checkVersion(ref, version, found.version);
    return found;
  }

  async device(ref: string): Promise<Device> {
    const { id } = this.entry(ref);
    const cached = this.#devices.get(id);
    if (cached) return cached;
    const file = path.join(this.root, 'catalog', 'devices', `${id}.json`);
    const device = parseWith(deviceSchema, JSON.parse(await readFile(file, 'utf8')), `catalog/devices/${id}.json`) as Device;
    this.#devices.set(id, device);
    return device;
  }

  async preset(ref: string): Promise<Preset> {
    const [id, version] = ref.split('@');
    const found = this.registry.presets.find((p) => p.id === id);
    if (!found) throw new BezelError('E_NOT_FOUND', `No preset "${id}"`, { hint: this.#suggest(id!, this.registry.presets.map((p) => p.id), 'presets') });
    checkVersion(ref, version, found.version);
    const cached = this.#presets.get(found.id);
    if (cached) return cached;
    const file = path.join(this.root, 'catalog', 'presets', `${found.id}.json`);
    const preset = parseWith(presetSchema, JSON.parse(await readFile(file, 'utf8')), `catalog/presets/${found.id}.json`) as Preset;
    this.#presets.set(found.id, preset);
    return preset;
  }

  async plate(id: string): Promise<Plate> {
    const file = path.join(this.root, 'assets', 'plates', id, 'plate.json');
    return parseWith(plateSchema, JSON.parse(await readFile(file, 'utf8')), `assets/plates/${id}/plate.json`) as Plate;
  }

  /** Read a bundled plate image and prove it is the one the manifest describes. */
  async plateFile(id: string, file: { file: string; sha256: string }): Promise<Buffer> {
    const data = await readFile(path.join(this.root, 'assets', 'plates', id, file.file));
    if (sha256(data) !== file.sha256) throw new BezelError('E_INTEGRITY', `assets/plates/${id}/${file.file} does not match its recorded checksum`, { hint: 'Reinstall the package or restore the file.' });
    return data;
  }

  file(entry: RegistryDevice, want: Partial<Pick<RegistryFile, 'role' | 'format' | 'lod' | 'finish' | 'pose' | 'orientation'>>): RegistryFile {
    const keys = Object.entries(want).filter(([, v]) => v !== undefined) as [keyof RegistryFile, unknown][];
    const found = entry.files.find((f) => keys.every(([k, v]) => f[k] === v));
    if (!found) {
      const have = [...new Set(entry.files.map((f) => [f.role, f.format, f.lod === undefined ? '' : `lod${f.lod}`, f.pose ?? '', f.finish ?? ''].filter(Boolean).join(' ')))];
      throw new BezelError('E_NOT_FOUND', `${entry.id} has no file matching ${JSON.stringify(want)}`, { hint: `Available: ${have.slice(0, 16).join('; ')}` });
    }
    return found;
  }

  #suggest(id: string, ids: string[], command: string): string {
    const near = ids.filter((x) => x.includes(id) || id.split('-').some((part) => part.length > 2 && x.includes(part))).slice(0, 4);
    return near.length ? `Did you mean ${near.join(', ')}?` : `See \`bezelcraft ${command}\`.`;
  }
}

function checkVersion(ref: string, wanted: string | undefined, have: string): void {
  if (!wanted) return;
  if (wanted === have || (!wanted.includes('.') && have.split('.')[0] === wanted)) return;
  throw new BezelError('E_NOT_FOUND', `${ref} is not in this release, which has version ${have}`, { hint: 'Install the bezelcraft version that wrote the recipe, or update the pin.' });
}

export function page<T>(all: T[], offset = 0, limit = 20): Page<T> {
  const from = Math.max(0, Math.floor(offset));
  const size = Math.min(100, Math.max(1, Math.floor(limit)));
  const items = all.slice(from, from + size);
  return { total: all.length, offset: from, limit: size, items, ...(from + size < all.length ? { next: from + size } : {}) };
}

export async function listJson(folder: string): Promise<string[]> {
  return (await readdir(folder)).filter((f) => f.endsWith('.json')).sort();
}
