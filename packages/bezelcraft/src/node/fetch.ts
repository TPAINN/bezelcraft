import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { BezelError } from '../core/errors.ts';
import type { RegistryDevice, RegistryFile } from '../core/schema.ts';
import { packageInfo, sha256, type Catalog } from './catalog.ts';
import { creditsText } from './credits.ts';
import { display, resolveOutput, writeOutput } from './paths.ts';

export interface FetchOptions {
  root?: string;
  /** Folder to save into, inside `root`. */
  out: string;
  format?: 'svg' | 'glb' | 'webp' | undefined;
  mask?: boolean | undefined;
  lod?: number | undefined;
  finish?: string | undefined;
  pose?: string | undefined;
  /** Origin that hosts released assets. Only used for files that are not bundled. */
  registry?: string | undefined;
  overwrite?: boolean | undefined;
  signal?: AbortSignal | undefined;
}

export interface FetchResult {
  device: string;
  file: { path: string; bytes: number; sha256: string; format: string; lod?: number };
  source: 'bundled' | 'registry';
  license: string;
  credits?: string;
}

export async function fetchAsset(catalog: Catalog, ref: string, options: FetchOptions): Promise<FetchResult> {
  const root = path.resolve(options.root ?? process.cwd());
  const entry = catalog.entry(ref);
  const device = await catalog.device(ref);
  const format = options.format ?? 'svg';
  const pose = options.pose ?? device.poses[0]!.id;
  if (format === 'svg' && entry.only3d.includes(pose)) throw new BezelError('E_UNSUPPORTED', `${entry.id} has no flat frame for the pose "${pose}"`, { hint: 'Fetch it with --format glb, or choose another pose.' });
  const want =
    format === 'glb' ? { role: 'model' as const, lod: options.lod ?? 1, ...(entry.files.some((f) => f.role === 'model' && f.pose) ? { pose } : {}) }
    : format === 'webp' ? { role: 'thumbnail' as const }
    : options.mask ? { role: 'mask' as const, pose }
    : { role: 'frame' as const, pose, finish: options.finish ?? device.finishes[0]!.id };
  const record = catalog.file(entry, want);
  const { data, source } = await load(catalog, record, options);
  const name = `${entry.id}-${path.posix.basename(record.path)}`;
  const target = await resolveOutput(root, path.join(options.out, name), options.overwrite ?? false);
  await writeOutput(target, data, options.overwrite ?? false);
  let credits: string | undefined;
  if (device.provenance.attributionRequired) {
    credits = `${target}.credits.txt`;
    const p = device.provenance;
    await writeOutput(credits, creditsText([{ asset: entry.id, name: entry.name, author: p.author, license: p.license, licenseUrl: p.licenseUrl, source: p.sourceUrl, required: true, ...(p.credit ? { credit: p.credit } : {}) }]), true);
  }
  return {
    device: `${entry.id}@${entry.version}`,
    file: { path: display(root, target), bytes: data.length, sha256: record.sha256, format: record.format, ...(record.lod === undefined ? {} : { lod: record.lod }) },
    source,
    license: entry.license,
    ...(credits ? { credits: display(root, credits) } : {}),
  };
}

async function load(catalog: Catalog, record: RegistryFile, options: FetchOptions): Promise<{ data: Buffer; source: 'bundled' | 'registry' }> {
  const local = await readFile(path.join(catalog.root, record.path)).catch(() => undefined);
  const verify = (data: Buffer, where: string) => {
    if (data.length !== record.bytes || sha256(data) !== record.sha256) throw new BezelError('E_INTEGRITY', `${where} copy of ${path.posix.basename(record.path)} does not match its recorded checksum`, { hint: 'Nothing was saved. Try again, or report it if it keeps happening.' });
    return data;
  };
  if (local) return { data: verify(local, 'Bundled'), source: 'bundled' };

  const base = options.registry ?? (await packageInfo()).registryBase;
  if (!base) {
    throw new BezelError('E_NETWORK', `${path.posix.basename(record.path)} is not bundled and this build has no asset host configured`, { hint: 'Pass --registry <https url>, or run from a clone of the repository, which contains every asset.' });
  }
  return { data: verify(await download(base, record, options.signal), 'Downloaded'), source: 'registry' };
}

async function download(base: string, record: RegistryFile, signal?: AbortSignal): Promise<Buffer> {
  let origin: URL;
  try {
    origin = new URL(base.endsWith('/') ? base : `${base}/`);
  } catch {
    throw new BezelError('E_USAGE', `Registry address is not a URL: ${base}`);
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && loopback)) throw new BezelError('E_USAGE', 'Registry address must use https');
  const url = new URL(record.path, origin);
  const timeout = AbortSignal.timeout(60_000);
  let response: Response;
  try {
    // A redirect could point anywhere, so it is an error rather than followed.
    response = await fetch(url, { redirect: 'error', credentials: 'omit', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  } catch (cause) {
    if (signal?.aborted) throw new BezelError('E_CANCELLED', 'Download cancelled');
    throw new BezelError('E_NETWORK', `Could not download from ${url.host}`, { cause, hint: 'Check the connection. Frames, presets and studio scenes work offline.' });
  }
  if (!response.ok || !response.body) throw new BezelError('E_NETWORK', `${url.host} answered ${response.status} for ${record.path}`);
  // The registry says how big the file is, so anything longer is stopped early.
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > record.bytes) throw new BezelError('E_INTEGRITY', `${url.host} sent more data than ${path.posix.basename(record.path)} should contain`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export type { RegistryDevice };
