import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { Catalog, packageInfo } from './catalog.ts';
import { render } from './render.ts';

export interface DoctorReport {
  ok: boolean;
  version: string;
  node: string;
  platform: string;
  checks: { name: string; ok: boolean; detail: string; optional?: boolean }[];
}

/** 22.18 is the oldest Node.js the packages are tested with. */
export function supportsNode(version: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  return major > 22 || (major === 22 && minor >= 18);
}

/** Proves the install by rendering, rather than by looking for files. Uses no network. */
export async function doctor(): Promise<DoctorReport> {
  const checks: DoctorReport['checks'] = [];
  const run = async (name: string, fn: () => Promise<string>, optional = false) => {
    try {
      checks.push({ name, ok: true, detail: await fn(), ...(optional ? { optional } : {}) });
    } catch (error) {
      checks.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error), ...(optional ? { optional } : {}) });
    }
  };
  await run('Node.js', async () => {
    if (!supportsNode(process.versions.node)) throw new Error(`Node 22.18 or later is needed, found ${process.version}`);
    return process.version;
  });
  let catalog: Catalog | undefined;
  await run('Catalog', async () => {
    catalog = await Catalog.open();
    return `${catalog.registry.devices.length} devices, ${catalog.registry.presets.length} presets`;
  });
  const dir = await mkdtemp(path.join(tmpdir(), 'bezelcraft-'));
  try {
    await writeFile(path.join(dir, 'shot.png'), await sharp({ create: { width: 390, height: 845, channels: 3, background: '#3355ff' } }).png().toBuffer());
    for (const renderer of ['flat', 'studio'] as const) {
      const preset = catalog?.registry.presets.find((p) => p.renderer === renderer);
      if (!preset) continue;
      await run(`${renderer === 'flat' ? 'Flat' : 'Studio'} render`, async () => {
        const devices = preset.slots.map((s) => ({ slot: s.id, screen: { src: 'shot.png' } }));
        const r = await render({ root: dir, out: `${renderer}.png`, recipe: { recipeVersion: 1, preset: preset.id, devices, output: { width: 640 } }, catalog: catalog! });
        return `${r.output.width}x${r.output.height} in ${r.ms} ms`;
      });
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  await run('Live 3D (optional)', async () => {
    const live = (await import('bezelcraft-live' as string).catch(() => {
      throw new Error('Not installed. Only needed for free camera angles: npm install bezelcraft-live');
    })) as { probe(): Promise<string> };
    return live.probe();
  }, true);
  const { version } = await packageInfo();
  return { ok: checks.every((c) => c.ok || c.optional), version, node: process.version, platform: `${process.platform}-${process.arch}`, checks };
}
