import type { Bend, Quad } from './composite.ts';
import { drawFrame, naturalOrientation, rr, resolveFinish, resolvePose, type FrameDrawing } from './frame.ts';
import { BezelError } from './errors.ts';
import { shadowSchema, type Background, type Device, type FlatPreset, type Orientation, type Plate, type Preset, type Recipe, type Shadow, type StudioPreset } from './schema.ts';

/** A device chosen for a slot, after the recipe and preset are merged. */
export interface Use {
  slot: string;
  device: Device;
  pose: string;
  finish: string;
  orientation: Orientation;
  /** Physical screen that receives the screenshot. */
  screenId: string;
  screen?: Recipe['devices'][number]['screen'];
}

export interface PlacedScreen {
  use: Use;
  quad: Quad;
  /** Set for a folded screen in a studio plate. */
  bend?: Bend | undefined;
  /** Set when the screen is axis-aligned on whole pixels, so no warp is needed. */
  rect?: { x: number; y: number; w: number; h: number };
  aspect: number;
  /** Projected size in pixels, for choosing how far to scale the screenshot. */
  pixels: { w: number; h: number };
}

export interface FlatLayer {
  use: Use;
  drawing: FrameDrawing;
  /** SVG transform from device millimetres to canvas pixels. */
  matrix: string;
  scale: number;
  /** Whole-pixel canvas region this layer touches. */
  box: { x: number; y: number; w: number; h: number };
  screen: PlacedScreen;
  uid: string;
}

export interface SceneBase {
  width: number;
  height: number;
  background: Background;
  uses: Use[];
}
export interface FlatScene extends SceneBase {
  renderer: 'flat';
  layers: FlatLayer[];
  shadow: Shadow;
}
export interface StudioScene extends SceneBase {
  renderer: 'studio';
  plate: Plate;
  finish: string;
  /** Plate placement on the canvas. */
  place: { x: number; y: number; w: number; h: number };
  screens: (PlacedScreen & { channel: number })[];
  glare: number;
}

/* --------------------------------------------------------------- resolve */

export function resolveUses(recipe: Recipe, preset: Preset, deviceById: (ref: string) => Device): Use[] {
  for (const d of recipe.devices) {
    if (!preset.slots.some((s) => s.id === d.slot)) {
      throw new BezelError('E_NOT_FOUND', `Preset "${preset.id}" has no slot "${d.slot}"`, { hint: `Slots: ${preset.slots.map((s) => s.id).join(', ')}` });
    }
  }
  const seen = new Set<string>();
  for (const d of recipe.devices) {
    if (seen.has(d.slot)) throw new BezelError('E_USAGE', `Slot "${d.slot}" is used twice in the recipe`);
    seen.add(d.slot);
  }
  const uses: Use[] = [];
  for (const slot of preset.slots) {
    const asked = recipe.devices.find((d) => d.slot === slot.id);
    if (!asked && slot.optional) continue;
    const device = deviceById(asked?.device ?? slot.device);
    if (!slot.categories.includes(device.category)) {
      throw new BezelError('E_UNSUPPORTED', `"${device.id}" is a ${device.category}; slot "${slot.id}" takes ${slot.categories.join(' or ')}`);
    }
    const swapped = device.id !== slot.device;
    const pose = resolvePose(device, asked?.pose ?? (swapped ? undefined : slot.pose));
    const finishWanted = asked?.finish ?? slot.finish;
    const finish = asked?.finish || device.finishes.some((f) => f.id === finishWanted) ? resolveFinish(device, finishWanted) : resolveFinish(device);
    uses.push({
      slot: slot.id,
      device,
      pose: pose.id,
      finish: finish.id,
      orientation: asked?.orientation ?? (swapped ? undefined : slot.orientation) ?? naturalOrientation(pose),
      screenId: (swapped ? undefined : slot.screen) ?? pose.screens[0]!.id,
      screen: asked?.screen,
    });
  }
  return uses;
}

export function outputSize(recipe: Recipe, preset: Preset): { width: number; height: number } {
  const { width, height } = recipe.output;
  const ratio = preset.size.width / preset.size.height;
  if (width && height) return { width, height };
  if (width) return { width, height: Math.max(16, Math.round(width / ratio)) };
  if (height) return { width: Math.max(16, Math.round(height * ratio)), height };
  return { ...preset.size };
}

/* ------------------------------------------------------------------ flat */

