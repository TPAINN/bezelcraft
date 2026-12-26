/**
 * Captures the five fictional demo apps at every device's own viewport, using the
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
// Each picture: file name, page, and what differs from the device's default.
const pages = {
  // Tern, tides for swimmers.
  'phone-slim': 'index.html',
  'phone-slim-dark': ['index.html', { device: 'phone-slim', colorScheme: 'dark' }],
  'phone-standard-tern': ['index.html', { device: 'phone-standard' }],
  'tablet-11': 'index.html',
  'laptop-thin': 'index.html',
  'laptop-thin-dark': ['index.html', { device: 'laptop-thin', colorScheme: 'dark' }],
  ereader: 'index.html?view=reader',
  // The same devices with other products, for scenes whose devices are fixed.
  'phone-slim-kiln': ['kiln.html', { device: 'phone-slim' }],
  'tablet-11-kiln': ['kiln.html', { device: 'tablet-11' }],
  'phone-slim-crate': ['crate.html?bar=54', { device: 'phone-slim' }],
  'tablet-11-crate': ['crate.html', { device: 'tablet-11' }],
  'laptop-thin-crate': ['crate.html', { device: 'laptop-thin' }],
  'tablet-11-dark': ['index.html', { device: 'tablet-11', colorScheme: 'dark' }],
  // Kilnhouse, a dark dashboard for pottery studios.
  'phone-max': 'kiln.html',
  'tablet-13': 'kiln.html',
  'laptop-studio': 'kiln.html',
  'desktop-aio': 'kiln.html',
  'monitor-ultrawide': 'kiln.html',
  'browser-window-dark': ['kiln.html', { device: 'browser-window' }],
  'watch-round': 'kiln.html?view=watch',
  // Owl, night bus departures. The layout knows where the phone folds.
  'phone-compact': 'owl.html?bar=70&lead=38',
  'phone-flip-open': ['owl.html?view=ride&bar=62', { device: 'phone-flip', pose: 'open' }],
  'phone-flip-half': ['owl.html?view=ride&bar=62', { device: 'phone-flip', pose: 'half' }],
  'phone-flip-closed': ['owl.html?view=cover', { device: 'phone-flip', pose: 'closed' }],
  'watch-square': 'owl.html?view=watch',
  'tv-55': 'owl.html?view=tv',
  // Crate, a greengrocer.
  'phone-standard': 'crate.html?bar=62',
  'phone-classic': 'crate.html?card=150',
  'phone-fold-open': ['crate.html?view=fold', { device: 'phone-fold', pose: 'open' }],
  'phone-fold-book': ['crate.html?view=fold', { device: 'phone-fold', pose: 'book' }],
  'phone-fold-closed': ['crate.html?bar=54', { device: 'phone-fold', pose: 'closed' }],
  'tablet-mini': 'crate.html',
  'browser-window': 'crate.html',
  'laptop-convertible-laptop': ['crate.html', { device: 'laptop-convertible', pose: 'laptop' }],
  // Sixteen, a step sequencer for wide screens.
  'phone-max-landscape': ['steps.html?pad=64', { device: 'phone-max', orientation: 'landscape' }],
  'tablet-11-landscape': ['steps.html?rows=8', { device: 'tablet-11', orientation: 'landscape' }],
  'laptop-convertible-tent': ['steps.html?rows=8&u=.82', { device: 'laptop-convertible', pose: 'tent' }],
  'monitor-27': 'steps.html?rows=8&mix&u=.82',
};
const only = process.argv.slice(2);
const jobs = Object.entries(pages).map(([name, page]) => {
  const [url, options] = Array.isArray(page) ? page : [page, {}];
  return { name, url, device: name, ...options };
}).filter((job) => !only.length || only.includes(job.name) || only.includes(job.device));
for (const d of catalog.registry.devices) for (const pose of d.poses) if (!pages[d.poses.length > 1 ? `${d.id}-${pose}` : d.id]) throw new Error(`No demo page for ${d.id} ${pose}`);
try {
  // Three at a time keeps memory reasonable on small machines.
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let job; (job = jobs.shift()); ) {
      const r = await capture({ url: base + job.url, out: `examples/screens/${job.name}.png`, root, device: await catalog.device(job.device), pose: job.pose, orientation: job.orientation, colorScheme: job.colorScheme, overwrite: true });
      console.log(`${r.path}  ${r.width}x${r.height}`);
    }
  }));
} finally {
  server.close();
}
