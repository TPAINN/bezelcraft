import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BezelError, blend, cameraSchema, checkOrientation, createCanvas, cutShot, display, encodeImage, fillBackground, fitScreenshot, formatFor, LIMITS, loadShot, parseBackground, parseSize, parseWith,
  resolveFinish, resolveInput, resolveOutput, resolvePose, sha256, toPixels, writeOutput, type Background, type Camera, type Catalog, type Fit, type Focus, type Format, type Orientation,
} from 'bezelcraft';
import sharp from 'sharp';
import { launch } from './browser.ts';

export interface LiveOptions {
  catalog: Catalog;
  root?: string;
  out: string;
  device: string;
  screen: string;
  pose?: string | undefined;
  /** Turn a phone or tablet on its side. */
  orientation?: Orientation | undefined;
  finish?: string | undefined;
  camera?: Partial<Camera>;
  fit?: Fit | undefined;
  focus?: Focus | undefined;
  /** Same syntax as the CLI: transparent, #hex, #from,#to or studio:#center,#edge. */
  background?: string | undefined;
  size?: string | undefined;
  /** 0 is full detail, 1 is light. */
  lod?: number | undefined;
  glare?: number;
  shadow?: number;
  quality?: number;
  overwrite?: boolean;
  signal?: AbortSignal | undefined;
}
export interface LiveResult {
  output: { path: string; width: number; height: number; format: Format; bytes: number; sha256: string };
  device: string;
  camera: Camera;
  gpu: string;
  warnings: string[];
  ms: number;
}

const here = path.dirname(fileURLToPath(import.meta.url));
/** The package folder, found through its public entry point `three/build/three.module.js`. */
const three = path.dirname(path.dirname(fileURLToPath(import.meta.resolve('three'))));
/** Not a real address: every request is answered from memory or refused. */
const ORIGIN = 'http://bezelcraft.invalid';
const HTML = `<!doctype html><meta charset="utf-8"><script type="importmap">{"imports":{"three":"${ORIGIN}/three/build/three.module.js","three/addons/":"${ORIGIN}/three/examples/jsm/"}}</script><script type="module" src="/live/page.js"></script>`;

async function script(url: string): Promise<string | undefined> {
  const inside = (base: string, rel: string) => {
    const file = path.resolve(base, rel);
    return file.startsWith(base + path.sep) ? file : undefined;
  };
  if (url.startsWith('/three/')) {
    const file = inside(three, url.slice(7));
    return file ? readFile(file, 'utf8') : undefined;
  }
  if (!url.startsWith('/live/')) return undefined;
  const name = url.slice(6).replace(/\.(js|ts)$/, '');
  if (!/^[a-z]+$/.test(name)) return undefined;
  // Built package: plain JavaScript. Repository checkout: strip the types.
  return readFile(path.join(here, `${name}.js`), 'utf8').catch(async () => stripTypeScriptTypes(await readFile(path.join(here, `${name}.ts`), 'utf8')));
}

