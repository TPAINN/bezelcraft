import { blend, blitScreen, createCanvas, fillBackground, tint, toPixels, warpScreen, type Pixels } from './composite.ts';
import { fitScreenshot, type FitResult } from './fit.ts';
import { layerDocument, screenMaskMarkup, shadowParts, type FlatScene, type PlacedScreen, type StudioScene } from './scene.ts';
import { textToSvg, type FontLike, type TextDefaults } from './text.ts';
import type { TextLayer } from './schema.ts';

/** What a host (Node or a browser) must supply. Everything else is shared. */
export interface Backend {
  rasterize(svg: string, width: number, height: number): Promise<Pixels>;
  /** Natural size of a slot's screenshot, or undefined when the slot has none. */
  shotSize(slot: string): Promise<{ width: number; height: number } | undefined>;
  /** Crop, scale and pad a screenshot to exactly width x height. */
  shot(slot: string, fit: FitResult, width: number, height: number, background: string): Promise<Pixels>;
  plate(file: string, width: number, height: number): Promise<Pixels>;
  font(weight: 'regular' | 'semibold'): Promise<FontLike>;
  checkpoint?(): void;
}

export interface ScreenReport {
  slot: string;
  device: string;
  screen: string;
  fit: string;
  source: { width: number; height: number };
  drawn: { width: number; height: number };
  cropped: number;
  padded: number;
  /** Drawn pixels per source pixel. Above 1 the screenshot is being enlarged. */
  scale: number;
}
export interface RenderOutput {
  pixels: Pixels;
  screens: ScreenReport[];
}

async function prepare(p: PlacedScreen, backend: Backend, oversample: number): Promise<{ shot: Pixels; report: ScreenReport } | undefined> {
  const size = await backend.shotSize(p.use.slot);
  if (!size) return undefined;
  const { fit = 'cover', focus = 'top', background = '#000000' } = p.use.screen ?? {};
  const result = fitScreenshot(size.width, size.height, p.aspect, fit, focus);
  const scale = (p.pixels.w * result.inner.w) / result.crop.w;
  // Never enlarge before warping; the sampler interpolates.
  const k = oversample === 1 ? 1 : Math.min(oversample, Math.max(1, 1 / scale));
  const w = Math.max(1, Math.round(p.pixels.w * k));
  const h = Math.max(1, Math.round(p.pixels.h * k));
  const shot = await backend.shot(p.use.slot, result, w, h, background);
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return {
    shot,
    report: {
      slot: p.use.slot,
      device: p.use.device.id,
      screen: p.use.screenId,
      fit,
      source: { width: size.width, height: size.height },
      drawn: { width: Math.round(p.pixels.w), height: Math.round(p.pixels.h) },
      cropped: r(result.cropped),
      padded: r(result.padded),
      scale: r(scale),
    },
  };
}

export async function renderScene(scene: FlatScene | StudioScene, text: TextLayer[], defaults: TextDefaults, backend: Backend): Promise<RenderOutput> {
  const canvas = createCanvas(scene.width, scene.height, scene.renderer === 'studio' ? 'linear' : 'srgb');
  const screens: ScreenReport[] = [];
  fillBackground(canvas, scene.background);
  const full = { x: 0, y: 0, w: scene.width, h: scene.height };

  if (scene.renderer === 'flat') {
    for (const layer of scene.layers) {
      backend.checkpoint?.();
      const { box, matrix, drawing, uid } = layer;
      for (const part of shadowParts(layer, scene.shadow, `s${uid}`)) {
        const shrink = Math.min(16, Math.max(1, Math.floor((part.blur * layer.scale) / 3)));
        const small = { w: Math.max(1, Math.ceil(full.w / shrink)), h: Math.max(1, Math.ceil(full.h / shrink)) };
        tint(canvas, await backend.rasterize(layerDocument(part.markup, matrix, full, small), small.w, small.h), scene.shadow.color, part.opacity);
      }
      blend(canvas, await backend.rasterize(layerDocument(`<defs>${drawing.defs}</defs>${drawing.under}`, matrix, box), box.w, box.h), box.x, box.y);
      const ready = await prepare(layer.screen, backend, layer.screen.rect ? 1 : 1.6);
      if (ready) {
        const mask = await backend.rasterize(layerDocument(screenMaskMarkup(layer), matrix, box), box.w, box.h);
        const common = { shot: ready.shot, mask, channel: 3, ox: box.x, oy: box.y, mode: 'over' as const };
        if (layer.screen.rect) blitScreen(canvas, { ...common, x: layer.screen.rect.x, y: layer.screen.rect.y });
        else warpScreen(canvas, { ...common, quad: layer.screen.quad });
        screens.push(ready.report);
      }
      if (drawing.over) blend(canvas, await backend.rasterize(layerDocument(`<defs>${drawing.defs}</defs>${drawing.over}`, matrix, box), box.w, box.h), box.x, box.y);
    }
  } else {
    const { place, plate, finish } = scene;
    const beauty = await backend.plate(plate.beauty[finish]!.file, place.w, place.h);
    const mask = await backend.plate(plate.mask.file, place.w, place.h);
    backend.checkpoint?.();
    blend(canvas, beauty, place.x, place.y, scene.glare === 1 ? undefined : { mask, channels: scene.screens.map((s) => s.channel), keep: scene.glare });
    for (const s of scene.screens) {
      const ready = await prepare(s, backend, 1.6);
      if (!ready) continue;
      warpScreen(canvas, { shot: ready.shot, quad: s.quad, bend: s.bend, mask, channel: s.channel, ox: place.x, oy: place.y, mode: 'add' });
      screens.push(ready.report);
    }
  }

  for (const layer of text) {
    backend.checkpoint?.();
    const path = textToSvg(layer, await backend.font(layer.weight), scene.width, scene.height, defaults);
    blend(canvas, await backend.rasterize(layerDocument(path, 'matrix(1 0 0 1 0 0)', full), full.w, full.h));
  }
  return { pixels: toPixels(canvas), screens };
}

