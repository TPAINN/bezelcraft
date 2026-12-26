/**
 * Notes that someone has looked at every side of a device. The note holds for the exact model file only.
 *   node scripts/review.mjs <device|all> --by <who> --result pass|fail [--reviewer person|ai] [--pose id] [--note text] [--rights]
 *
 * --reviewer  set it only if the reviewer did not make the model. Only "person" closes the check
 * --rights    notes the check for marks, names and copied artwork instead
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values: v, positionals: [which] } = parseArgs({ allowPositionals: true, options: { by: { type: 'string' }, result: { type: 'string' }, note: { type: 'string' }, pose: { type: 'string' }, date: { type: 'string' }, reviewer: { type: 'string' }, rights: { type: 'boolean' } } });
if (!which || !v.by || !['pass', 'fail'].includes(v.result) || ![undefined, 'person', 'ai'].includes(v.reviewer)) throw new Error('Usage: review.mjs <device|all> --by <who> --result pass|fail');
const file = path.join(root, 'references/review.json');
const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const measured = JSON.parse(readFileSync(path.join(root, 'references/measured.json'), 'utf8'));
const ids = which === 'all' ? Object.keys(measured) : [which];
const entry = { by: v.by, date: v.date ?? new Date().toISOString().slice(0, 10), result: v.result, ...(v.reviewer ? { reviewer: v.reviewer } : {}), ...(v.note ? { note: v.note } : {}) };
for (const id of ids) {
  if (!measured[id]) throw new Error(`${id} has not been measured`);
  const d = (all[id] ??= { poses: {} });
  if (v.rights) { d.rights = entry; continue; }
  for (const [pose, m] of Object.entries(measured[id].poses)) {
    if (v.pose && v.pose !== pose) continue;
    d.poses[pose] = [...(d.poses[pose] ?? []).filter((r) => r.sha256 === m.sha256 && r.by !== v.by), { ...entry, sha256: m.sha256 }];
  }
}
writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(all).sort()), null, 1)}\n`);
console.log(`Noted for ${ids.length} device${ids.length === 1 ? '' : 's'}`);
