import type { Background } from './schema.ts';

/**
 * Pixel maths shared by the CLI and the browser gallery.
 *
 * Flat scenes blend in sRGB, matching browsers and design tools. Studio plates
 * blend in linear light, because their reflections were rendered as light and
 * must be added to the screenshot as light.
 */
export type Space = 'srgb' | 'linear';
/** Straight-alpha 8-bit RGBA. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}
/** Premultiplied float RGBA. */
export interface Canvas {
  width: number;
  height: number;
  space: Space;
  data: Float32Array;
}
export type Point = readonly [number, number];
export type Quad = readonly [Point, Point, Point, Point];

const TO_LINEAR = new Float32Array(256);
const TO_UNIT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  TO_UNIT[i] = c;
  TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const ENC = 16384;
const TO_SRGB = new Float32Array(ENC + 2);
for (let i = 0; i <= ENC + 1; i++) {
  const c = i / ENC;
  TO_SRGB[i] = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}
function encode(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  if (v < 0.02) return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  const p = v * ENC;
  const i = p | 0;
  return TO_SRGB[i]! + (TO_SRGB[i + 1]! - TO_SRGB[i]!) * (p - i);
}
const lutFor = (space: Space) => (space === 'linear' ? TO_LINEAR : TO_UNIT);

export function createCanvas(width: number, height: number, space: Space): Canvas {
  return { width, height, space, data: new Float32Array(width * height * 4) };
}

function rgb(hex: string, lut: Float32Array): [number, number, number] {
  return [lut[parseInt(hex.slice(1, 3), 16)]!, lut[parseInt(hex.slice(3, 5), 16)]!, lut[parseInt(hex.slice(5, 7), 16)]!];
}
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Gradients are evaluated in sRGB so they look the same in every renderer, then converted once. */
export function fillBackground(canvas: Canvas, bg: Background): void {
  if (bg.type === 'transparent') return;
  const { width: W, height: H, data } = canvas;
  const linear = canvas.space === 'linear';
  const conv = (v: number) => (linear ? (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) : v);
  if (bg.type === 'solid') {
    const [r, g, b] = rgb(bg.color, lutFor(canvas.space));
    for (let i = 0; i < data.length; i += 4) {
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 1;
    }
    return;
  }
  const a = rgb(bg.type === 'linear' ? bg.from : bg.center, TO_UNIT);
  const z = rgb(bg.type === 'linear' ? bg.to : bg.edge, TO_UNIT);
  if (bg.type === 'linear') {
    const rad = (bg.angle * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dy = -Math.cos(rad);
    const len = Math.abs(W * dx) + Math.abs(H * dy) || 1;
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i += 4) {
        const t = Math.min(1, Math.max(0, ((x + 0.5 - W / 2) * dx + (y + 0.5 - H / 2) * dy) / len + 0.5));
        for (let c = 0; c < 3; c++) data[i + c] = conv(a[c]! + (z[c]! - a[c]!) * t);
        data[i + 3] = 1;
      }
    }
    return;
  }
  const floor = bg.floor;
  const f = floor ? rgb(floor.color, TO_UNIT) : a;
  const reach = bg.spread * Math.max(W, H);
  for (let y = 0, i = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const ft = floor ? (floor.softness <= 0 ? (v >= floor.y ? 1 : 0) : smooth((v - floor.y + floor.softness / 2) / floor.softness)) : 0;
    for (let x = 0; x < W; x++, i += 4) {
      const d = Math.hypot(x + 0.5 - bg.x * W, y + 0.5 - bg.y * H) / reach;
      const t = smooth(d);
      for (let c = 0; c < 3; c++) {
        const wall = a[c]! + (z[c]! - a[c]!) * t;
        const ground = f[c]! + (z[c]! - f[c]!) * t * 0.6;
        data[i + c] = conv(wall + (ground - wall) * ft);
      }
      data[i + 3] = 1;
    }
  }
}

