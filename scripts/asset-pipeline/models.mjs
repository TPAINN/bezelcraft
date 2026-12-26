/**
 * Turns the device specs into GLB models.
 *   node scripts/asset-pipeline/models.mjs [device ...] [--blender <path>]
 *
 * Needs Blender 5 or newer. Each device gets:
 *   lod0.glb      full detail, core glTF 2.0 with no extensions, opens anywhere
 *   lod1.glb      light version for many devices on one page
 *   lod0.web.glb  full detail with meshopt compression, smallest download
 */
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMaterialsClearcoat, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { validateModel } from '../../packages/bezelcraft/src/node/model.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const at = args.indexOf('--blender');
const blender = at >= 0 ? args.splice(at, 2)[1] : (process.env.BLENDER ?? 'blender');
const all = (await readdir(path.join(root, 'catalog/devices'))).map((f) => f.replace('.json', ''));
const ids = args.length ? args : all;
const LIMIT = 1024 * 1024;

/** Positions to a thousandth of a millimetre and normals to 1/4096. More digits cannot be seen and make the package larger. */
const tidy = (doc) => {
  for (const [name, steps] of [['POSITION', 2 ** 20], ['NORMAL', 2 ** 12]]) {
    const all = new Set(doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).map((p) => p.getAttribute(name)).filter(Boolean));
    for (const a of all) a.setArray(a.getArray().map((v) => Math.round(v * steps) / steps));
  }
};

const work = await mkdtemp(path.join(os.tmpdir(), 'bezelcraft-models-'));
try {
  const run = spawnSync(blender, ['-b', '--factory-startup', '--python-exit-code', '3', '-P', path.join(root, 'scripts/asset-pipeline/blender/export_models.py'), '--', root, work, ...ids], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (run.error) throw new Error(`Could not start Blender (${run.error.message}). Set BLENDER or pass --blender <path>.`);
  if (run.status !== 0) throw new Error(`Blender failed:\n${(run.stdout + run.stderr).split('\n').filter((l) => /error|traceback|line \d+/i.test(l)).slice(-20).join('\n')}`);

  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMaterialsClearcoat, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  for (const id of ids) {
    const device = JSON.parse(await readFile(path.join(root, `catalog/devices/${id}.json`), 'utf8'));
    const dir = path.join(root, 'assets/devices', id, device.version);
    const models = [];
    for (const pose of device.poses) {
      const many = device.poses.length > 1;
      const name = many ? `${id}-${pose.id}` : id;
      if (!existsSync(path.join(work, `${name}.lod0.glb`))) continue;
      await mkdir(dir, { recursive: true });
      for (const [lod, web] of [[0, false], [1, false], [0, true]]) {
        const doc = await io.read(path.join(work, `${name}.lod${lod}.glb`));
        doc.setLogger(new Logger(Logger.Verbosity.WARN));
        for (const ext of doc.getRoot().listExtensionsUsed()) ext.dispose();
        const asset = doc.getRoot().getAsset();
        asset.generator = 'Bezelcraft asset pipeline';
        doc.getRoot().getDefaultScene()?.setName(name);
        // Keep attributes: the screen UVs look unused until someone adds a screenshot.
        await doc.transform(dedup(), tidy, weld(), prune({ keepAttributes: true }));
        if (web) await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeTexcoord: 14 }));
        const file = `${many ? `${pose.id}.` : ''}lod${lod}${web ? '.web' : ''}.glb`;
        const out = path.join(dir, file);
        await io.write(out, doc);
        const report = await validateModel(out);
        const bad = report.problems.filter((p) => p.severity === 'error');
        if (bad.length) throw new Error(`${id}/${file}: ${JSON.stringify(bad)}`);
        if (report.bytes > LIMIT) throw new Error(`${id}/${file} is ${report.bytes} bytes; the limit is ${LIMIT}`);
        const uv = report.screens.map((s) => s.node).join(',');
        models.push({ file, lod, ...(many ? { pose: pose.id } : {}), compression: web ? 'meshopt' : 'none', triangles: report.triangles, materials: report.materials, textures: report.textures });
        console.log(`${id.padEnd(20)} ${file.padEnd(20)} ${String(Math.round(report.bytes / 1024)).padStart(5)} KB ${String(report.triangles).padStart(7)} tris  ${report.materials} materials  screens: ${uv}${report.problems.length ? `  warnings: ${[...new Set(report.problems.map((p) => p.code))].join(', ')}` : ''}`);
      }
    }
    if (models.length) await writeFile(path.join(dir, 'models.json'), `${JSON.stringify(models, null, 1)}\n`);
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
