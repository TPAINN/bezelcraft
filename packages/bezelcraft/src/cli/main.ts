#!/usr/bin/env node
import path from 'node:path';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import { BezelError, CATEGORIES, EXIT } from '../core/index.ts';
import { renderBatch } from '../node/batch.ts';
import { Catalog, packageInfo, page, parseRatio } from '../node/catalog.ts';
import { doctor } from '../node/doctor.ts';
import { fetchAsset } from '../node/fetch.ts';
import { checkJson } from '../node/check.ts';
import { validateModel } from '../node/model.ts';
import { resolveInput } from '../node/paths.ts';
import { readRecipe, render } from '../node/render.ts';
import { recipeFromFlags } from '../node/simple.ts';
import { deviceCredits, deviceDetail, deviceSummary, presetSummary, recipeCredits } from '../node/views.ts';

type Options = NonNullable<ParseArgsConfig['options']>;
type Values = Record<string, string | boolean | string[] | undefined>;
interface Command {
  summary: string;
  usage: string;
  options: Options;
  help: [string, string][];
  positionals?: number;
  run(values: Values, positionals: string[], io: Io): Promise<{ json: unknown; text: string; ok?: boolean }>;
}
interface Io {
  root: string;
  signal: AbortSignal;
}

const str = (v: Values, k: string) => v[k] as string | undefined;
const num = (v: Values, k: string): number | undefined => {
  const raw = str(v, k);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new BezelError('E_USAGE', `--${k} needs a number, got "${raw}"`);
  return n;
};
function bytes(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const m = /^(\d+(?:\.\d+)?)\s*(b|kb|mb)?$/i.exec(value);
  if (!m) throw new BezelError('E_USAGE', `Not a file size: "${value}"`, { hint: 'Use a size such as 500KB or 1MB.' });
  return Math.round(Number(m[1]) * { b: 1, kb: 1024, mb: 1048576 }[(m[2] ?? 'b').toLowerCase() as 'b' | 'kb' | 'mb']);
}
const oneOf = <T extends string>(v: Values, k: string, allowed: readonly T[]): T | undefined => {
  const raw = str(v, k);
  if (raw === undefined) return undefined;
  if (!allowed.includes(raw as T)) throw new BezelError('E_USAGE', `--${k} must be one of ${allowed.join(', ')}; got "${raw}"`);
  return raw as T;
};
/** The options that `render` and `batch` share. */
const look = (v: Values) => ({
  preset: str(v, 'preset'),
  finish: str(v, 'finish'),
  pose: str(v, 'pose'),
  orientation: oneOf(v, 'orientation', ['portrait', 'landscape']),
  fit: oneOf(v, 'fit', ['cover', 'contain', 'exact']),
  focus: oneOf(v, 'focus', ['top', 'center', 'bottom', 'left', 'right']),
  background: str(v, 'bg'),
  shadow: num(v, 'shadow'),
  glare: num(v, 'glare'),
  text: str(v, 'text'),
  size: str(v, 'size'),
  quality: num(v, 'quality'),
});
/** Accept absolute paths on the command line, as long as they are inside the project. */
const relative = (root: string, p: string) => (path.isAbsolute(p) ? path.relative(root, p) || p : p);
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
function table(rows: string[][]): string {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? '').length)));
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(widths[i]! + 2))).join('').trimEnd()).join('\n');
}
/** What a preset takes and the exact command that fills it. */
function describePreset(p: ReturnType<typeof presetSummary>): string {
  const takes = p.slots.map((x) => [`  ${x.id}`, [x.accepts ? `any ${x.accepts.join(', ')}` : p.renderer === 'flat' ? 'any device' : x.device, x.pose, x.orientation, x.optional ? 'optional' : ''].filter(Boolean).join(', ')]);
  return [`${p.id}  ${p.renderer}  ${p.size}`, p.summary, '', 'Screens:', table(takes), '', `bezelcraft render --preset ${p.id} ${p.slots.filter((x) => !x.optional).map((x) => `--screen ${x.id}=${x.id}.png`).join(' ')} --out mockup.png`].join('\n');
}
const s = { type: 'string' } as const;
const b = { type: 'boolean' } as const;

