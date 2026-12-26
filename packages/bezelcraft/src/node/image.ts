import { readFile, stat } from 'node:fs/promises';
import sharp from 'sharp';
import { BezelError } from '../core/errors.ts';
import type { Pixels } from '../core/composite.ts';
import type { FitResult } from '../core/fit.ts';

export const LIMITS = {
  inputBytes: 64 * 1024 * 1024,
  inputPixels: 100_000_000,
  outputSide: 8192,
  outputPixels: 36_000_000,
  modelBytes: 64 * 1024 * 1024,
  modelTriangles: 2_000_000,
  recipeBytes: 256 * 1024,
  batch: 500,
} as const;

export interface Shot {
  data: Buffer;
  width: number;
  height: number;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
}

/** Only bitmap formats: an SVG screenshot could pull in outside files. */
function sniff(b: Buffer): Shot['mime'] | undefined {
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return undefined;
}

export async function loadShot(file: string, label: string): Promise<Shot> {
  const { size } = await stat(file);
  if (size > LIMITS.inputBytes) throw new BezelError('E_LIMIT', `${label} is ${(size / 1048576).toFixed(1)} MB; the limit is ${LIMITS.inputBytes / 1048576} MB`);
  const raw = await readFile(file);
  const mime = sniff(raw);
  if (!mime) throw new BezelError('E_INPUT', `${label} is not a PNG, JPEG or WebP image`);
  let meta;
  try {
    meta = await sharp(raw, { limitInputPixels: false }).metadata();
  } catch (cause) {
    throw new BezelError('E_INPUT', `${label} cannot be read as an image`, { cause });
  }
  if (meta.width * meta.height > LIMITS.inputPixels) throw new BezelError('E_LIMIT', `${label} is ${meta.width}x${meta.height}; the limit is ${LIMITS.inputPixels / 1e6} megapixels`);
  const turned = (meta.orientation ?? 1) >= 5;
  if ((meta.orientation ?? 1) === 1) return { data: raw, width: meta.width, height: meta.height, mime };
  // Bake EXIF rotation in once so every later size is the size people see.
  const data = await decode(raw, label).autoOrient().png().toBuffer();
  return { data, width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height, mime: 'image/png' };
}

const decode = (data: Buffer, _label: string) => sharp(data, { limitInputPixels: LIMITS.inputPixels, failOn: 'error' });

export async function cutShot(shot: Shot, label: string, fit: FitResult, width: number, height: number, background: string): Promise<Pixels> {
  const left = Math.min(shot.width - 1, Math.round(fit.crop.x));
  const top = Math.min(shot.height - 1, Math.round(fit.crop.y));
  const cw = Math.max(1, Math.min(shot.width - left, Math.round(fit.crop.w)));
  const ch = Math.max(1, Math.min(shot.height - top, Math.round(fit.crop.h)));
  const iw = Math.max(1, Math.round(fit.inner.w * width));
  const ih = Math.max(1, Math.round(fit.inner.h * height));
  const il = Math.min(width - iw, Math.round(fit.inner.x * width));
  const it = Math.min(height - ih, Math.round(fit.inner.y * height));
  try {
    let img = decode(shot.data, label).toColourspace('srgb').flatten({ background }).extract({ left, top, width: cw, height: ch });
    if (cw !== iw || ch !== ih) img = img.resize(iw, ih, { fit: 'fill', kernel: 'lanczos3' });
    if (iw !== width || ih !== height) img = img.extend({ left: il, top: it, right: width - iw - il, bottom: height - ih - it, background });
    const { data } = await img.ensureAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
    return { width, height, data };
  } catch (cause) {
    throw new BezelError('E_INPUT', `${label} is damaged or cannot be decoded`, { cause });
  }
}

export async function rasterize(svg: string, width: number, height: number): Promise<Pixels> {
  const { data, info } = await sharp(Buffer.from(svg), { limitInputPixels: LIMITS.outputPixels * 2 }).ensureAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  if (info.width !== width || info.height !== height) throw new BezelError('E_INTERNAL', `Frame rasterised at ${info.width}x${info.height}, expected ${width}x${height}`);
  return { width, height, data };
}

export async function decodePlate(file: Buffer, width: number, height: number): Promise<Pixels> {
  let img = sharp(file).ensureAlpha();
  const meta = await sharp(file).metadata();
  if (meta.width !== width || meta.height !== height) img = img.resize(width, height, { fit: 'fill', kernel: 'lanczos3' });
  const { data } = await img.raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  return { width, height, data };
}

export async function encodeImage(pixels: Pixels, format: 'png' | 'webp' | 'jpeg', quality: number, opaque: boolean): Promise<Buffer> {
  let img = sharp(Buffer.from(pixels.data.buffer, pixels.data.byteOffset, pixels.data.byteLength), {
    raw: { width: pixels.width, height: pixels.height, channels: 4 },
    limitInputPixels: false,
  });
  if (opaque) img = img.removeAlpha();
  if (format === 'png') return img.png({ compressionLevel: 9 }).toBuffer();
  if (format === 'webp') return img.webp({ quality, alphaQuality: 100, smartSubsample: true, effort: 5 }).toBuffer();
  return img.jpeg({ quality, mozjpeg: true, chromaSubsampling: quality >= 85 ? '4:4:4' : '4:2:0' }).toBuffer();
}
