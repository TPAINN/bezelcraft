/**
 * Photographs of the models with Blender: the README pictures, the avatar and the social preview.
 *   node scripts/asset-pipeline/brand.mjs [hero|camera|crown|keys|mark ...] [--blender <path>] [--draft] [--pack-only]
 *
 * Raw renders stay in .cache/brand, so packing can be repeated without Blender.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const at = args.indexOf('--blender');
const blender = at >= 0 ? args.splice(at, 2)[1] : (process.env.BLENDER ?? 'blender');
const all = ['hero', 'camera', 'crown', 'keys', 'mark'];
const named = args.filter((a) => !a.startsWith('--'));
for (const n of named) if (!all.includes(n)) throw new Error(`Unknown photograph "${n}". Available: ${all.join(', ')}`);
const raw = path.join(root, '.cache/brand');
const out = path.join(root, 'media/brand');
await mkdir(raw, { recursive: true });

const save = async (file, image) => {
  await image.toFile(path.join(out, file));
  console.log(`media/brand/${file}  ${Math.round((await stat(path.join(out, file))).size / 1024)} KB`);
};

for (const shot of named.length ? named : all) {
  if (!args.includes('--pack-only')) {
    const script = path.join(root, 'scripts/asset-pipeline/blender/brand_shots.py');
    const run = spawnSync(blender, ['-b', '--factory-startup', '--python-exit-code', '3', '-P', script, '--', root, raw, shot, ...(args.includes('--draft') ? ['--draft'] : [])], { encoding: 'utf8' });
    if (run.error) throw run.error;
    if (run.status !== 0) throw new Error(`Blender failed on ${shot}:\n${(run.stdout + run.stderr).slice(-2500)}`);
  }
  const file = path.join(raw, `${shot}.png`);
  // The mark fills the avatar, because GitHub shows it as small as 20 pixels.
  if (shot === 'mark') await save('avatar.png', sharp(file).extract({ left: 144, top: 156, width: 880, height: 880 }).resize(512, 512).png({ palette: true, quality: 92, effort: 10 }));
  else await save(`${shot}.webp`, sharp(file).webp({ quality: 86, smartSubsample: true, effort: 6 }));
}
