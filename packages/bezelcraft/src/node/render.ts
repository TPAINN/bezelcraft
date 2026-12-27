import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import { BezelError } from '../core/errors.ts';
import { renderScene, sceneToSvg, type Backend, type ScreenReport } from '../core/pipeline.ts';
import { buildFlatScene, buildStudioScene, outputSize, resolveUses, type Use } from '../core/scene.ts';
import { parseWith, recipeSchema, type Device, type Format, type Recipe, type RecipeInput } from '../core/schema.ts';
import type { FontLike, TextDefaults } from '../core/text.ts';
import { Catalog, packageInfo, sha256 } from './catalog.ts';
import { cutShot, decodePlate, encodeImage, LIMITS, loadShot, rasterize, type Shot } from './image.ts';
import { creditsFor, creditsText, type Credit } from './credits.ts';
import { display, resolveInput, resolveOutput, writeOutput } from './paths.ts';

export interface RenderOptions {
  recipe: RecipeInput;
  out: string;
  /** Project folder. Every path in the recipe and `out` must stay inside it. */
  root?: string;
  /** Folder that relative screenshot paths start from; defaults to `root`. */
  base?: string;
  overwrite?: boolean;
  /** Allow screens without a screenshot; they are drawn switched off. */
  allowBlank?: boolean;
  /** Also write the resolved recipe, with exact asset versions, to this path. */
  saveRecipe?: string;
  catalog?: Catalog;
  signal?: AbortSignal;
}

export interface RenderResult {
  output: { path: string; width: number; height: number; format: Format; bytes: number; sha256: string; transparent: boolean };
  renderer: 'flat' | 'studio';
  preset: string;
  devices: { slot: string; device: string; pose: string; finish: string; orientation: string }[];
  screens: ScreenReport[];
  credits: { required: boolean; file?: string; items: Credit[] };
  recipe?: string;
  warnings: string[];
  ms: number;
}

const fontDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fonts');
const fonts = new Map<string, Promise<FontLike>>();
function font(weight: 'regular' | 'semibold'): Promise<FontLike> {
  let hit = fonts.get(weight);
  if (!hit) {
    hit = readFile(path.join(fontDir, `text-${weight}.ttf`)).then((b) => opentype.parse(new Uint8Array(b).buffer as ArrayBuffer) as unknown as FontLike);
    fonts.set(weight, hit);
  }
  return hit;
}

export function formatFor(out: string, asked?: Format): Format {
  const ext = path.extname(out).toLowerCase().slice(1);
  const byExt = ({ png: 'png', webp: 'webp', jpg: 'jpeg', jpeg: 'jpeg', svg: 'svg' } as Record<string, Format>)[ext];
  if (!byExt) throw new BezelError('E_USAGE', `Output needs a .png, .webp, .jpg or .svg extension, got "${path.basename(out)}"`);
  if (asked && asked !== byExt) throw new BezelError('E_USAGE', `Output format "${asked}" does not match the file name "${path.basename(out)}"`);
  return byExt;
}

export async function readRecipe(root: string, file: string): Promise<{ recipe: Recipe; base: string }> {
  const target = await resolveInput(root, file, 'Recipe');
  if ((await stat(target)).size > LIMITS.recipeBytes) throw new BezelError('E_LIMIT', 'Recipe is larger than 256 KB');
  let json: unknown;
  try {
    json = JSON.parse(await readFile(target, 'utf8'));
  } catch (cause) {
    throw new BezelError('E_SCHEMA', `Recipe is not valid JSON: ${file}`, { cause });
  }
  return { recipe: parseWith(recipeSchema, json, path.basename(file)) as Recipe, base: path.dirname(target) };
}

