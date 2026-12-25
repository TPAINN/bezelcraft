import type { Device } from '../core/schema.ts';

export interface Credit {
  asset: string;
  name: string;
  author: string;
  license: string;
  licenseUrl: string;
  source: string;
  required: boolean;
  credit?: string;
}

export function creditsFor(devices: Device[]): Credit[] {
  const seen = new Map<string, Credit>();
  for (const d of devices) {
    seen.set(d.id, {
      asset: `${d.id}@${d.version}`,
      name: d.name,
      author: d.provenance.author,
      license: d.provenance.license,
      licenseUrl: d.provenance.licenseUrl,
      source: d.provenance.sourceUrl,
      required: d.provenance.attributionRequired,
      ...(d.provenance.credit ? { credit: d.provenance.credit } : {}),
    });
  }
  return [...seen.values()];
}

export function creditsText(items: Credit[]): string {
  const need = items.filter((c) => c.required);
  if (!need.length) return 'No attribution is required for the assets in this image.\n';
  return `Credits required for this image. Show them wherever the image is published.\n\n${need.map((c) => `${c.credit}\n  Licence: ${c.license} ${c.licenseUrl}\n  Source: ${c.source}`).join('\n\n')}\n`;
}
