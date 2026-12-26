/** Link previews. Chat apps put a transparent picture on black, so each device gets the page's own ground. */
import path from 'node:path';
import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { devices, root, viewName } from '../../lib/data.ts';

export const getStaticPaths = () => devices.map((d) => ({ params: { id: d.id }, props: { d } }));
export const GET: APIRoute = async ({ props }) => {
  const { d } = props;
  const file = d.renderers.includes('live') ? viewName(d, d.poses[0], 'angle') : d.files.find((f: { role: string }) => f.role === 'thumbnail').path;
  const device = await sharp(path.join(root, file)).trim().resize(1040, 520, { fit: 'inside' }).toBuffer();
  const card = await sharp({ create: { width: 1200, height: 630, channels: 3, background: '#f0f0ec' } }).composite([{ input: device }]).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
  return new Response(new Uint8Array(card), { headers: { 'content-type': 'image/jpeg' } });
};
