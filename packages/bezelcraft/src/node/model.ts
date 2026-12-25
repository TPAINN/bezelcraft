import { readFile, stat } from 'node:fs/promises';
import validator from 'gltf-validator';
import { BezelError } from '../core/errors.ts';
import { LIMITS } from './image.ts';

export interface ModelReport {
  ok: boolean;
  bytes: number;
  triangles: number;
  materials: number;
  textures: number;
  extensions: string[];
  /** Nodes or materials that can take a screenshot. */
  screens: { node: string; material: string; uv: 'ok' | 'missing' | 'out-of-range' }[];
  problems: { severity: 'error' | 'warning'; code: string; message: string }[];
}

interface Gltf {
  nodes?: { name?: string; mesh?: number }[];
  meshes?: { primitives: { attributes: Record<string, number>; material?: number; indices?: number; mode?: number }[] }[];
  materials?: { name?: string }[];
  textures?: unknown[];
  images?: { uri?: string }[];
  buffers?: { uri?: string; byteLength: number }[];
  accessors?: { count: number; min?: number[]; max?: number[]; normalized?: boolean; componentType: number }[];
  extensionsUsed?: string[];
}

/** Structural checks first, so a hostile file never reaches the full validator. */
export function parseGlb(data: Buffer): Gltf {
  if (data.length < 20 || data.readUInt32LE(0) !== 0x46546c67) throw new BezelError('E_INPUT', 'Not a binary glTF (.glb) file');
  if (data.readUInt32LE(4) !== 2) throw new BezelError('E_UNSUPPORTED', 'Only glTF 2.0 is supported');
  if (data.readUInt32LE(8) !== data.length) throw new BezelError('E_INPUT', 'GLB length does not match its header; the file is truncated or has extra data');
  const size = data.readUInt32LE(12);
  if (data.readUInt32LE(16) !== 0x4e4f534a || 20 + size > data.length) throw new BezelError('E_INPUT', 'GLB does not start with a valid JSON chunk');
  if (size > 16 * 1024 * 1024) throw new BezelError('E_LIMIT', 'GLB scene description is larger than 16 MB');
  try {
    return JSON.parse(data.toString('utf8', 20, 20 + size)) as Gltf;
  } catch (cause) {
    throw new BezelError('E_INPUT', 'GLB scene description is not valid JSON', { cause });
  }
}

export async function validateModel(file: string): Promise<ModelReport> {
  const { size } = await stat(file);
  if (size > LIMITS.modelBytes) throw new BezelError('E_LIMIT', `Model is ${(size / 1048576).toFixed(1)} MB; the limit is ${LIMITS.modelBytes / 1048576} MB`);
  const data = await readFile(file);
  const gltf = parseGlb(data);
  const problems: ModelReport['problems'] = [];
  for (const ref of [...(gltf.images ?? []), ...(gltf.buffers ?? [])]) {
    if (ref.uri && !ref.uri.startsWith('data:')) problems.push({ severity: 'error', code: 'EXTERNAL_REFERENCE', message: `References an outside file: ${ref.uri.slice(0, 80)}` });
  }
  let triangles = 0;
  const count = (i: number | undefined) => (i === undefined ? 0 : (gltf.accessors?.[i]?.count ?? 0));
  for (const node of gltf.nodes ?? []) {
    for (const p of node.mesh === undefined ? [] : (gltf.meshes?.[node.mesh]?.primitives ?? [])) {
      if ((p.mode ?? 4) === 4) triangles += (p.indices === undefined ? count(p.attributes.POSITION) : count(p.indices)) / 3;
    }
  }
  if (triangles > LIMITS.modelTriangles) throw new BezelError('E_LIMIT', `Model has ${Math.round(triangles)} triangles; the limit is ${LIMITS.modelTriangles}`);

  const screens: ModelReport['screens'] = [];
  for (const node of gltf.nodes ?? []) {
    for (const p of node.mesh === undefined ? [] : (gltf.meshes?.[node.mesh]?.primitives ?? [])) {
      const material = p.material === undefined ? '' : (gltf.materials?.[p.material]?.name ?? '');
      if (!/screen|display/i.test(material) && !/^screen/i.test(node.name ?? '')) continue;
      const uv = p.attributes.TEXCOORD_0 === undefined ? undefined : gltf.accessors?.[p.attributes.TEXCOORD_0];
      const scale = uv?.normalized ? (uv.componentType === 5123 ? 65535 : 255) : 1;
      const range = uv?.min && uv.max ? Math.max(...uv.max.map((v) => v / scale)) <= 1.001 && Math.min(...uv.min.map((v) => v / scale)) >= -0.001 : true;
      screens.push({ node: node.name ?? '', material, uv: !uv ? 'missing' : range ? 'ok' : 'out-of-range' });
    }
  }
  if (!screens.length) problems.push({ severity: 'warning', code: 'NO_SCREEN', message: 'No node or material named like a screen; a screenshot cannot be placed automatically' });
  for (const s of screens) if (s.uv !== 'ok') problems.push({ severity: 'error', code: 'SCREEN_UV', message: `Screen "${s.node}" has ${s.uv === 'missing' ? 'no UVs' : 'UVs outside 0..1'}` });

  const report = (await validator.validateBytes(new Uint8Array(data), { maxIssues: 50, externalResourceFunction: () => Promise.reject(new Error('external files are not read')) })) as { issues: { messages: { severity: number; code: string; message: string; pointer?: string }[] } };
  for (const m of report.issues.messages) {
    if (m.severity <= 1) problems.push({ severity: m.severity === 0 ? 'error' : 'warning', code: m.code, message: `${m.message}${m.pointer ? ` (${m.pointer})` : ''}` });
  }
  return {
    ok: !problems.some((p) => p.severity === 'error'),
    bytes: size,
    triangles: Math.round(triangles),
    materials: gltf.materials?.length ?? 0,
    textures: gltf.textures?.length ?? 0,
    extensions: gltf.extensionsUsed ?? [],
    screens,
    problems,
  };
}
