/**
 * Copies the registry, assets and rendered media into public/, so the built
 * site is also a complete static registry that `bezelcraft fetch` can read.
 * public/ is generated; edit the originals at the repository root.
 */
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(app, '../..');
const out = path.join(app, 'public');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const copy = (from, to = from) => cp(path.join(root, from), path.join(out, to), { recursive: true });
await Promise.all([
  copy('catalog'),
  copy('schemas'),
  copy('assets/devices'),
  copy('media/views'),
  copy('media/sides'),
  copy('media/scenes'),
  copy('media/site'),
  copy('examples/recipes', 'recipes'),
  copy('examples/screens', 'screens'),
]);
for (const f of await readdir(path.join(app, 'static'))) await cp(path.join(app, 'static', f), path.join(out, f), { recursive: true });
console.log('Synced registry, assets and media into public/');