export async function renderLive(options: LiveOptions): Promise<LiveResult> {
  const started = performance.now();
  const root = path.resolve(options.root ?? process.cwd());
  const { catalog } = options;
  const device = await catalog.device(options.device);
  const pose = resolvePose(device, options.pose);
  const finish = resolveFinish(device, options.finish);
  const turned = checkOrientation(device, pose, options.orientation);
  const entry = catalog.entry(options.device);
  if (!entry.renderers.includes('live')) throw new BezelError('E_UNSUPPORTED', `${device.id} has no 3D model`, { hint: 'Use `bezelcraft render`, or pick a device from `bezelcraft list --renderer live`.' });
  const format = formatFor(options.out);
  if (format === 'svg') throw new BezelError('E_UNSUPPORTED', 'A 3D render cannot be saved as SVG', { hint: 'Use .png, .webp or .jpg.' });
  const target = await resolveOutput(root, options.out, options.overwrite ?? false);
  const { width = 1600, height = Math.round((options.size ? (parseSize(options.size, { width: 1600, height: 1200 }).width ?? 1600) : 1600) * 0.75) } = options.size ? parseSize(options.size, { width: 1600, height: 1200 }) : {};
  if (Math.max(width, height) > LIMITS.outputSide || width * height > LIMITS.outputPixels) throw new BezelError('E_LIMIT', `Output ${width}x${height} is too large`);
  const background: Background = options.background ? parseBackground(options.background) : { type: 'studio', center: '#f4f4f2', edge: '#d3d3d0', x: 0.5, y: 0.4, spread: 0.9 };
  if (format === 'jpeg' && background.type === 'transparent') throw new BezelError('E_USAGE', 'JPEG cannot store transparency', { hint: 'Use .png or .webp, or set a background.' });
  const camera = parseWith(cameraSchema, options.camera ?? {}, 'Camera') as Camera;

  const many = device.poses.length > 1;
  const model = catalog.file(entry, { role: 'model', lod: options.lod ?? 0, ...(many ? { pose: pose.id } : {}) });
  const glb = await readFile(path.join(catalog.root, model.path)).catch(() => {
    throw new BezelError('E_NOT_FOUND', `The 3D model for ${device.id} is not in this install`, { hint: `Models are not bundled in the npm package. Fetch it from the asset host, or run from a clone of the repository.` });
  });
  if (sha256(glb) !== model.sha256) throw new BezelError('E_INTEGRITY', `${model.path} does not match its recorded checksum`);

  const screen = pose.screens[0]!;
  const shot = await loadShot(await resolveInput(root, options.screen, 'Screenshot'), options.screen);
  const aspect = turned ? screen.rect.h / screen.rect.w : screen.rect.w / screen.rect.h;
  const fit = fitScreenshot(shot.width, shot.height, aspect, options.fit ?? 'cover', options.focus ?? 'top');
  // Shrink large screenshots with a good filter first; the GPU only does the last step.
  const long = Math.min(4096, Math.max(fit.crop.w, fit.crop.h), Math.max(width, height) * 2);
  const [tw, th] = aspect >= 1 ? [long, long / aspect] : [long * aspect, long];
  const cut = await cutShot(shot, options.screen, fit, Math.round(tw), Math.round(th), '#000000');
  // The model's screen is upright, so a sideways screenshot turns with the device.
  const shotPng = await sharp(cut.data, { raw: { width: cut.width, height: cut.height, channels: 4 } }).rotate(turned ? 90 : 0).removeAlpha().png({ compressionLevel: 1 }).toBuffer();

  // Nothing resolves, so even a bug in this page could not reach the network.
  const browser = await launch(['--host-resolver-rules=MAP * ~NOTFOUND']);
  const stop = () => void browser.close();
  options.signal?.addEventListener('abort', stop, { once: true });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false, viewport: { width: 64, height: 64 } });
    const page = await context.newPage();
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== ORIGIN) return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: HTML });
      if (url.pathname === '/model.glb') return route.fulfill({ contentType: 'model/gltf-binary', body: glb });
      if (url.pathname === '/shot.png') return route.fulfill({ contentType: 'image/png', body: shotPng });
      const body = await script(url.pathname).catch(() => undefined);
      return body === undefined ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ contentType: 'text/javascript', body });
    });
    await page.goto(`${ORIGIN}/`);
    await page.waitForFunction('window.bezelcraft', undefined, { timeout: 30_000 }).catch(() => {
      throw new BezelError('E_INTERNAL', `The 3D page did not start: ${problems[0] ?? 'timed out'}`);
    });
    const job = { width, height, turned, screen: screen.id, finish, view: camera, glare: options.glare ?? 1, shadow: options.shadow ?? 0.55 };
    const result = await page
      .evaluate((j) => (window as unknown as { bezelcraft: { render(j: unknown): Promise<{ png: string; gpu: string; scale: number }> } }).bezelcraft.render(j), job)
      .catch((cause: Error) => {
        if (options.signal?.aborted) throw new BezelError('E_CANCELLED', 'Render cancelled');
        throw new BezelError('E_UNSUPPORTED', `WebGL render failed: ${cause.message.split('\n')[0]}`, { hint: 'Flat and studio presets work without a GPU: `bezelcraft render`.', cause });
      });
    let img = sharp(Buffer.from(result.png, 'base64'), { limitInputPixels: LIMITS.outputPixels * 4 }).ensureAlpha();
    if (result.scale > 1) img = img.resize(width, height, { kernel: 'lanczos3', fit: 'fill' });
    const layer = { width, height, data: await img.raw({ depth: 'uchar' }).toBuffer() };
    const canvas = createCanvas(width, height, 'linear');
    fillBackground(canvas, background);
    blend(canvas, layer);
    const data = await encodeImage(toPixels(canvas), format, options.quality ?? 90, background.type !== 'transparent');
    await writeOutput(target, data, options.overwrite ?? false);
    return {
      output: { path: display(root, target), width, height, format, bytes: data.length, sha256: sha256(data) },
      device: `${device.id}@${device.version}`,
      camera,
      gpu: result.gpu,
      warnings: [...device.warnings, ...(fit.cropped > 0.02 ? [`${(fit.cropped * 100).toFixed(0)}% of the screenshot is cropped`] : []), 'GPU output can differ slightly between machines; use a flat or studio preset when files must match exactly'],
      ms: Math.round(performance.now() - started),
    };
  } finally {
    options.signal?.removeEventListener('abort', stop);
    await browser.close().catch(() => {});
  }
}

/** For `bezelcraft doctor`: which browser and GPU would be used. */
export async function probe(): Promise<string> {
  const browser = await launch(['--host-resolver-rules=MAP * ~NOTFOUND']);
  try {
    const page = await browser.newPage();
    const gpu = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return undefined;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    });
    if (!gpu) throw new Error(`Chromium ${browser.version()} started but has no WebGL 2`);
    return `Chromium ${browser.version()}, ${gpu}`;
  } finally {
    await browser.close();
  }
}
