/**
 * Captures the fictional demo app at every device's own viewport, using the
 * same `capture` function people get from bezelcraft-live.
 *   node --conditions=bezelcraft-source scripts/demo-shots.mjs [device ...]
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Catalog } from 'bezelcraft';
import { capture } from 'bezelcraft-live';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'examples/demo-app');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  const name = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
  const body = /^[\w.-]+$/.test(name) ? await readFile(path.join(app, name)).catch(() => undefined) : undefined;
  if (!body) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(name)] ?? 'application/octet-stream' }).end(body);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/`;
const catalog = await Catalog.open(root);
const query = { 'tv-55': '?view=tv', ereader: '?view=reader', 'watch-round': '?round' };
const only = process.argv.slice(2);
const jobs = [];
for (const d of catalog.registry.devices) {
  if (only.length && !only.includes(d.id)) continue;
  for (const pose of d.poses) jobs.push({ id: d.id, pose, name: d.poses.length > 1 ? `${d.id}-${pose}` : d.id });
}
for (const id of ['phone-slim', 'laptop-studio', 'browser-window']) if (!only.length || only.includes(id)) jobs.push({ id, name: `${id}-dark`, colorScheme: 'dark' });
try {
  // Three at a time keeps memory reasonable on small machines.
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let job; (job = jobs.shift()); ) {
      const r = await capture({ url: base + (query[job.id] ?? ''), out: `examples/screens/${job.name}.png`, root, device: await catalog.device(job.id), pose: job.pose, colorScheme: job.colorScheme, overwrite: true });
      console.log(`${r.path}  ${r.width}x${r.height}`);
    }
  }));
} finally {
  server.close();
}