const commands: Record<string, Command> = {
  render: {
    summary: 'Put screenshots into devices and save an image',
    usage: 'bezelcraft render --screen <image> [--device <id>] [--preset <id>] --out <file>\n       bezelcraft render --recipe <recipe.json> --out <file>',
    options: { preset: s, device: s, screen: { type: 'string', multiple: true }, finish: s, pose: s, orientation: s, fit: s, focus: s, bg: s, shadow: s, glare: s, text: s, size: s, quality: s, recipe: s, 'save-recipe': s, out: s, overwrite: b, blank: b },
    help: [
      ['--screen <image>', 'Screenshot (PNG, JPEG, WebP). For several screens: --screen phone=a.png --screen laptop=b.png'],
      ['--device <id>', 'Device to use; see `bezelcraft list`'],
      ['--preset <id>', 'Scene to use; see `bezelcraft presets` (default: front)'],
      ['--out <file>', '.png, .webp, .jpg, or .svg for flat scenes'],
      ['--finish, --pose, --orientation', 'Device options; see `bezelcraft inspect <id>`'],
      ['--fit cover|contain|exact', 'cover crops, contain pads, exact fails on a mismatch. Never stretches (default: cover)'],
      ['--focus top|center|bottom|left|right', 'Which part survives a crop (default: top)'],
      ['--bg <value>', 'transparent, #hex, #from,#to[,angle] or studio:#center,#edge'],
      ['--size <value>', '1600x1200, 1600, x1200, 2x, 4k, og, github, square, portrait, story'],
      ['--shadow 0..1, --glare 0..2', 'Shadow strength (flat) and screen reflections (studio)'],
      ['--text <headline>', 'Headline drawn with a bundled font; \\n starts a new line'],
      ['--recipe <file>', 'Render a saved recipe exactly'],
      ['--save-recipe <file>', 'Save this render as a recipe with pinned versions'],
      ['--overwrite', 'Replace the output and the saved recipe if they exist'],
      ['--blank', 'Allow screens without a screenshot'],
    ],
    async run(v, _p, io) {
      const out = str(v, 'out');
      if (!out) throw new BezelError('E_USAGE', 'Give an output file with --out');
      const catalog = await Catalog.open();
      const file = str(v, 'recipe');
      const mixed = ['preset', 'device', 'screen', 'finish', 'pose', 'orientation', 'fit', 'focus', 'bg', 'shadow', 'glare', 'text', 'size', 'quality'].filter((k) => v[k] !== undefined);
      if (file && mixed.length) throw new BezelError('E_USAGE', `--recipe already describes the whole render; remove ${mixed.map((k) => `--${k}`).join(', ')}`, { hint: 'Edit the recipe file instead.' });
      const loaded = file ? await readRecipe(io.root, file) : undefined;
      const recipe =
        loaded?.recipe ??
        (await recipeFromFlags(catalog, {
          device: str(v, 'device'),
          screens: ((v.screen as string[] | undefined) ?? []).map((x) => {
            const eq = /^[a-z0-9-]+=/.exec(x);
            return eq ? eq[0] + relative(io.root, x.slice(eq[0].length)) : relative(io.root, x);
          }),
          ...look(v),
        }));
      const save = str(v, 'save-recipe');
      const result = await render({ recipe, out, root: io.root, ...(loaded ? { base: loaded.base } : {}), overwrite: Boolean(v.overwrite), allowBlank: Boolean(v.blank), ...(save ? { saveRecipe: save } : {}), catalog, signal: io.signal });
      const text = [
        `${result.output.path}  ${result.output.width}x${result.output.height}  ${kb(result.output.bytes)}  ${result.output.transparent ? 'transparent background  ' : ''}${result.ms} ms`,
        ...(result.recipe ? [`Recipe: ${result.recipe}`] : []),
        ...(result.credits.required ? [`Credit required: see ${result.credits.file}`] : []),
        ...result.warnings.map((w) => `Note: ${w}`),
      ].join('\n');
      return { json: result, text };
    },
  },
  batch: {
    summary: 'Render a folder of screenshots, one picture each',
    usage: 'bezelcraft batch --screens <folder> --out-dir <folder> [--device <id>]...',
    options: { screens: s, 'out-dir': s, device: { type: 'string', multiple: true }, preset: s, finish: s, pose: s, orientation: s, fit: s, focus: s, bg: s, shadow: s, glare: s, text: s, size: s, quality: s, format: s, overwrite: b },
    help: [
      ['--screens <folder>', 'Folder with PNG, JPEG or WebP screenshots; subfolders are not read'],
      ['--out-dir <folder>', 'Where the pictures go. They keep the screenshot’s name'],
      ['--device <id>', 'Repeat it to render every screenshot on several devices'],
      ['--format png|webp|jpg|svg', 'File type (default: png)'],
      ['--preset <id>', 'A scene with one screen (default: front)'],
      ['--fit, --focus, --bg, --size, …', 'The look options of `render`'],
      ['--overwrite', 'Replace pictures that exist'],
    ],
    async run(v, _p, io) {
      const screens = str(v, 'screens');
      const outDir = str(v, 'out-dir');
      if (!screens || !outDir) throw new BezelError('E_USAGE', 'Give --screens <folder> and --out-dir <folder>');
      const result = await renderBatch({
        root: io.root, catalog: await Catalog.open(), screens: relative(io.root, screens), outDir: relative(io.root, outDir), devices: (v.device as string[] | undefined) ?? [],
        ...look(v), format: oneOf(v, 'format', ['png', 'webp', 'jpg', 'svg']), overwrite: Boolean(v.overwrite), signal: io.signal,
        onItem: (item, done, total) => void (process.stderr.isTTY && process.stderr.write(`${done}/${total} ${item.path}\n`)),
      });
      const text = [
        ...result.items.map((i) => (i.ok ? `${i.path}  ${i.width}x${i.height}  ${kb(i.bytes)}${i.warnings.map((w) => `\n  Note: ${w}`).join('')}` : `${i.path}  not made, ${i.error.code}: ${i.error.message}`)),
        `${result.made} made${result.failed ? `, ${result.failed} failed` : ''}`,
      ].join('\n');
      return { json: result, text, ok: result.failed === 0 };
    },
  },
  list: {
    summary: 'Find devices',
    usage: 'bezelcraft list [words] [--category phone] [--license CC0] [--max-size 1MB]\n       bezelcraft search [words]',
    options: { category: s, license: s, renderer: s, orientation: s, fidelity: s, format: s, 'max-size': s, aspect: s, pose: s, offset: s, limit: s },
    positionals: 8,
    help: [
      ['--category <name>', CATEGORIES.join(', ')],
      ['--renderer flat|studio|live', 'Only devices this renderer supports'],
      ['--format svg|glb', 'Only devices with this kind of file'],
      ['--max-size <size>', 'Largest acceptable file, such as 300KB'],
      ['--aspect <w:h>', 'Screen ratio, such as 16:10, or the size of your screenshot, such as 1170x2532'],
      ['--pose <id>', 'Only devices with this pose, such as open, half or tent'],
      ['--license, --orientation, --fidelity', 'Further filters'],
      ['--limit <n>, --offset <n>', 'Paging (default 20)'],
    ],
    async run(v, positionals) {
      const catalog = await Catalog.open();
      const aspect = str(v, 'aspect');
      const result = catalog.list({
        query: positionals.join(' '),
        category: oneOf(v, 'category', CATEGORIES),
        license: str(v, 'license'),
        renderer: oneOf(v, 'renderer', ['flat', 'studio', 'live']),
        orientation: oneOf(v, 'orientation', ['portrait', 'landscape']),
        fidelity: oneOf(v, 'fidelity', ['generic', 'measured', 'approximate', 'licensed-exact']),
        format: oneOf(v, 'format', ['svg', 'glb', 'webp']),
        maxBytes: bytes(str(v, 'max-size')),
        aspect: aspect ? parseRatio(aspect) : undefined,
        pose: str(v, 'pose'),
        offset: num(v, 'offset'),
        limit: num(v, 'limit'),
      });
      const items = result.items.map(deviceSummary);
      const text = items.length
        ? table([['ID', 'SCREEN', 'RENDERERS', 'LICENCE', 'NAME'], ...items.map((i) => [i.id, i.screens.join(' + '), i.renderers.join(' '), i.license, i.name])]) + (result.next ? `\n\n${result.total} in total. More: --offset ${result.next}` : '') + (result.note ? `\n\n${result.note}` : '')
        : 'No device matches. Try fewer filters.';
      return { json: { ...result, items }, text };
    },
  },
  presets: {
    summary: 'List scenes and the screens each one takes',
    usage: 'bezelcraft presets [id]',
    options: { renderer: s },
    positionals: 1,
    help: [['--renderer flat|studio', 'flat is vector 2D; studio is a pre-rendered 3D scene']],
    async run(v, [id]) {
      const catalog = await Catalog.open();
      if (id) {
        const preset = await catalog.preset(id);
        return { json: preset, text: describePreset(presetSummary(catalog.registry.presets.find((p) => p.id === preset.id)!)) };
      }
      const renderer = oneOf(v, 'renderer', ['flat', 'studio']);
      const items = catalog.registry.presets
        .filter((p) => !renderer || p.renderer === renderer)
        .map(presetSummary);
      return { json: page(items, 0, 100), text: table([['ID', 'RENDERER', 'SLOTS', 'SUMMARY'], ...items.map((p) => [p.id, p.renderer, p.slots.map((x) => x.id).join(', '), p.summary])]) };
    },
  },
  inspect: {
    summary: 'Show one device or scene: screens, capture size, files, licence',
    usage: 'bezelcraft inspect <device or preset>\n       bezelcraft describe <device or preset>',
    options: {},
    positionals: 1,
    help: [],
    async run(_v, [id]) {
      if (!id) throw new BezelError('E_USAGE', 'Name a device, for example: bezelcraft inspect phone-slim');
      const catalog = await Catalog.open();
      const known = catalog.registry.devices.some((d) => d.id === id.split('@')[0]);
      const scene = known ? undefined : catalog.registry.presets.find((p) => p.id === id.split('@')[0]);
      if (scene) return { json: await catalog.preset(id), text: describePreset(presetSummary(scene)) };
      const json = await deviceDetail(catalog, id);
      const turns = json.orientations.length > 1;
      const caps = json.poses.flatMap((p) => p.screens.filter((x) => x.capture).map((x) => `  ${p.id}/${x.id}: ${x.capture!.viewport.width}x${x.capture!.viewport.height} at ${x.capture!.deviceScaleFactor}x`));
      const text = [
        `${json.name} (${json.id}@${json.version})  ${json.license}  ${json.fidelity}`,
        json.summary,
        '',
        `Finishes:  ${json.finishes.join(', ')}`,
        `Renderers: ${json.renderers.join(', ')}`,
        `Presets:   ${json.presets.join(', ')}`,
        ...(json.poses.length > 1 ? [`Poses:     ${json.poses.map((p) => p.id + (p.only3d ? ' (3D scenes and live only)' : '')).join(', ')}`] : []),
        ...(caps.length ? [`Capture your page at${turns ? ' (width and height swap with --orientation landscape)' : ''}:`, ...caps] : []),
        'Files:',
        ...json.files.map((f) => `  ${path.posix.basename(f.path).padEnd(30)} ${kb(f.bytes).padStart(8)}${f.triangles ? `  ${f.triangles} triangles` : ''}`),
      ].join('\n');
      return { json, text };
    },
  },
  fetch: {
    summary: 'Save a frame, mask or 3D model into your project',
    usage: 'bezelcraft fetch <device> --out <folder> [--format svg|glb] [--lod 1]',
    options: { out: s, format: s, mask: b, lod: s, finish: s, pose: s, registry: s, overwrite: b },
    positionals: 1,
    help: [
      ['--out <folder>', 'Folder inside your project'],
      ['--format svg|glb|webp', 'Vector frame, 3D model or preview (default: svg)'],
      ['--mask', 'Save the screen mask instead of the frame'],
      ['--lod <n>', '3D detail: 0 is full, 1 is light (default: 1)'],
      ['--finish, --pose', 'Which variant'],
      ['--registry <url>', 'Asset host for files that are not bundled'],
      ['--overwrite', 'Replace an existing file'],
    ],
    async run(v, [id], io) {
      const out = str(v, 'out');
      if (!id || !out) throw new BezelError('E_USAGE', 'Name a device and a folder, for example: bezelcraft fetch phone-slim --out ./assets');
      const result = await fetchAsset(await Catalog.open(), id, { root: io.root, out, format: oneOf(v, 'format', ['svg', 'glb', 'webp']), mask: Boolean(v.mask), lod: num(v, 'lod'), finish: str(v, 'finish'), pose: str(v, 'pose'), registry: str(v, 'registry'), overwrite: Boolean(v.overwrite), signal: io.signal });
      return { json: result, text: `${result.file.path}  ${kb(result.file.bytes)}  ${result.license}  sha256 ${result.file.sha256.slice(0, 12)}…` };
    },
  },
  validate: {
    summary: 'Check a 3D model, recipe, device or preset file',
    usage: 'bezelcraft validate <file.glb | file.json>',
    options: {},
    positionals: 1,
    help: [],
    async run(_v, [file], io) {
      if (!file) throw new BezelError('E_USAGE', 'Name a .glb or .json file');
      if (file.toLowerCase().endsWith('.json')) {
        const { text, ...json } = await checkJson(await Catalog.open(), io.root, file);
        return { json, text: [text, ...json.warnings.map((w) => `warning: ${w}`)].join('\n') };
      }
      const report = await validateModel(await resolveInput(io.root, file, 'Model'));
      const text = [
        `${report.ok ? 'Valid' : 'Invalid'}: ${report.triangles} triangles, ${report.materials} materials, ${kb(report.bytes)}`,
        ...report.screens.map((x) => `Screen: ${x.node} / ${x.material} (UV ${x.uv})`),
        ...report.problems.map((p) => `${p.severity}: ${p.code} ${p.message}`),
      ].join('\n');
      return { json: { kind: 'model', ...report }, text, ok: report.ok };
    },
  },
  credits: {
    summary: 'Show the licence and credit for each asset in a recipe or device',
    usage: 'bezelcraft credits --recipe <file> | bezelcraft credits <device>',
    options: { recipe: s },
    positionals: 8,
    help: [],
    async run(v, ids, io) {
      const catalog = await Catalog.open();
      const file = str(v, 'recipe');
      if (!file && !ids.length) throw new BezelError('E_USAGE', 'Give --recipe <file> or one or more device ids');
      const { text, ...json } = file ? await recipeCredits(catalog, (await readRecipe(io.root, file)).recipe) : await deviceCredits(catalog, ids);
      return { json, text: `${json.items.map((c) => `${c.asset}  ${c.license}  ${c.author}`).join('\n')}\n\n${text.trimEnd()}` };
    },
  },
  capture: {
    summary: 'Screenshot a local page at a device viewport (needs bezelcraft-live)',
    usage: 'bezelcraft capture --url http://localhost:3000 --device phone-slim --out <file.png>',
    options: { url: s, device: s, pose: s, orientation: s, out: s, wait: s, 'color-scheme': s, 'allow-origin': { type: 'string', multiple: true }, overwrite: b },
    help: [
      ['--url <url>', 'http(s) page. Only this computer unless --allow-origin names the site'],
      ['--device <id>', 'Use this device’s capture size'],
      ['--pose, --orientation', 'For foldables, or for a phone or tablet on its side'],
      ['--color-scheme light|dark', 'Ask the page for this theme'],
      ['--wait <ms>', 'Extra time after load, up to 10000'],
      ['--allow-origin <origin>', 'Permit one non-local site, such as https://example.com'],
      ['--overwrite', 'Replace an existing file'],
    ],
    async run(v, _p, io) {
      const url = str(v, 'url');
      const out = str(v, 'out');
      if (!url || !out) throw new BezelError('E_USAGE', 'Give --url and --out');
      const live = await loadLive();
      const catalog = await Catalog.open();
      const result = await live.capture({ url, out, root: io.root, device: await catalog.device(str(v, 'device') ?? 'phone-slim'), pose: str(v, 'pose'), orientation: oneOf(v, 'orientation', ['portrait', 'landscape']), wait: num(v, 'wait'), colorScheme: oneOf(v, 'color-scheme', ['light', 'dark']), allowOrigins: (v['allow-origin'] as string[] | undefined) ?? [], overwrite: Boolean(v.overwrite), signal: io.signal });
      return { json: result, text: `${result.path}  ${result.width}x${result.height}${result.blocked.length ? `\nNote: refused requests to ${result.blocked.join(', ')}. Allow a site with --allow-origin.` : ''}` };
    },
  },
  live: {
    summary: 'Render a device from any angle with WebGL (needs bezelcraft-live)',
    usage: 'bezelcraft live --device phone-slim --screen <image> --yaw -30 --pitch 12 --out <file.png>',
    options: { device: s, screen: s, finish: s, pose: s, orientation: s, yaw: s, pitch: s, roll: s, focal: s, fill: s, fit: s, focus: s, bg: s, size: s, lod: s, out: s, overwrite: b },
    help: [
      ['--yaw, --pitch, --roll <degrees>', 'Camera angle around the device'],
      ['--focal <mm>', 'Lens length; higher is flatter (default 85)'],
      ['--fill 0.1..1.5', 'How much of the image the device fills (default 0.8)'],
      ['--lod 0|1', 'Model detail (default 0)'],
      ['--orientation landscape', 'Turn a phone or tablet on its side'],
      ['--bg, --size, --finish, --pose, --fit, --focus', 'As in `render`'],
      ['--overwrite', 'Replace an existing file'],
    ],
    async run(v, _p, io) {
      const out = str(v, 'out');
      const screen = str(v, 'screen');
      if (!out || !screen) throw new BezelError('E_USAGE', 'Give --screen and --out');
      const live = await loadLive();
      const result = await live.renderLive({
        catalog: await Catalog.open(), root: io.root, out, device: str(v, 'device') ?? 'phone-slim', screen: relative(io.root, screen), finish: str(v, 'finish'), pose: str(v, 'pose'), orientation: oneOf(v, 'orientation', ['portrait', 'landscape']),
        camera: Object.fromEntries([['yaw', num(v, 'yaw')], ['pitch', num(v, 'pitch')], ['roll', num(v, 'roll')], ['focalLength', num(v, 'focal')], ['fill', num(v, 'fill')]].filter(([, x]) => x !== undefined)),
        fit: oneOf(v, 'fit', ['cover', 'contain', 'exact']), focus: oneOf(v, 'focus', ['top', 'center', 'bottom', 'left', 'right']), background: str(v, 'bg'), size: str(v, 'size'), lod: num(v, 'lod'), overwrite: Boolean(v.overwrite), signal: io.signal,
      });
      return { json: result, text: `${result.output.path}  ${result.output.width}x${result.output.height}  ${kb(result.output.bytes)}  ${result.ms} ms  (${result.gpu})` };
    },
  },
  doctor: {
    summary: 'Check the installation by rendering test images',
    usage: 'bezelcraft doctor',
    options: {},
    help: [],
    async run() {
      const report = await doctor();
      return { json: report, ok: report.ok, text: `bezelcraft ${report.version} on ${report.platform}\n${report.checks.map((c) => `${c.ok ? 'ok  ' : c.optional ? '--  ' : 'FAIL'} ${c.name}: ${c.detail}`).join('\n')}` };
    },
  },
};

