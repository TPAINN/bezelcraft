import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { BezelError } from '../core/errors.ts';
import { Catalog } from './catalog.ts';
import { LIMITS } from './image.ts';
import { display, resolveFolder, resolveInput, resolveOutput } from './paths.ts';
import { formatFor, render } from './render.ts';
import { recipeFromFlags, type SimpleRender } from './simple.ts';

export interface BatchOptions extends Omit<SimpleRender, 'device' | 'screens'> {
  root?: string;
  catalog?: Catalog;
  /** A folder of screenshots, or a list of files. Subfolders are not read. */
  screens: string | string[];
  /** Each screenshot is rendered once per device; the preset's own device when empty. */
  devices?: string[];
  outDir: string;
  format?: 'png' | 'webp' | 'jpg' | 'svg' | undefined;
  overwrite?: boolean;
  signal?: AbortSignal | undefined;
  onItem?: (item: BatchItem, done: number, total: number) => void;
}
export type BatchItem = { screen: string; device: string; path: string } & (
  | { ok: true; width: number; height: number; bytes: number; sha256: string; ms: number; warnings: string[] }
  | { ok: false; error: BezelError }
);
export interface BatchResult {
  made: number;
  failed: number;
  items: BatchItem[];
}

const IMAGE = /\.(png|jpe?g|webp)$/i;

/**
 * One screenshot in, one picture out, for a whole folder. Names, collisions and
 * existing files are checked before the first render, so a batch never stops
 * halfway over something that was knowable at the start. A damaged screenshot
 * fails on its own and the rest are still made.
 */
export async function renderBatch(options: BatchOptions): Promise<BatchResult> {
  const { screens, devices = [], outDir, format = 'png', overwrite = false, signal, onItem, ...look } = options;
  const root = path.resolve(options.root ?? process.cwd());
  const catalog = options.catalog ?? (await Catalog.open());
  const preset = await catalog.preset(look.preset ?? 'front');
  const needed = preset.slots.filter((s) => !s.optional);
  if (needed.length > 1) throw new BezelError('E_UNSUPPORTED', `Preset "${preset.id}" needs ${needed.length} screenshots per picture; a batch puts one in each`, { hint: 'Use a preset with one screen, or `render` with a --screen for each slot.' });

  let files: string[];
  if (typeof screens === 'string') {
    const folder = await resolveFolder(root, screens, 'Screenshot folder');
    files = (await readdir(folder)).filter((f) => IMAGE.test(f)).sort((a, b) => (a < b ? -1 : 1)).map((f) => path.join(folder, f));
    if (!files.length) throw new BezelError('E_NOT_FOUND', `No PNG, JPEG or WebP images in ${screens}`);
  } else files = await Promise.all(screens.map((f) => resolveInput(root, f, 'Screenshot')));

  const refs = devices.length ? devices.map((d) => catalog.entry(d).id) : [undefined];
  if (files.length * refs.length > LIMITS.batch) throw new BezelError('E_LIMIT', `That would make ${files.length * refs.length} pictures; the limit is ${LIMITS.batch} at a time`);
  const jobs = [];
  const taken = new Map<string, string>();
  for (const file of files) {
    for (const device of refs) {
      const name = `${path.parse(file).name}${refs.length > 1 ? `-${device}` : ''}.${format}`;
      const out = path.join(outDir, name);
      formatFor(out);
      const target = await resolveOutput(root, out, overwrite);
      // Windows and macOS treat Home.png and home.png as one file.
      const key = target.toLowerCase();
      const label = path.basename(file);
      if (taken.has(key)) throw new BezelError('E_USAGE', `${taken.get(key)} and ${label} would both be saved as ${name}`, { hint: 'Rename one of them. Nothing was rendered.' });
      taken.set(key, label);
      jobs.push({ file, device, out });
    }
  }

  const items: BatchItem[] = [];
  for (const { file, device, out } of jobs) {
    const src = path.relative(root, file);
    const about = { screen: display(root, file), device: device ?? preset.slots[0]!.device, path: display(root, path.resolve(root, out)) };
    try {
      const recipe = await recipeFromFlags(catalog, { ...look, device, screens: [`${preset.slots[0]!.id}=${src}`] });
      const r = await render({ recipe, out, root, catalog, overwrite, ...(signal ? { signal } : {}) });
      items.push({ ...about, ok: true, width: r.output.width, height: r.output.height, bytes: r.output.bytes, sha256: r.output.sha256, ms: r.ms, warnings: r.warnings });
    } catch (error) {
      if (!(error instanceof BezelError) || error.code === 'E_CANCELLED') throw error;
      items.push({ ...about, ok: false, error });
    }
    onItem?.(items.at(-1)!, items.length, jobs.length);
  }
  const made = items.filter((i) => i.ok).length;
  return { made, failed: items.length - made, items };
}