/** Normal alpha blend. `dim` scales the source colour (not its alpha) where a mask is set. */
export function blend(canvas: Canvas, src: Pixels, ox = 0, oy = 0, dim?: { mask: Pixels; channels: number[]; keep: number }): void {
  const lut = lutFor(canvas.space);
  const { width: W, height: H, data } = canvas;
  const s = src.data;
  const x0 = Math.max(0, ox);
  const x1 = Math.min(W, ox + src.width);
  const y0 = Math.max(0, oy);
  const y1 = Math.min(H, oy + src.height);
  for (let y = y0; y < y1; y++) {
    let i = (y * W + x0) * 4;
    let j = ((y - oy) * src.width + (x0 - ox)) * 4;
    for (let x = x0; x < x1; x++, i += 4, j += 4) {
      const a8 = s[j + 3]!;
      if (a8 === 0) continue;
      const a = a8 / 255;
      let k = a;
      if (dim) {
        let m = 0;
        for (const c of dim.channels) m += dim.mask.data[j + c]!;
        k = a * (1 - Math.min(1, m / 255) * (1 - dim.keep));
      }
      const q = 1 - a;
      data[i] = data[i]! * q + lut[s[j]!]! * k;
      data[i + 1] = data[i + 1]! * q + lut[s[j + 1]!]! * k;
      data[i + 2] = data[i + 2]! * q + lut[s[j + 2]!]! * k;
      data[i + 3] = data[i + 3]! * q + a;
    }
  }
}

/**
 * Paint one colour through a coverage image, scaling it up smoothly if it is
 * smaller than the canvas. Shadows go through here: storing them as coverage
 * keeps their colour exact, where 8-bit colour at low alpha would not.
 */
export function tint(canvas: Canvas, coverage: Pixels, color: string, opacity: number): void {
  const [r, g, b] = rgb(color, lutFor(canvas.space));
  const { width: W, height: H, data } = canvas;
  const { width: w, height: h, data: s } = coverage;
  const fx = w / W;
  const fy = h / H;
  const k = opacity / 255;
  for (let y = 0, i = 0; y < H; y++) {
    const v = Math.min(h - 1, Math.max(0, (y + 0.5) * fy - 0.5));
    const v0 = v | 0;
    const tv = v - v0;
    const row = v0 * w;
    const next = v0 < h - 1 ? w : 0;
    for (let x = 0; x < W; x++, i += 4) {
      const u = Math.min(w - 1, Math.max(0, (x + 0.5) * fx - 0.5));
      const u0 = u | 0;
      const p = (row + u0) * 4 + 3;
      const du = u0 < w - 1 ? 4 : 0;
      const dv = next * 4;
      const c00 = s[p]!, c10 = s[p + du]!, c01 = s[p + dv]!, c11 = s[p + dv + du]!;
      if ((c00 | c10 | c01 | c11) === 0) continue;
      const tu = u - u0;
      const a = ((c00 + (c10 - c00) * tu) * (1 - tv) + (c01 + (c11 - c01) * tu) * tv) * k;
      const q = 1 - a;
      data[i] = data[i]! * q + r * a;
      data[i + 1] = data[i + 1]! * q + g * a;
      data[i + 2] = data[i + 2]! * q + b * a;
      data[i + 3] = data[i + 3]! * q + a;
    }
  }
}

/** Homography that maps output pixels back to the unit square of a screen. */
export function quadToUnit(q: Quad): Float64Array {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, c = x0;
  const d = y1 - y0 + g * y1, e = y3 - y0 + h * y3, f = y0;
  // Inverse of [a b c; d e f; g h 1], up to scale.
  return Float64Array.of(e - f * h, c * h - b, b * f - c * e, f * g - d, a - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d);
}

export interface Bend {
  axis: 'x' | 'y';
  strips: { to: number; quad: Quad }[];
}

export interface ScreenDraw {
  /** Screenshot content already cropped and scaled for this screen; fills the whole quad. */
  shot: Pixels;
  quad: Quad;
  /** A folded screen: flat strips along one axis of the screenshot, each up to `to` (0..1). */
  bend?: Bend | undefined;
  mask: Pixels;
  /** Mask channel: 0 red, 1 green, 2 blue, 3 alpha. */
  channel: number;
  /** Offset of the mask on the canvas. */
  ox: number;
  oy: number;
  /** over replaces what is behind; add keeps baked reflections on top. */
  mode: 'over' | 'add';
}

