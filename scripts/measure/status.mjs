/** Turns the records into one verdict per device. Whatever is missing or out of date counts as open, never as passed. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const read = (root, file) => { const p = path.join(root, file); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {}; };
const EVIDENCE = ['published', 'drawing', 'chosen'];
const SIZE = (c) => EVIDENCE.includes(c.status) && !c.id.startsWith('screen.');
const SCREEN = (c) => c.id.startsWith('screen.');
/** The sides a reference record must cover, as seen by someone who looks at the screen. */
export const SIDES = ['front', 'back', 'left', 'right', 'top', 'bottom'];

/** Only a person who did not make the model can close this check. A separate AI reviewer finds faults, but does not count as one. One open complaint keeps it open. */
const sides = (looks) => {
  if (looks.some((l) => l.some((r) => r.result === 'fail'))) return 'fail';
  const all = (test) => looks.every((l) => l.some((r) => r.result === 'pass' && test(r)));
  return all((r) => r.reviewer === 'person') ? 'pass' : all((r) => r.reviewer === 'ai') ? 'ai' : all(() => true) ? 'self' : 'open';
};

export function accuracy(root) {
  const measured = read(root, 'references/measured.json');
  const review = read(root, 'references/review.json');
  const devices = read(root, 'catalog/registry.json').devices ?? [];
  return devices.filter((d) => d.category !== 'browser').map((d) => {
    const record = read(root, `references/devices/${d.id}.json`);
    const m = measured[d.id];
    const limit = ['laptop', 'desktop', 'tv'].includes(d.category) ? 0.5 : 0.1;
    const current = m?.version === d.version && d.poses.every((p) => m.poses[p] && d.files.some((f) => f.role === 'model' && f.lod === 0 && f.compression !== 'meshopt' && (f.pose ?? p) === p && f.sha256 === m.poses[p].sha256));
    const checks = current ? Object.values(m.poses).flatMap((p) => p.checks) : [];
    const passed = checks.filter((c) => c.pass).length;
    const size = checks.filter(SIZE);
    const screen = checks.filter(SCREEN);
    // A screen worked out from a rounded diagonal has a sure shape, but not a sure size.
    const sure = [/^screen\.(width|length)$/, /^screen\.height$/].every((k) => screen.some((c) => k.test(c.id) && c.tolerance <= limit));
    const known = screen.some((c) => /^screen\.(width|length)$/.test(c.id));
    const looks = d.poses.map((p) => review[d.id]?.poses?.[p]?.filter((r) => r.sha256 === m?.poses[p]?.sha256) ?? []);
    const status = {
      size: size.length && size.every((c) => c.pass) ? 'pass' : 'open',
      screen: !screen.length || !screen.every((c) => c.pass) ? 'open' : sure ? 'pass' : known ? 'shape' : 'estimate',
      sides: sides(looks),
      rights: review[d.id]?.rights?.result === 'pass' ? 'pass' : 'open',
    };
    return {
      id: d.id, name: d.name, category: d.category, version: d.version, poses: d.poses, limit, record, current,
      checks: checks.length, passed,
      worst: Math.max(0, ...size.filter((c) => c.status === 'published').map((c) => c.off ?? 0)),
      measuredAgainst: { published: checks.filter((c) => c.status === 'published').length, drawing: checks.filter((c) => c.status === 'drawing').length },
      // What the sources show of the real product. It says nothing about who looked at our model, so it does not change the verdict.
      evidence: Object.fromEntries(SIDES.map((s) => [s, record.sides?.[s]?.status ?? 'unknown'])),
      status,
      complete: Object.values(status).every((s) => s === 'pass'),
      review: review[d.id],
      details: current ? m.poses : {},
    };
  });
}

export const WORDS = {
  size: { pass: 'Within tolerance', open: 'Not measured yet' },
  screen: { pass: 'Size and shape', shape: 'Shape sure, size from a rounded diagonal', estimate: 'Estimated from photos', open: 'Not measured yet' },
  sides: { pass: 'Passed by a person who did not make it', ai: 'Passed by a separate AI, no person yet', self: 'Self-review only', fail: 'A reviewer found a fault', open: 'Not reviewed yet' },
  evidence: { confirmed: 'Confirmed', estimated: 'Estimated', unknown: 'Unknown' },
  rights: { pass: 'Original design, no marks', open: 'Not reviewed yet' },
};