export function buildFlatScene(recipe: Recipe, preset: FlatPreset, uses: Use[], size: { width: number; height: number }): FlatScene {
  const { width: W, height: H } = size;
  const want = Math.log(W / H);
  const layout = preset.layouts.reduce((best, l) =>
    Math.abs(Math.log(l.stage.w / l.stage.h) - want) < Math.abs(Math.log(best.stage.w / best.stage.h) - want) ? l : best,
  );
  const k = Math.min(W / layout.stage.w, H / layout.stage.h);
  const sx = (W - layout.stage.w * k) / 2;
  const sy = (H - layout.stage.h * k) / 2;
  const shadow = shadowSchema.parse({ ...preset.shadow, ...recipe.shadow });
  const layers: FlatLayer[] = [];
  for (const place of layout.place) {
    const use = uses.find((u) => u.slot === place.slot);
    if (!use) continue;
    const uid = `d${layers.length}`;
    const drawing = drawFrame(use.device, { pose: use.pose, finish: use.finish, orientation: use.orientation, uid });
    const target = drawing.screens.find((s) => s.id === use.screenId) ?? drawing.screens[0]!;
    const b = drawing.bounds;
    let s = Math.min((place.w * k) / b.w, (place.h * k) / b.h);
    const cx = sx + place.x * k;
    const cy = sy + place.y * k;
    let screen: PlacedScreen;
    let tx: number;
    let ty: number;
    if (place.rotate === 0) {
      // Land the screen on whole pixels so an unscaled screenshot stays untouched.
      const sw = Math.max(1, Math.round(target.w * s));
      s = sw / target.w;
      const sh = Math.max(1, Math.round(target.h * s));
      tx = cx - (b.x + b.w / 2) * s;
      ty = cy - (b.y + b.h / 2) * s;
      const x = Math.round(tx + target.x * s);
      const y = Math.round(ty + target.y * s);
      tx = x - target.x * s;
      ty = y - target.y * s;
      screen = { use, rect: { x, y, w: sw, h: sh }, quad: [[x, y], [x + sw, y], [x + sw, y + sh], [x, y + sh]], aspect: sw / sh, pixels: { w: sw, h: sh } };
    } else {
      const rad = (place.rotate * Math.PI) / 180;
      const c = Math.cos(rad) * s;
      const q = Math.sin(rad) * s;
      const mx = b.x + b.w / 2;
      const my = b.y + b.h / 2;
      tx = cx - (c * mx - q * my);
      ty = cy - (q * mx + c * my);
      const at = (px: number, py: number): readonly [number, number] => [tx + c * px - q * py, ty + q * px + c * py];
      screen = {
        use,
        quad: [at(target.x, target.y), at(target.x + target.w, target.y), at(target.x + target.w, target.y + target.h), at(target.x, target.y + target.h)],
        aspect: target.w / target.h,
        pixels: { w: target.w * s, h: target.h * s },
      };
    }
    const rad = (place.rotate * Math.PI) / 180;
    const [a, bb] = [Math.cos(rad) * s, Math.sin(rad) * s];
    const f = (v: number) => String(Math.round(v * 1e5) / 1e5);
    const corners = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([px, py]) => [tx + a * px! - bb * py!, ty + bb * px! + a * py!] as const);
    const x0 = Math.floor(Math.min(...corners.map((p) => p[0])) - 2);
    const y0 = Math.floor(Math.min(...corners.map((p) => p[1])) - 2);
    const x1 = Math.ceil(Math.max(...corners.map((p) => p[0])) + 2);
    const y1 = Math.ceil(Math.max(...corners.map((p) => p[1])) + 2);
    const box = { x: Math.max(0, x0), y: Math.max(0, y0), w: 0, h: 0 };
    box.w = Math.max(1, Math.min(W, x1) - box.x);
    box.h = Math.max(1, Math.min(H, y1) - box.y);
    layers.push({ use, drawing, uid, scale: s, matrix: `matrix(${f(a)} ${f(bb)} ${f(-bb)} ${f(a)} ${f(tx)} ${f(ty)})`, box, screen });
  }
  return { renderer: 'flat', width: W, height: H, background: recipe.background ?? preset.background, uses, layers, shadow };
}

const num = (v: number) => String(Math.round(v * 1000) / 1000);
export interface ShadowPart {
  /** Filtered shapes in device millimetres, with no fill set. */
  markup: string;
  opacity: number;
  /** Blur radius in millimetres; wide blurs are rasterised small and scaled up. */
  blur: number;
}

/** A wide soft shadow for height and a tight one for contact. Standing devices also ground their base. */
export function shadowParts(layer: FlatLayer, shadow: Shadow, id: string): ShadowPart[] {
  if (shadow.opacity <= 0) return [];
  const { drawing: d } = layer;
  const u = d.unit;
  const b = d.bounds;
  const stands = d.silhouette.length > 1 && layer.use.device.category !== 'watch';
  const part = (key: string, blur: number, opacity: number, shapes: string, dx = 0, dy = 0): ShadowPart => {
    const pad = blur * 3 + Math.abs(dx) + Math.abs(dy) + u * 0.05;
    const region = `filterUnits="userSpaceOnUse" x="${num(b.x - pad)}" y="${num(b.y - pad)}" width="${num(b.w + 2 * pad)}" height="${num(b.h + 2 * pad)}"`;
    return {
      markup: `<defs><filter id="${id}-${key}" ${region}><feGaussianBlur stdDeviation="${num(blur)}"/></filter></defs><g filter="url(#${id}-${key})"><g transform="translate(${num(dx)} ${num(dy)})">${shapes}</g></g>`,
      opacity: Math.min(1, opacity),
      blur,
    };
  };
  const wide = Math.max(0.01, (shadow.softness * u) / 2);
  const dx = shadow.offsetX * u;
  const dy = shadow.offsetY * u;
  const bodies = (stands ? d.silhouette.slice(0, 1) : d.silhouette).map((s) => rr(s, '')).join('');
  const parts = [part('w', wide, shadow.opacity * (stands ? 0.5 : 1), bodies, dx, dy)];
  if (stands) {
    const foot = d.silhouette[1]!;
    const ellipse = (rx: number, ry: number, y: number) => `<ellipse cx="${num(foot.x + foot.w / 2)}" cy="${num(y)}" rx="${num(rx)}" ry="${num(ry)}"/>`;
    parts.push(part('g', u * 0.024, shadow.opacity * 1.2, ellipse(foot.w * 0.5, u * 0.034, b.y + b.h)));
    parts.push(part('t', u * 0.007, shadow.opacity * 1.8, ellipse(foot.w * 0.47, u * 0.008, b.y + b.h - u * 0.002)));
  } else {
    parts.push(part('t', u * 0.018, shadow.opacity * 0.7, bodies, dx * 0.1, u * 0.012));
  }
  return parts;
}