interface Live {
  capture(options: object): Promise<{ path: string; width: number; height: number; blocked: string[] }>;
  renderLive(options: object): Promise<{ output: { path: string; width: number; height: number; bytes: number }; ms: number; gpu: string }>;
}
async function loadLive(): Promise<Live> {
  try {
    return (await import('bezelcraft-live' as string)) as Live;
  } catch (cause) {
    // Only a missing package gets install advice; a broken one should say what broke.
    if ((cause as NodeJS.ErrnoException).code !== 'ERR_MODULE_NOT_FOUND' || !/'bezelcraft-live'/.test((cause as Error).message)) throw cause;
    throw new BezelError('E_MISSING_OPTIONAL', 'This command needs the optional 3D package', { hint: 'npm install bezelcraft-live   It uses Chrome or Edge if you have either.', cause });
  }
}

/** `--yaw -25` is natural to type, but parseArgs reads the dash as another option. */
function joinNegative(args: string[], options: Options): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const [arg, next] = [args[i]!, args[i + 1]];
    if (arg.startsWith('--') && options[arg.slice(2)]?.type === 'string' && next !== undefined && /^-\.?\d/.test(next)) {
      out.push(`${arg}=${next}`);
      i++;
    } else out.push(arg);
  }
  return out;
}

const GLOBAL: Options = { json: b, root: s, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } };

