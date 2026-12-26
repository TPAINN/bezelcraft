import { homedir } from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { McpServer } from '@modelcontextprotocol/server';
import { BezelError, CATEGORIES, Catalog, checkJson, deviceCredits, deviceDetail, deviceSummary, fetchAsset, parseRatio, presetSummary, readRecipe, recipeCredits, recipeFromFlags, render, resolveInput, validateModel, type RenderResult } from 'bezelcraft';
import sharp from 'sharp';
import { z } from 'zod';

export interface ServerOptions {
  /** Project folder. Tools can only read and write inside it. */
  root: string;
  version: string;
  catalog?: Catalog;
  /** A render or download that takes longer is stopped (default 120 seconds). */
  timeoutMs?: number;
}

const INSTRUCTIONS = `Bezelcraft puts the user's screenshots into device mockups on this computer. Nothing is uploaded.
Typical flow: search_assets or list_presets, then render_mockup with a screenshot path inside the project. To get a screenshot at the right size, read the "capture" viewport from inspect_asset. Pass save_recipe so the user can render the same image again. Read "warnings" in every render result. Devices are original and unbranded; do not present them as a manufacturer's product.`;

const file = (what: string) => z.string().min(1).max(500).describe(`${what}, relative to the project folder`);
const READ = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export function createServer(options: ServerOptions): McpServer {
  const root = path.resolve(options.root);
  let opened: Promise<Catalog> | undefined;
  const catalog = () => (opened ??= options.catalog ? Promise.resolve(options.catalog) : Catalog.open());

  /** Some clients start servers in / or the home folder. That is far too much to give file access to. */
  const project = (): string => {
    if (root === path.parse(root).root || root === path.resolve(homedir())) throw new BezelError('E_PATH_SCOPE', 'No project folder is set, so files cannot be read or written', { hint: 'Start the server with --root <project folder> in the MCP client settings.' });
    return root;
  };

  /** Stops work when the client cancels, or when it has clearly gone wrong. */
  const limit = options.timeoutMs ?? 120_000;
  const timed = async <T>(client: AbortSignal, run: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const timer = AbortSignal.timeout(limit);
    try {
      return await run(AbortSignal.any([client, timer]));
    } catch (error) {
      if (timer.aborted && !client.aborted) throw new BezelError('E_TIMEOUT', `Stopped after ${limit / 1000} seconds; nothing was saved`, { hint: 'Try a smaller size, or start the server with a higher --timeout.', cause: error });
      throw error;
    }
  };

  const server = new McpServer({ name: 'bezelcraft', version: options.version }, { instructions: INSTRUCTIONS });

  type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
  /** Errors become tool results with a stable code and a next step, never a protocol failure or a stack trace. */
  const answer = async (run: () => Promise<{ data: object; extra?: Content[] }>) => {
    try {
      const { data, extra = [] } = await run();
      return { content: [{ type: 'text', text: JSON.stringify(data) } as Content, ...extra], structuredContent: data as Record<string, unknown> };
    } catch (error) {
      const e = error instanceof BezelError ? error : new BezelError('E_INTERNAL', error instanceof Error ? error.message : String(error));
      return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: e }) } as Content] };
    }
  };

  server.registerTool(
    'search_assets',
    {
      title: 'Find devices',
      description: 'Search the device registry. Returns compact entries; use inspect_asset for files, capture sizes and licence details.',
      annotations: READ,
      inputSchema: z.object({
        query: z.string().max(100).optional().describe('Words to match, such as "foldable", "round watch" or "iphone"'),
        category: z.enum(CATEGORIES).optional(),
        license: z.string().max(40).optional().describe('SPDX id or its start, such as CC0'),
        renderer: z.enum(['flat', 'studio', 'live']).optional(),
        orientation: z.enum(['portrait', 'landscape']).optional(),
        fidelity: z.enum(['generic', 'measured', 'approximate', 'licensed-exact']).optional(),
        aspect: z.string().max(20).optional().describe('Screen ratio such as 16:10, or a screenshot size such as 1170x2532'),
        pose: z.string().max(40).optional().describe('Such as open, half or tent'),
        format: z.enum(['svg', 'glb', 'webp']).optional(),
        max_bytes: z.int().positive().optional().describe('Largest acceptable file'),
        limit: z.int().min(1).max(50).default(10),
        offset: z.int().min(0).default(0),
      }),
    },
    ({ max_bytes, aspect, ...filter }) =>
      answer(async () => {
        const result = (await catalog()).list({ ...filter, maxBytes: max_bytes, aspect: aspect ? parseRatio(aspect) : undefined });
        return { data: { ...result, items: result.items.map(deviceSummary) } };
      }),
  );

  server.registerTool(
    'inspect_asset',
    {
      title: 'Show one device',
      description: 'Full details of one device: screens, the viewport to capture a page at, finishes, compatible presets, files with sizes and checksums, licence.',
      annotations: READ,
      inputSchema: z.object({ id: z.string().max(80).describe('Device id, such as phone-slim or phone-slim@1.0.0') }),
    },
    ({ id }) => answer(async () => ({ data: await deviceDetail(await catalog(), id) })),
  );

  server.registerTool(
    'list_presets',
    {
      title: 'List scenes',
      description: 'Scenes to render into, with their screen slots. "flat" scenes are vector 2D and take many devices; "studio" scenes are pre-rendered 3D with a fixed camera and fixed devices.',
      annotations: READ,
      inputSchema: z.object({ renderer: z.enum(['flat', 'studio']).optional() }),
    },
    ({ renderer }) => answer(async () => ({ data: { items: (await catalog()).registry.presets.filter((p) => !renderer || p.renderer === renderer).map(presetSummary) } })),
  );

  server.registerTool(
    'fetch_asset',
    {
      title: 'Save a device file',
      description: 'Copy one device file into the project: SVG frame, SVG screen mask, preview image or GLB model. Models may be downloaded from the configured asset host; every file is checked against its SHA-256.',
      annotations: { ...WRITE, openWorldHint: true },
      inputSchema: z.object({
        id: z.string().max(80),
        out_dir: file('Folder to save into'),
        format: z.enum(['svg', 'glb', 'webp']).default('svg'),
        mask: z.boolean().default(false).describe('Save the screen mask instead of the frame (svg only)'),
        lod: z.int().min(0).max(1).optional().describe('GLB detail: 0 full, 1 light (default 1)'),
        finish: z.string().max(40).optional(),
        pose: z.string().max(40).optional(),
        overwrite: z.boolean().default(false),
      }),
    },
    ({ id, out_dir, ...rest }, ctx) => answer(async () => ({ data: await timed(ctx.mcpReq.signal, async (signal) => fetchAsset(await catalog(), id, { root: project(), out: out_dir, ...rest, signal })) })),
  );

  const outputs = {
    out: file('Output image: .png, .webp, .jpg, or .svg for flat scenes'),
    overwrite: z.boolean().default(false).describe('Replace the image, and the recipe if one is saved, if they exist'),
    preview: z.boolean().default(false).describe('Also return a small JPEG so you can look at the result'),
  };
  const finish = async (result: RenderResult, preview: boolean): Promise<{ data: object; extra?: Content[] }> => {
    if (!preview) return { data: result };
    const image = await sharp(await readFile(path.join(project(), result.output.path)), { limitInputPixels: 80_000_000 })
      .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#808080' })
      .jpeg({ quality: 78 })
      .toBuffer();
    return { data: result, extra: [{ type: 'image', data: image.toString('base64'), mimeType: 'image/jpeg' }] };
  };

  server.registerTool(
    'render_mockup',
    {
      title: 'Render a mockup',
      description: 'Put one or more screenshots into a scene and save the image. Screenshots are never stretched: "cover" crops, "contain" pads, "exact" fails on a mismatch.',
      annotations: WRITE,
      inputSchema: z.object({
        screens: z
          .record(z.string().max(40), z.string().max(500))
          .describe('Slot id to screenshot path inside the project, such as {"device": "home.png"}. Slot ids come from list_presets; "main" always means the first slot'),
        preset: z.string().max(80).default('front'),
        device: z.string().max(80).optional().describe('Device for the main slot; the preset has a default'),
        finish: z.string().max(40).optional(),
        pose: z.string().max(40).optional().describe('For foldables and convertibles; see "poses" in search_assets. A pose listed under "only3d" needs a studio preset that has it'),
        orientation: z.enum(['portrait', 'landscape']).optional(),
        fit: z.enum(['cover', 'contain', 'exact']).optional(),
        focus: z.enum(['top', 'center', 'bottom', 'left', 'right']).optional().describe('Part kept when cropping (default top)'),
        background: z.string().max(60).optional().describe('transparent, #hex, "#from,#to,angle" or "studio:#center,#edge"'),
        shadow: z.number().min(0).max(1).optional(),
        glare: z.number().min(0).max(2).optional().describe('Screen reflections in studio scenes'),
        text: z.string().max(200).optional().describe('Headline'),
        size: z.string().max(20).optional().describe('1600x1200, 2x, 4k, og, github, square, portrait or story'),
        save_recipe: file('Where to save a recipe that renders this image again').optional(),
        ...outputs,
      }),
    },
    ({ screens, out, overwrite, preview, save_recipe, ...rest }, ctx) =>
      answer(async () => {
        const c = await catalog();
        const recipe = await recipeFromFlags(c, { ...rest, screens: Object.entries(screens).map(([slot, src]) => (slot === 'main' ? src : `${slot}=${src}`)) });
        return finish(await timed(ctx.mcpReq.signal, (signal) => render({ recipe, out, root: project(), overwrite, catalog: c, signal, ...(save_recipe ? { saveRecipe: save_recipe } : {}) })), preview);
      }),
  );

  server.registerTool(
    'render_recipe',
    {
      title: 'Render a saved recipe',
      description: 'Render a recipe file exactly as saved, with the same device and preset versions.',
      annotations: WRITE,
      inputSchema: z.object({ recipe: file('Recipe JSON'), ...outputs }),
    },
    ({ recipe: name, out, overwrite, preview }, ctx) =>
      answer(async () => {
        const { recipe, base } = await readRecipe(project(), name);
        const c = await catalog();
        return finish(await timed(ctx.mcpReq.signal, (signal) => render({ recipe, base, out, root: project(), overwrite, catalog: c, signal })), preview);
      }),
  );

  server.registerTool(
    'validate_asset',
    {
      title: 'Check a model, recipe, device or preset',
      description: 'Check a GLB with the Khronos validator plus screen mesh, UV and size rules, or check a recipe, device or preset JSON file against its schema and the registry.',
      annotations: READ,
      inputSchema: z.object({ path: file('A .glb model or a .json recipe, device or preset') }),
    },
    ({ path: name }) =>
      answer(async () => {
        if (!name.toLowerCase().endsWith('.json')) return { data: { kind: 'model', ...(await validateModel(await resolveInput(project(), name, 'Model'))) } };
        return { data: await checkJson(await catalog(), project(), name) };
      }),
  );

  server.registerTool(
    'get_credits',
    {
      title: 'Licences and credits',
      description: 'Licence and required credit for a recipe or for devices. Ready to paste into a credits page.',
      annotations: READ,
      inputSchema: z.object({ recipe: file('Recipe JSON').optional(), devices: z.array(z.string().max(80)).max(20).optional() }),
    },
    ({ recipe, devices }) =>
      answer(async () => {
        if (!recipe === !devices?.length) throw new BezelError('E_USAGE', 'Give either recipe or devices');
        const c = await catalog();
        return { data: recipe ? await recipeCredits(c, (await readRecipe(project(), recipe)).recipe) : await deviceCredits(c, devices!) };
      }),
  );

  return server;
}
