import type { APIRoute } from 'astro';
import { catalog, devices, thumb, url } from '../../../lib/data.ts';
import { deviceSummary } from 'bezelcraft';

const SIZE = 12;
const pages = Math.ceil(devices.length / SIZE);
export const getStaticPaths = () => Array.from({ length: pages }, (_, i) => ({ params: { page: String(i + 1) } }));

/** A paged list for tools that should not load the whole registry. */
export const GET: APIRoute = ({ params }) => {
  const page = Number(params.page);
  const items = catalog.registry.devices.slice((page - 1) * SIZE, page * SIZE);
  return new Response(JSON.stringify({
    page, pages, total: devices.length,
    next: page < pages ? url(`catalog/pages/${page + 1}.json`) : null,
    devices: items.map((d) => ({ ...deviceSummary(d), page: url(`devices/${d.id}/`), manifest: url(`catalog/devices/${d.id}.json`), thumbnail: thumb(d), files: d.files.map((f) => ({ role: f.role, format: f.format, bytes: f.bytes, sha256: f.sha256, url: url(f.path) })) })),
  }));
};