export async function render(options: RenderOptions): Promise<RenderResult> {
  const started = performance.now();
  const root = path.resolve(options.root ?? process.cwd());
  const base = options.base ?? root;
  const overwrite = options.overwrite ?? false;
  const catalog = options.catalog ?? (await Catalog.open());
  const recipe = parseWith(recipeSchema, options.recipe, 'Recipe') as Recipe;
  const format = formatFor(options.out, recipe.output.format);
  const target = await resolveOutput(root, options.out, overwrite);
  const recipeTarget = options.saveRecipe ? await resolveOutput(root, options.saveRecipe, overwrite) : undefined;
  if (recipeTarget && recipeTarget.toLowerCase() === target.toLowerCase()) throw new BezelError('E_USAGE', 'The picture and the recipe have the same file name');
  const replaced = overwrite ? await realpath(target).catch(() => undefined) : undefined;
  const preset = await catalog.preset(recipe.preset);
  if (recipe.renderer === 'live') throw new BezelError('E_UNSUPPORTED', 'This recipe asks for the live 3D renderer', { hint: 'Render it with the bezelcraft-live package.' });
  if (recipe.renderer && recipe.renderer !== preset.renderer) throw new BezelError('E_UNSUPPORTED', `Preset "${preset.id}" uses the ${preset.renderer} renderer, not ${recipe.renderer}`);

  const size = outputSize(recipe, preset);
  if (size.width > LIMITS.outputSide || size.height > LIMITS.outputSide || size.width * size.height > LIMITS.outputPixels) {
    throw new BezelError('E_LIMIT', `Output ${size.width}x${size.height} is too large`, { hint: `At most ${LIMITS.outputSide} px per side and ${LIMITS.outputPixels / 1e6} megapixels.` });
  }
  const devices = new Map<string, Device>();
  for (const ref of [...recipe.devices.map((d) => d.device), ...preset.slots.map((s) => s.device)]) if (ref) devices.set(ref, await catalog.device(ref));
  const uses = resolveUses(recipe, preset, (ref) => devices.get(ref)!);

  const warnings: string[] = [];
  const shots = new Map<string, Shot>();
  for (const use of uses) {
    if (!use.screen) {
      if (!options.allowBlank) {
        throw new BezelError('E_INPUT', `Slot "${use.slot}" (${use.device.id}) has no screenshot`, { hint: `Pass --screen ${use.slot}=<image>, or --blank to draw the screen switched off. "bezelcraft presets" lists scenes with other devices.` });
      }
      continue;
    }
    const file = await resolveInput(root, path.resolve(base, use.screen.src), `Screenshot for "${use.slot}"`);
    if (file === replaced) throw new BezelError('E_USAGE', `"${options.out}" is the screenshot itself; saving there would replace it`, { hint: 'Choose another output name.' });
    shots.set(use.slot, await loadShot(file, use.screen.src));
    for (const w of use.device.warnings) warnings.push(`${use.device.id}: ${w}`);
  }

  const opaque = (recipe.background ?? preset.background).type !== 'transparent';
  if (format === 'jpeg' && !opaque) throw new BezelError('E_USAGE', 'JPEG cannot store transparency', { hint: 'Use .png or .webp, or set a background.' });
  const defaults: TextDefaults = preset.text ?? { x: 0.5, y: 0.12, align: 'center', color: '#111113' };
  const label = (slot: string) => uses.find((u) => u.slot === slot)?.screen?.src ?? slot;
  const shotSize: Backend['shotSize'] = async (slot) => shots.get(slot);

  let data: Buffer;
  let screens: ScreenReport[];
  if (format === 'svg') {
    if (preset.renderer !== 'flat') throw new BezelError('E_UNSUPPORTED', `Preset "${preset.id}" is a photographic render and cannot be exported as SVG`, { hint: 'Use a flat preset, or export .png or .webp.' });
    const scene = buildFlatScene(recipe, preset, uses, size);
    const result = await sceneToSvg(scene, recipe.text, defaults, { shotSize, font, dataUri: async (slot) => `data:${shots.get(slot)!.mime};base64,${shots.get(slot)!.data.toString('base64')}` });
    data = Buffer.from(result.svg);
    screens = result.screens;
  } else {
    const plate = preset.renderer === 'studio' ? await catalog.plate(preset.plate) : undefined;
    const backend: Backend = {
      rasterize,
      shotSize,
      shot: (slot, fit, w, h, bg) => cutShot(shots.get(slot)!, label(slot), fit, w, h, bg),
      plate: async (file, w, h) => {
        const record = [...Object.values(plate!.beauty), plate!.mask].find((f) => f.file === file)!;
        return decodePlate(await catalog.plateFile(plate!.id, record), w, h);
      },
      font,
      checkpoint: () => {
        if (options.signal?.aborted) throw new BezelError('E_CANCELLED', 'Render cancelled');
      },
    };
    const scene = preset.renderer === 'studio' ? buildStudioScene(recipe, preset, plate!, uses, size) : buildFlatScene(recipe, preset, uses, size);
    if (scene.renderer === 'studio' && scene.place.w > plate!.width * 1.02) warnings.push(`Output is ${(scene.place.w / plate!.width).toFixed(2)}x the size this scene was rendered at (${plate!.width} px wide); hardware will look soft`);
    const result = await renderScene(scene, recipe.text, defaults, backend);
    backend.checkpoint!();
    data = await encodeImage(result.pixels, format, recipe.output.quality, opaque);
    screens = result.screens;
  }
  for (const s of screens) {
    if (s.cropped > 0.02) warnings.push(`${s.slot}: ${(s.cropped * 100).toFixed(0)}% of the screenshot is cropped (${s.source.width}x${s.source.height}); capture at the device ratio or use --fit contain`);
    if (s.scale > 1.15) warnings.push(`${s.slot}: the screenshot is enlarged ${s.scale.toFixed(2)}x and will look soft; capture at a higher device scale factor`);
  }

  if (options.signal?.aborted) throw new BezelError('E_CANCELLED', 'Render cancelled');
  await writeOutput(target, data, overwrite);
  const items = creditsFor(uses.map((u) => u.device));
  const required = items.some((c) => c.required);
  let creditFile: string | undefined;
  if (required) {
    creditFile = `${target}.credits.txt`;
    await writeOutput(creditFile, creditsText(items), true);
  }
  if (recipeTarget) await writeOutput(recipeTarget, `${JSON.stringify(await lockRecipe(recipe, preset, uses, size, base, path.dirname(recipeTarget)), null, 2)}\n`, overwrite);

  return {
    output: { path: display(root, target), ...size, format, bytes: data.length, sha256: sha256(data), transparent: !opaque },
    renderer: preset.renderer,
    preset: `${preset.id}@${preset.version}`,
    devices: uses.map((u) => ({ slot: u.slot, device: `${u.device.id}@${u.device.version}`, pose: u.pose, finish: u.finish, orientation: u.orientation })),
    screens,
    credits: { required, ...(creditFile ? { file: display(root, creditFile) } : {}), items },
    ...(recipeTarget ? { recipe: display(root, recipeTarget) } : {}),
    warnings,
    ms: Math.round(performance.now() - started),
  };
}

/** Spell out every default and pin every version, so the file renders the same later. */
async function lockRecipe(recipe: Recipe, preset: { id: string; version: string; renderer: 'flat' | 'studio' }, uses: Use[], size: { width: number; height: number }, base: string, to: string): Promise<Recipe> {
  const { version } = await packageInfo();
  const rel = (src: string) => path.relative(to, path.resolve(base, src)).split(path.sep).join('/');
  return {
    generator: `bezelcraft ${version}`,
    ...recipe,
    preset: `${preset.id}@${preset.version}`,
    renderer: preset.renderer,
    devices: uses.map((u) => ({
      slot: u.slot,
      device: `${u.device.id}@${u.device.version}`,
      pose: u.pose,
      finish: u.finish,
      orientation: u.orientation,
      ...(u.screen ? { screen: { ...u.screen, src: rel(u.screen.src) } } : {}),
    })),
    output: { ...recipe.output, ...size },
  };
}
