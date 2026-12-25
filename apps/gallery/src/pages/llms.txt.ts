import type { APIRoute } from 'astro';
import { categoryName, devices, presets, url } from '../lib/data.ts';
import { pages } from '../lib/docs.ts';

export const GET: APIRoute = () => new Response(`# Bezelcraft

> Open, unbranded device frames and 3D models, and a local command-line tool that puts screenshots into them. No uploads. Devices are CC0, code is MIT.

Render: bezelcraft render --device phone-slim --screen shot.png --out mockup.png --json
Check the screenshot size first: bezelcraft inspect phone-slim --json
Not published on npm yet: in a clone, use "npm run bezelcraft --" for "bezelcraft".

## Docs
${pages.map((p) => `- [${p.data.title}](${url(`docs/${p.id}/`)}): ${p.data.description}`).join('\n')}

## Data
- [Registry](${url('catalog/registry.json')}): every device, preset and file with size and SHA-256
- [Paged list](${url('catalog/pages/1.json')}): 12 devices a page; follow "next"
- [Schemas](${url('schemas/recipe.schema.json')}): recipe, also device.schema.json and preset.schema.json

## Devices
${devices.map((d) => `- [${d.id}](${url(`catalog/devices/${d.id}.json`)}): ${d.name}. ${categoryName(d.category)}, ${d.screens.map((s) => s.aspectLabel).join(' and ')}, ${d.renderers.join(', ')}`).join('\n')}

## Scenes
${presets.map((p) => `- ${p.id} (${p.renderer}): ${p.summary} Slots: ${p.slots.map((s) => s.id + (s.optional ? '?' : '')).join(', ')}`).join('\n')}
`);