function overview(): string {
  return `bezelcraft: device mockups from your screenshots, rendered on this computer.

Usage: bezelcraft <command> [options]

${table(Object.entries(commands).map(([k, c]) => [`  ${k}`, c.summary]))}

Options for every command:
  --json         Machine-readable result on stdout
  --root <dir>   Project folder that files must stay inside (default: current folder)
  --help         Help for a command

Start here:
  bezelcraft render --screen home.png --device phone-slim --out mockup.png`;
}

async function main(argv: string[]): Promise<number> {
  const name = argv[0];
  const json = argv.includes('--json');
  const fail = (error: unknown): number => {
    const e = error instanceof BezelError ? error : new BezelError('E_INTERNAL', error instanceof Error ? error.message : String(error), { cause: error });
    if (json) process.stdout.write(`${JSON.stringify({ ok: false, error: e })}\n`);
    process.stderr.write(`Error ${e.code}: ${e.message}\n${e.hint ? `${e.hint}\n` : ''}`);
    if (e.code === 'E_INTERNAL' && process.env.BEZELCRAFT_DEBUG && error instanceof Error) process.stderr.write(`${error.stack}\n`);
    return EXIT[e.code];
  };
  if (name === '--version' || name === '-v') {
    process.stdout.write(`${(await packageInfo()).version}\n`);
    return 0;
  }
  if (!name || name === '--help' || name === '-h' || name === 'help') {
    process.stdout.write(`${overview()}\n`);
    return name ? 0 : EXIT.E_USAGE;
  }
  const command = Object.hasOwn(commands, name) ? commands[name] : ({ describe: commands.inspect, search: commands.list } as Record<string, Command | undefined>)[name];
  if (!command) return fail(new BezelError('E_USAGE', `Unknown command "${name}"`, { hint: `Commands: ${Object.keys(commands).join(', ')}` }));

  const abort = new AbortController();
  const stop = () => abort.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    let parsed;
    try {
      parsed = parseArgs({ args: joinNegative(argv.slice(1), command.options), options: { ...command.options, ...GLOBAL }, allowPositionals: true, strict: true });
    } catch (error) {
      throw new BezelError('E_USAGE', (error as Error).message.split('. ')[0]!, { hint: `See \`bezelcraft ${name} --help\`.` });
    }
    const values = parsed.values as Values;
    if (values.help) {
      process.stdout.write(`${command.summary}\n\nUsage: ${command.usage}\n${command.help.length ? `\n${table(command.help.map(([k, t]) => [`  ${k}`, t]))}\n` : ''}`);
      return 0;
    }
    if (parsed.positionals.length > (command.positionals ?? 0)) throw new BezelError('E_USAGE', `Unexpected argument "${parsed.positionals[command.positionals ?? 0]}"`, { hint: `Usage: ${command.usage}` });
    const root = path.resolve((values.root as string | undefined) ?? process.cwd());
    const result = await command.run(values, parsed.positionals, { root, signal: abort.signal });
    const ok = result.ok ?? true;
    process.stdout.write(json ? `${JSON.stringify({ ok, ...(result.json as object) })}\n` : `${result.text}\n`);
    return ok ? 0 : EXIT.E_VALIDATION;
  } catch (error) {
    return fail(error);
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

process.exitCode = await main(process.argv.slice(2));
