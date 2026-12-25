/**
 * Renders studio plates with Blender and packs them for the registry.
 *   node scripts/asset-pipeline/plates.mjs [plate ...] [--blender <path>] [--pack-only]
 *
 * Raw renders stay in .cache/plates so packing can be repeated without Blender.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const at = args.indexOf('--blender');
const blender = at >= 0 ? args.splice(at, 2)[1] : (process.env.BLENDER ?? 'blender');
const packOnly = args.includes('--pack-only');
const all = ['hero-phone', 'trio', 'desk', 'duo', 'overhead'];
const wanted = args.filter((a) => !a.startsWith('--'));
for (const w of wanted) if (!all.includes(w)) throw new Error(`Unknown plate "${w}". Available: ${all.join(', ')}`);
const work = path.join(root, '.cache/plates');
await mkdir(work, { recursive: true });

const run = (plate) =>
  new Promise((ok, fail) => {
    const script = path.join(root, 'scripts/asset-pipeline/blender/render_plate.py');
    const p = spawn(blender, ['-b', '--factory-startup', '--python-exit-code', '3', '-P', script, '--', root, work, plate], { stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (log += d));
    p.on('error', fail);
    p.on('close', (code) => (code === 0 ? ok() : fail(new Error(`Blender failed on ${plate}:\n${log.slice(-2500)}`))));
  });

/**
 * Fades the shadow out towards the image edge, so a plate can sit on any canvas
 * without a seam. Each side fades over all the space beside the solid objects,
 * up to a third of the image: a narrow band would show as a pale frame.
 */
async function beauty(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let [left, top, right, bottom] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] !== 255) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  const gaps = { left, top, right: w - 1 - right, bottom: h - 1 - bottom };
  const least = Math.min(w, h) * 0.05;
  for (const [side, gap] of Object.entries(gaps)) if (gap < least) throw new Error(`${path.basename(file)}: only ${gap} px of space on the ${side}; move the camera back`);
  const ease = (d, gap, length) => {
    // Two pixels are left for the antialiased edge of the object itself.
    const t = Math.min(1, Math.max(0, d / Math.min(gap - 2, length / 3)));
    return t * t * t * (t * (6 * t - 15) + 10);
  };
  const ex = Float32Array.from({ length: w }, (_, x) => ease(x, gaps.left, w) * ease(w - 1 - x, gaps.right, w));
  for (let y = 0; y < h; y++) {
    const ey = ease(y, gaps.top, h) * ease(h - 1 - y, gaps.bottom, h);
    for (let x = 0; x < w; x++) {
      const f = ex[x] * ey;
      if (f < 1) data[(y * w + x) * 4 + 3] = Math.round(data[(y * w + x) * 4 + 3] * f);
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 88, alphaQuality: 92, smartSubsample: true, effort: 6 }).toBuffer();
}

/** Coverage is 0 or 255 except on edges. Snapping the last two levels removes rounding noise. */
async function mask(file) {
  const { data, info } = await sharp(file).removeAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i++) data[i] = data[i] <= 2 ? 0 : data[i] >= 253 ? 255 : data[i];
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ lossless: true, effort: 6 }).toBuffer();
}

const record = async (dir, file, data) => {
  await writeFile(path.join(dir, file), data);
  return { file, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
};

for (const plate of wanted.length ? wanted : all) {
  const start = Date.now();
  if (!packOnly) await run(plate);
  const { engine, id, width, height, screens, camera } = JSON.parse(await readFile(path.join(work, `${plate}.json`), 'utf8'));
  const finishes = plate === 'trio' || plate === 'desk' ? ['silver', 'graphite'] : ['graphite', 'silver'];
  const dir = path.join(root, 'assets/plates', plate);
  await mkdir(dir, { recursive: true });
  const out = { $schema: '../../../schemas/plate.schema.json', schemaVersion: 1, id, version: '1.0.0', width, height, engine, beauty: {}, mask: undefined, screens, camera };
  for (const f of finishes) out.beauty[f] = await record(dir, `${f}.webp`, await beauty(path.join(work, `${plate}-${f}.png`)));
  out.mask = await record(dir, 'mask.webp', await mask(path.join(work, `${plate}-mask.png`)));
  await writeFile(path.join(dir, 'plate.json'), `${JSON.stringify(out, null, 2)}\n`);
  const kb = [...Object.values(out.beauty), out.mask].map((r) => `${r.file} ${Math.round(r.bytes / 1024)} KB`).join(', ');
  console.log(`${plate}: ${width}x${height}, ${kb}, ${Math.round((Date.now() - start) / 1000)} s`);
}
