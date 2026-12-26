/**
 * Measures every 3D model and compares it with the reference records.
 *   node scripts/measure.mjs [device ...] [--brief] [--blender <path>] [--write]
 *
 * --blender also measures the editable sources, straight from Blender without the glTF export.
 * --write   saves references/measured.json, which the tests and the docs read. Needs --blender.
 * Ends with exit code 1 when anything is outside its tolerance.
 */
import { spawnSync } from 'node:child_process';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareDevice, difference } from './measure/compare.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n) && args.splice(args.indexOf(n), 1).length > 0;
const [write, brief] = [flag('--write'), flag('--brief')];
const at = args.indexOf('--blender');
const blender = at >= 0 ? args.splice(at, 2)[1] : undefined;
const known = (await readdir(path.join(root, 'references/devices'))).map((f) => f.replace('.json', ''));
const unknown = args.filter((a) => !known.includes(a));
if (unknown.length) throw new Error(`No reference record for ${unknown.join(', ')}`);
if (write && (!blender || args.length)) throw new Error('--write needs --blender and all devices');
const ids = args.length ? args : known;

const dumps = path.join(root, '.cache/sources');
if (blender) {
  const files = (await readdir(path.join(root, 'assets/sources'))).filter((f) => f.endsWith('.blend') && ids.some((id) => f.startsWith(id)));
  const run = spawnSync(blender, ['-b', '--factory-startup', '--python-exit-code', '3', '-P', path.join(root, 'scripts/asset-pipeline/blender/dump_sources.py'), '--', dumps, ...files.map((f) => path.join(root, 'assets/sources', f))], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (run.status !== 0) throw new Error(`Blender failed: ${run.error?.message ?? (run.stdout + run.stderr).slice(-1500)}`);
}

const out = {};
let bad = 0;
for (const id of ids) {
  const result = await compareDevice(root, id);
  out[id] = result;
  for (const [pose, r] of Object.entries(result.poses)) {
    // The light and the compressed model, and the Blender source, must have the size of the measured one.
    r.others = { lod1: await difference(root, id, pose, { lod: 1 }), web: await difference(root, id, pose, { web: true }), ...(blender ? { source: await difference(root, id, pose, { dump: dumps }) } : {}) };
    const limit = result.limit;
    for (const [name, o] of Object.entries(r.others)) r.checks.push({ id: `same.${name}`, got: o.off, want: 0, off: o.off, tolerance: name === 'source' ? 0.01 : limit, status: 'own files', pass: o.off <= (name === 'source' ? 0.01 : limit) });
    const failed = r.checks.filter((c) => !c.pass);
    bad += failed.length;
    console.log(`${brief ? '' : '\n'}${`${id} ${pose}`.padEnd(28)} ${String(r.checks.length - failed.length).padStart(3)} within tolerance, ${failed.length} outside`);
    for (const c of brief ? failed : r.checks) console.log(`  ${c.pass ? 'ok ' : 'NO '} ${c.id.padEnd(18)} ${c.got === undefined ? '      -' : c.got.toFixed(3).padStart(9)}  ${c.want === undefined ? '' : `reference ${String(c.want).padStart(8)}  allowed ${c.tolerance}`}  ${c.status}`);
  }
}
if (write) await writeFile(path.join(root, 'references/measured.json'), `${JSON.stringify(publicView(out), null, 1)}\n`);
console.log(`\n${bad} outside tolerance`);
process.exitCode = bad ? 1 : 0;

/** Leaves out the numbers of private readings: only whether the model is within tolerance. */
function publicView(all) {
  const round = (v) => (v === undefined ? undefined : +v.toFixed(3));
  const check = ({ id, got, want, off, tolerance, status, pass }) => (status === 'drawing' ? { id, status, tolerance, pass } : { id, status, got: round(got), want, off: round(off), tolerance, pass });
  return Object.fromEntries(Object.entries(all).map(([id, d]) => [id, { version: d.version, poses: Object.fromEntries(Object.entries(d.poses).map(([p, r]) => [p, { model: r.model, sha256: r.sha256, checks: r.checks.map(check), alsoMeasured: r.unlisted }])) }]));
}