/** Draw a screenshot through a mask with exact perspective and 4x4 supersampling. */
export function warpScreen(canvas: Canvas, draw: ScreenDraw): void {
  const { shot, mask, channel, ox, oy } = draw;
  const { bend } = draw;
  // One map per flat part: a homography, then the share of the screenshot it covers.
  const parts = (bend?.strips ?? [{ to: 1, quad: draw.quad }]).map((s, i, all) => {
    const from = i ? all[i - 1]!.to : 0;
    const x = bend?.axis === 'x';
    return { m: quadToUnit(s.quad), u0: x ? from : 0, uk: x ? s.to - from : 1, v0: bend && !x ? from : 0, vk: bend && !x ? s.to - from : 1 };
  });
  // Lines between neighbouring strips, signed so that positive is further along the screenshot.
  const folds = (bend?.strips.slice(0, -1) ?? []).map(({ quad: q }) => {
    const [a, b] = bend!.axis === 'x' ? [q[1], q[2]] : [q[3], q[2]];
    const before = q[0];
    const [lx, ly] = [b[1] - a[1], a[0] - b[0]];
    const k = lx * (before[0] - a[0]) + ly * (before[1] - a[1]) > 0 ? -1 : 1;
    const len = Math.hypot(lx, ly) * k;
    return [lx / len, ly / len, -(lx * a[0] + ly * a[1]) / len] as const;
  });
  const first = folds[0];
  const last = folds[folds.length - 1];
  const lut = lutFor(canvas.space);
  const { width: W, height: H, data } = canvas;
  const sw = shot.width, sh = shot.height, sd = shot.data;
  const N = 4;
  const inv = 1 / (N * N * 255);
  const srgbSpace = canvas.space === 'srgb';
  for (let my = 0; my < mask.height; my++) {
    const y = my + oy;
    if (y < 0 || y >= H) continue;
    for (let mx = 0; mx < mask.width; mx++) {
      const cov = mask.data[(my * mask.width + mx) * 4 + channel]!;
      if (cov === 0) continue;
      const x = mx + ox;
      if (x < 0 || x >= W) continue;
      let r = 0, g = 0, b = 0;
      // Away from the fold the whole pixel lies in the first or the last strip.
      let part = parts[0]!;
      let mixed = false;
      if (first && last) {
        if (last[0] * (x + 0.5) + last[1] * (y + 0.5) + last[2] > 1) part = parts[parts.length - 1]!;
        else mixed = first[0] * (x + 0.5) + first[1] * (y + 0.5) + first[2] > -1;
      }
      for (let j = 0; j < N; j++) {
        const py = y + (j + 0.5) / N;
        for (let i = 0; i < N; i++) {
          const px = x + (i + 0.5) / N;
          if (mixed) {
            let k = 0;
            for (const l of folds) if (l[0] * px + l[1] * py + l[2] > 0) k++;
            part = parts[k]!;
          }
          const { m } = part;
          const w = m[6]! * px + m[7]! * py + m[8]!;
          let u = (part.u0 + part.uk * ((m[0]! * px + m[1]! * py + m[2]!) / w)) * sw - 0.5;
          let v = (part.v0 + part.vk * ((m[3]! * px + m[4]! * py + m[5]!) / w)) * sh - 0.5;
          u = u < 0 ? 0 : u > sw - 1 ? sw - 1 : u;
          v = v < 0 ? 0 : v > sh - 1 ? sh - 1 : v;
          const u0 = u | 0, v0 = v | 0;
          const fu = u - u0, fv = v - v0;
          const du = u0 < sw - 1 ? 4 : 0;
          const dv = v0 < sh - 1 ? sw * 4 : 0;
          const p = (v0 * sw + u0) * 4;
          const w00 = (1 - fu) * (1 - fv), w10 = fu * (1 - fv), w01 = (1 - fu) * fv, w11 = fu * fv;
          r += sd[p]! * w00 + sd[p + du]! * w10 + sd[p + dv]! * w01 + sd[p + dv + du]! * w11;
          g += sd[p + 1]! * w00 + sd[p + du + 1]! * w10 + sd[p + dv + 1]! * w01 + sd[p + dv + du + 1]! * w11;
          b += sd[p + 2]! * w00 + sd[p + du + 2]! * w10 + sd[p + dv + 2]! * w01 + sd[p + dv + du + 2]! * w11;
        }
      }
      put(data, (y * W + x) * 4, r * inv, g * inv, b * inv, cov / 255, draw.mode, srgbSpace, lut);
    }
  }
}