/** One self-contained SVG for flat scenes: vector hardware around the embedded original screenshot. */
export async function sceneToSvg(
  scene: FlatScene,
  text: TextLayer[],
  defaults: TextDefaults,
  source: { shotSize: Backend['shotSize']; dataUri(slot: string): Promise<string>; font: Backend['font'] },
): Promise<{ svg: string; screens: ScreenReport[] }> {
  const { width: W, height: H, background: bg } = scene;
  const screens: ScreenReport[] = [];
  let defs = '';
  let body = '';
  if (bg.type === 'solid') body += `<rect width="${W}" height="${H}" fill="${bg.color}"/>`;
  if (bg.type === 'linear') {
    const rad = (bg.angle * Math.PI) / 180;
    const [dx, dy] = [Math.sin(rad), -Math.cos(rad)];
    const len = (Math.abs(W * dx) + Math.abs(H * dy)) / 2;
    defs += `<linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="${W / 2 - dx * len}" y1="${H / 2 - dy * len}" x2="${W / 2 + dx * len}" y2="${H / 2 + dy * len}"><stop stop-color="${bg.from}"/><stop offset="1" stop-color="${bg.to}"/></linearGradient>`;
    body += `<rect width="${W}" height="${H}" fill="url(#bg)"/>`;
  }
  if (bg.type === 'studio') {
    defs += `<radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="${bg.x * W}" cy="${bg.y * H}" r="${bg.spread * Math.max(W, H)}">`;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const e = t * t * (3 - 2 * t);
      const ch = (o: number) => Math.round(parseInt(bg.center.slice(o, o + 2), 16) * (1 - e) + parseInt(bg.edge.slice(o, o + 2), 16) * e).toString(16).padStart(2, '0');
      defs += `<stop offset="${t}" stop-color="#${ch(1)}${ch(3)}${ch(5)}"/>`;
    }
    defs += '</radialGradient>';
    body += `<rect width="${W}" height="${H}" fill="url(#bg)"/>`;
    if (bg.floor) {
      const { color, y, softness } = bg.floor;
      const from = Math.max(0, y - softness / 2);
      const to = Math.min(1, y + softness / 2);
      defs += `<linearGradient id="fl" x2="0" y2="1"><stop offset="${from}" stop-color="${color}" stop-opacity="0"/><stop offset="${(from + to) / 2}" stop-color="${color}" stop-opacity=".5"/><stop offset="${to}" stop-color="${color}"/></linearGradient>`;
      body += `<rect width="${W}" height="${H}" fill="url(#fl)"/>`;
    }
  }
  for (const layer of scene.layers) {
    const s = layer.drawing.screens.find((q) => q.id === layer.use.screenId) ?? layer.drawing.screens[0]!;
    body += `<g transform="${layer.matrix}">${shadowParts(layer, scene.shadow, `s${layer.uid}`).map((p) => `<g fill="${scene.shadow.color}" opacity="${num(p.opacity)}">${p.markup}</g>`).join('')}<defs>${layer.drawing.defs}<clipPath id="${layer.uid}-screen">${screenMaskMarkup(layer)}</clipPath></defs>${layer.drawing.under}`;
    const size = await source.shotSize(layer.use.slot);
    if (size) {
      const use = layer.use.screen;
      const f = fitScreenshot(size.width, size.height, s.w / s.h, use?.fit ?? 'cover', use?.focus ?? 'top');
      const ix = s.x + f.inner.x * s.w, iy = s.y + f.inner.y * s.h, iw = f.inner.w * s.w, ih = f.inner.h * s.h;
      body +=
        `<g clip-path="url(#${layer.uid}-screen)"><rect x="${num(s.x)}" y="${num(s.y)}" width="${num(s.w)}" height="${num(s.h)}" fill="${use?.background ?? '#000000'}"/>` +
        `<svg x="${num(ix)}" y="${num(iy)}" width="${num(iw)}" height="${num(ih)}" viewBox="${num(f.crop.x)} ${num(f.crop.y)} ${num(f.crop.w)} ${num(f.crop.h)}" preserveAspectRatio="none"><image width="${size.width}" height="${size.height}" href="${await source.dataUri(layer.use.slot)}"/></svg></g>`;
      screens.push({ slot: layer.use.slot, device: layer.use.device.id, screen: s.id, fit: use?.fit ?? 'cover', source: { width: size.width, height: size.height }, drawn: { width: Math.round(s.w * layer.scale), height: Math.round(s.h * layer.scale) }, cropped: f.cropped, padded: f.padded, scale: (s.w * layer.scale * f.inner.w) / f.crop.w });
    }
    body += `${layer.drawing.over}</g>`;
  }
  for (const layer of text) body += textToSvg(layer, await source.font(layer.weight), W, H, defaults);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs>${body}</svg>\n`, screens };
}
const num = (v: number) => String(Math.round(v * 1000) / 1000);