/** Wrap device-space markup in a document covering part of the canvas. */
export function layerDocument(content: string, matrix: string, box: { x: number; y: number; w: number; h: number }, size = { w: box.w, h: box.h }): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" preserveAspectRatio="none" viewBox="${box.x} ${box.y} ${box.w} ${box.h}"><g transform="${matrix}">${content}</g></svg>`;
}

export function screenMaskMarkup(layer: FlatLayer): string {
  const s = layer.drawing.screens.find((q) => q.id === layer.use.screenId) ?? layer.drawing.screens[0]!;
  return rr(s, 'fill="#fff"');
}

/* ---------------------------------------------------------------- studio */

export function buildStudioScene(recipe: Recipe, preset: StudioPreset, plate: Plate, uses: Use[], size: { width: number; height: number }): StudioScene {
  const { width: W, height: H } = size;
  const k = Math.min(W / plate.width, H / plate.height);
  const w = Math.round(plate.width * k);
  const h = Math.round(plate.height * k);
  const place = { x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h };
  const kx = w / plate.width;
  const ky = h / plate.height;
  const finishes = new Set(recipe.devices.map((d) => d.finish).filter((f): f is string => Boolean(f)));
  if (finishes.size > 1) throw new BezelError('E_UNSUPPORTED', `Studio preset "${preset.id}" is rendered with one finish for the whole scene`, { hint: `Pick one of: ${Object.keys(plate.beauty).join(', ')}` });
  const finish = [...finishes][0] ?? Object.keys(plate.beauty)[0]!;
  if (!plate.beauty[finish]) throw new BezelError('E_NOT_FOUND', `Studio preset "${preset.id}" has no finish "${finish}"`, { hint: `Available: ${Object.keys(plate.beauty).join(', ')}` });
  const screens = plate.screens.map((s) => {
    const use = uses.find((u) => u.slot === s.slot)!;
    const locked: [string, string, string][] = [
      ['device', use.device.id, s.device],
      ['pose', use.pose, s.pose],
      ['orientation', use.orientation, s.orientation],
    ];
    for (const [field, got, fixed] of locked) {
      if (got !== fixed) throw new BezelError('E_UNSUPPORTED', `Studio preset "${preset.id}" is pre-rendered with ${field} "${fixed}" in slot "${s.slot}"; "${got}" cannot be swapped in`, { hint: 'Use a flat preset or the live renderer to change the device, pose or orientation.' });
    }
    const onCanvas = (q: typeof s.quad) => q.map(([x, y]) => [place.x + x * kx, place.y + y * ky]) as unknown as Quad;
    const quad = onCanvas(s.quad);
    const bend = s.bend && { axis: s.bend.axis, strips: s.bend.strips.map((t) => ({ to: t.to, quad: onCanvas(t.quad) })) };
    const size = (q: Quad) => {
      const len = (i: number, j: number) => Math.hypot(q[i]![0] - q[j]![0], q[i]![1] - q[j]![1]);
      return { w: Math.max(len(0, 1), len(3, 2)), h: Math.max(len(0, 3), len(1, 2)) };
    };
    let pixels = size(quad);
    if (bend) {
      const parts = bend.strips.map((t) => size(t.quad));
      const sum = (k: 'w' | 'h') => parts.reduce((total, p) => total + p[k], 0);
      const max = (k: 'w' | 'h') => Math.max(...parts.map((p) => p[k]));
      pixels = bend.axis === 'x' ? { w: sum('w'), h: max('h') } : { w: max('w'), h: sum('h') };
    }
    return {
      use: { ...use, finish },
      quad,
      ...(bend ? { bend } : {}),
      aspect: s.aspect,
      pixels,
      channel: { r: 0, g: 1, b: 2 }[s.channel],
    };
  });
  return { renderer: 'studio', width: W, height: H, background: recipe.background ?? preset.background, uses, plate, finish, place, screens, glare: recipe.glare };
}