/** Draw a screenshot whose pixels already line up with the canvas. No resampling happens here. */
export function blitScreen(canvas: Canvas, draw: Omit<ScreenDraw, 'quad'> & { x: number; y: number }): void {
  const { shot, mask, channel, ox, oy } = draw;
  const lut = lutFor(canvas.space);
  const { width: W, height: H, data } = canvas;
  for (let my = 0; my < mask.height; my++) {
    const y = my + oy;
    if (y < 0 || y >= H) continue;
    for (let mx = 0; mx < mask.width; mx++) {
      const cov = mask.data[(my * mask.width + mx) * 4 + channel]!;
      if (cov === 0) continue;
      const x = mx + ox;
      if (x < 0 || x >= W) continue;
      const sx = Math.min(shot.width - 1, Math.max(0, x - draw.x));
      const sy = Math.min(shot.height - 1, Math.max(0, y - draw.y));
      const p = (sy * shot.width + sx) * 4;
      put(data, (y * W + x) * 4, shot.data[p]! / 255, shot.data[p + 1]! / 255, shot.data[p + 2]! / 255, cov / 255, draw.mode, canvas.space === 'srgb', lut);
    }
  }
}

function put(d: Float32Array, i: number, r: number, g: number, b: number, a: number, mode: 'over' | 'add', srgb: boolean, _lut: Float32Array): void {
  if (!srgb) {
    r = r <= 0.04045 ? r / 12.92 : ((r + 0.055) / 1.055) ** 2.4;
    g = g <= 0.04045 ? g / 12.92 : ((g + 0.055) / 1.055) ** 2.4;
    b = b <= 0.04045 ? b / 12.92 : ((b + 0.055) / 1.055) ** 2.4;
  }
  if (mode === 'add') {
    d[i] = d[i]! + r * a;
    d[i + 1] = d[i + 1]! + g * a;
    d[i + 2] = d[i + 2]! + b * a;
    return;
  }
  const q = 1 - a;
  d[i] = d[i]! * q + r * a;
  d[i + 1] = d[i + 1]! * q + g * a;
  d[i + 2] = d[i + 2]! * q + b * a;
  d[i + 3] = d[i + 3]! * q + a;
}

/**
 * Convert to 8-bit straight alpha. A fixed noise pattern below half a step hides
 * banding in soft gradients and leaves exact 8-bit colours, such as a flat
 * screenshot background, unchanged.
 */
export function toPixels(canvas: Canvas): Pixels {
  const { width, height, data } = canvas;
  const out = new Uint8ClampedArray(width * height * 4);
  const linear = canvas.space === 'linear';
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const a = data[i + 3]!;
      if (a <= 0) continue;
      let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      const noise = (((h ^ (h >>> 16)) >>> 0) / 4294967296 - 0.5) * 0.96;
      const k = a >= 0.99999 ? 1 : 1 / a;
      for (let c = 0; c < 3; c++) {
        const v = data[i + c]! * k;
        out[i + c] = Math.round((linear ? encode(v) : v) * 255 + noise);
      }
      out[i + 3] = a >= 0.99999 ? 255 : Math.round(a * 255 + noise * (a > 0.004 ? 1 : 0));
    }
  }
  return { width, height, data: out };
}
