/**
 * The devices must have the size their records claim. Every model is measured again
 * here from its triangles, and the measuring itself is tested with altered models.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';
import { Document, NodeIO, type Accessor, type Node } from '@gltf-transform/core';
import { compareDevice, difference, limitFor } from '../scripts/measure/compare.mjs';
import { extent, load } from '../scripts/measure/model.mjs';
import { SIDES, accuracy } from '../scripts/measure/status.mjs';
import { cleaned, repo } from './helpers.ts';

type Check = { id: string; status: string; tolerance: number; pass: boolean; got?: number; want?: number | string; off?: number };
const json = async (rel: string, base = repo) => JSON.parse(await readFile(path.join(base, rel), 'utf8'));
const registry = await json('catalog/registry.json');
const physical = registry.devices.filter((d: { category: string }) => d.category !== 'browser');
const measured = await json('references/measured.json');
const failed = (checks: Check[]) => checks.filter((c) => !c.pass).map((c) => `${c.id}: ${c.got} instead of ${c.want}`);

/** A small copy of the repository with one device in it, to try out altered files. */
async function copyOf(id: string) {
  await mkdir(path.join(repo, '.cache'), { recursive: true });
  const dir = await mkdtemp(path.join(repo, '.cache/fidelity-'));
  const { version } = physical.find((d: { id: string }) => d.id === id);
  await Promise.all(['catalog/devices', 'references/devices'].map((d) => mkdir(path.join(dir, d), { recursive: true })));
  await copyFile(path.join(repo, `catalog/devices/${id}.json`), path.join(dir, `catalog/devices/${id}.json`));
  await copyFile(path.join(repo, `references/devices/${id}.json`), path.join(dir, `references/devices/${id}.json`));
  await writeFile(path.join(dir, 'catalog/registry.json'), JSON.stringify({ devices: registry.devices.filter((d: { id: string }) => d.id === id) }));
  await writeFile(path.join(dir, 'references/measured.json'), JSON.stringify({ [id]: measured[id] }));
  await cp(path.join(repo, `assets/devices/${id}/${version}`), path.join(dir, `assets/devices/${id}/${version}`), { recursive: true });
  const model = path.join(dir, `assets/devices/${id}/${version}/lod0.glb`);
  return {
    dir, model,
    alter: async (change: (doc: Document) => void) => { const io = new NodeIO(); const doc = await io.read(model); change(doc); await io.write(model, doc); },
    [Symbol.asyncDispose]: () => rm(dir, { recursive: true, force: true, maxRetries: 5 }),
  };
}
const screenUv = (doc: Document): Accessor => doc.getRoot().listNodes().find((n: Node) => n.getName().startsWith('screen_'))!.getMesh()!.listPrimitives()[0]!.getAttribute('TEXCOORD_0')!;
const moveUv = (uv: Accessor, to: (u: number, v: number) => [number, number]) => { for (let i = 0; i < uv.getCount(); i++) { const [u, v] = uv.getElement(i, []) as [number, number]; uv.setElement(i, to(u, v)); } };

describe('reference records', () => {
  test('every device with hardware has one, and nothing else does', async () => {
    const records = (await readdir(path.join(repo, 'references/devices'))).map((f) => f.replace('.json', '')).sort();
    assert.deepEqual(records, physical.map((d: { id: string }) => d.id).sort());
    assert.deepEqual(Object.keys(measured).sort(), records);
  });

  test('every number has a source and an honest tolerance', async () => {
    for (const d of physical) {
      const r = await json(`references/devices/${d.id}.json`);
      assert.ok(r.benchmark.product && r.benchmark.year && r.different.length, d.id);
      assert.ok(r.sources.length && r.sources.every((s: { url: string; opened: string }) => s.url.startsWith('https://') && /^\d{4}-\d\d-\d\d$/.test(s.opened)), `${d.id}: source or date missing`);
      assert.deepEqual(Object.keys(r.poses).sort(), [...d.poses].sort(), `${d.id}: poses`);
      for (const [pose, values] of Object.entries<Record<string, { status: string; mm?: number; tolerance?: number; note?: string; min?: number }>>(r.poses)) for (const [key, v] of Object.entries(values)) {
        const name = `${d.id} ${pose} ${key}`;
        assert.ok(['published', 'derived', 'chosen'].includes(v.status), `${name}: status ${v.status}`);
        // A published size may not get a wider tolerance than the limit for its class. A range is a real adjustment range.
        // The radius of a curve is a length of metres. 0.2 percent of it moves the edge of the screen by less than 0.1 mm.
        if (key === 'screen.curve') { assert.ok(v.tolerance! <= 0.002 * v.mm!, name); continue; }
        if (v.status === 'published' && v.min === undefined) assert.ok(v.tolerance! <= limitFor(d), `${name}: ${v.tolerance} mm is too generous`);
        if (key !== 'hinge.angle' && v.status !== 'published' && v.tolerance! > limitFor(d)) assert.ok(v.note, `${name}: a wide tolerance needs its reason`);
      }
    }
  });

  test('every side of every device says what a source shows, or that nobody knows', async () => {
    type Side = { status: string; sources: string[]; shows?: string; ours?: string; unknown?: string };
    assert.deepEqual(SIDES, ['front', 'back', 'left', 'right', 'top', 'bottom']);
    for (const d of physical) {
      const r = await json(`references/devices/${d.id}.json`);
      assert.deepEqual(Object.keys(r.sides ?? {}).sort(), [...SIDES].sort(), `${d.id}: needs exactly the six sides`);
      const known = new Set(r.sources.map((s: { id: string }) => s.id));
      assert.equal(known.size, r.sources.length, `${d.id}: two sources share an id`);
      for (const [side, v] of Object.entries<Side>(r.sides)) {
        const name = `${d.id} ${side}`;
        assert.ok(['confirmed', 'estimated', 'unknown'].includes(v.status), `${name}: status ${v.status}`);
        assert.deepEqual(Object.keys(v).filter((k) => !['status', 'sources', 'shows', 'ours', 'unknown'].includes(k)), [], name);
        for (const k of ['shows', 'ours', 'unknown'] as const) if (k in v) assert.match(v[k]!, /^[A-Z][^|\n]+\.$/, `${name}: ${k} must be one line of plain sentences`);
        assert.deepEqual(v.sources.filter((s) => !known.has(s)), [], `${name}: source is not in the list`);
        // A side may only be called known with a source, and an open one must say what is missing.
        if (v.status === 'unknown') assert.ok(!v.shows && !v.sources.length, `${name}: unknown, but it names a source`);
        else assert.ok(v.shows && v.sources.length, `${name}: ${v.status} without a source or without what it shows`);
        if (v.status !== 'confirmed') assert.ok(v.unknown, `${name}: say what is still open`);
        // Drawings may not be republished, so no size from them may slip into the text.
        assert.doesNotMatch([v.shows, v.ours, v.unknown].join(' '), /\d\s?mm\b/, `${name}: sizes belong under poses, with a source`);
      }
      const { evidence } = accuracy(repo).find((x) => x.id === d.id)!;
      assert.deepEqual(evidence, Object.fromEntries(SIDES.map((s) => [s, r.sides[s].status])), d.id);
    }
  });

  test('nothing private or copied is stored with them', async () => {
    const files = await readdir(path.join(repo, 'references'), { recursive: true });
    assert.deepEqual(files.filter((f) => !f.startsWith('private') && !/^devices$|\.(json|md)$/.test(f)), []);
    assert.match(await readFile(path.join(repo, '.gitignore'), 'utf8'), /^\/references\/private\/$/m);
    for (const [id, d] of Object.entries<{ poses: Record<string, { checks: Check[] }> }>(measured)) for (const p of Object.values(d.poses)) for (const c of p.checks) if (c.status === 'drawing') assert.deepEqual(Object.keys(c).sort(), ['id', 'pass', 'status', 'tolerance'], `${id} ${c.id} shows a reading from a drawing`);
  });
});

describe('the models', { concurrency: 4 }, () => {
  for (const d of physical) test(`${d.id} has the size its record says`, async () => {
    const now = await compareDevice(repo, d.id);
    const saved = measured[d.id];
    assert.equal(saved.version, d.version, 'references/measured.json is stale. Run: node scripts/measure.mjs --write --blender <path>');
    for (const pose of d.poses) {
      assert.equal(saved.poses[pose].sha256, now.poses[pose]!.sha256, 'references/measured.json is stale. Run: node scripts/measure.mjs --write --blender <path>');
      assert.deepEqual(failed(now.poses[pose]!.checks as Check[]), []);
      assert.deepEqual(failed(saved.poses[pose].checks), []);
      assert.ok(saved.poses[pose].checks.some((c: Check) => c.id === 'same.source'), 'the Blender source was not measured');
      for (const other of [{ lod: 1 }, { web: true }]) {
        const { id, off } = await difference(repo, d.id, pose, other);
        assert.ok(off <= limitFor(d), `${JSON.stringify(other)} differs by ${off.toFixed(3)} mm in ${id}`);
      }
    }
  });
});

describe('the measuring', () => {
  test('reads metres as millimetres, through nested nodes', async () => {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const corners = [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => [x * 0.07, y * 0.15, z * 0.004])));
    const position = doc.createAccessor().setType('VEC3').setArray(new Float32Array(corners.flat())).setBuffer(buffer);
    const index = doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 2, 3, 4, 5, 6, 7, 0])).setBuffer(buffer);
    const child = doc.createNode('box').setMesh(doc.createMesh().addPrimitive(doc.createPrimitive().setAttribute('POSITION', position).setIndices(index))).setTranslation([1, 0, 0]);
    doc.createScene().addChild(doc.createNode('parent').setScale([1, 1, 2]).addChild(child));
    const file = path.join(repo, '.cache', `box-${process.pid}.glb`);
    await mkdir(path.dirname(file), { recursive: true });
    await new NodeIO().write(file, doc);
    try {
      const { parts } = await load(file);
      const e = extent(parts.flatMap((p: { points: number[][] }) => p.points));
      for (const [axis, want] of [['x', 70], ['y', 150], ['z', 8]] as const) assert.ok(Math.abs(e[axis]![1]! - e[axis]![0]! - want) < 0.001, axis);
    } finally { await rm(file, { force: true }); }
  });

  // A picture can be wrong in ways that keep its edges in place.
  const cases: [string, string, (doc: Document) => void][] = [
    ['a model that is 0.2 percent too large', 'body.width', (doc) => { for (const n of doc.getRoot().listScenes()[0]!.listChildren()) n.setScale(n.getScale().map((s) => s * 1.002) as [number, number, number]); }],
    ['a mirrored picture', 'screen.picture', (doc) => moveUv(screenUv(doc), (u, v) => [1 - u, v])],
    ['a picture upside down', 'screen.picture', (doc) => moveUv(screenUv(doc), (u, v) => [1 - u, 1 - v])],
    ['a picture that is one pixel off', 'screen.picture', (doc) => moveUv(screenUv(doc), (u, v) => [u, v + 1 / 2736])],
  ];
  for (const [name, check, change] of cases) test(`notices ${name}`, async (t) => {
    const copy = await cleaned(t, copyOf('phone-slim'));
    assert.deepEqual(failed((await compareDevice(copy.dir, 'phone-slim')).poses.front!.checks as Check[]), []);
    await copy.alter(change);
    const { checks } = (await compareDevice(copy.dir, 'phone-slim')).poses.front!;
    assert.ok((checks as Check[]).some((c) => c.id === check && !c.pass), `${check} still passes`);
  });
});

describe('the verdict', () => {
  test('counts a changed model, a missing record or an old review as open', async (t) => {
    const copy = await cleaned(t, copyOf('phone-slim'));
    const sha256 = createHash('sha256').update(await readFile(copy.model)).digest('hex');
    const review = (hash: string, reviewer?: string, result = 'pass') => writeFile(path.join(copy.dir, 'references/review.json'), JSON.stringify({ 'phone-slim': { poses: { front: [{ by: 'test', date: '2026-01-01', result, reviewer, sha256: hash }] }, rights: { by: 'test', date: '2026-01-01', result: 'pass' } } }));
    const verdict = () => accuracy(copy.dir)[0]!;
    assert.equal(verdict().complete, false, 'no review yet');
    await review(sha256);
    assert.equal(verdict().status.sides, 'self');
    assert.equal(verdict().complete, false, 'a self-review is not enough');
    await review(sha256, 'ai');
    assert.deepEqual([verdict().status.sides, verdict().complete], ['ai', false], 'an AI reviewer is not enough');
    await review(sha256, 'person', 'fail');
    assert.deepEqual([verdict().status.sides, verdict().complete], ['fail', false]);
    await review('0'.repeat(64), 'person');
    assert.equal(verdict().status.sides, 'open', 'a review of another file does not count');
    await review(sha256, 'person');
    assert.equal(verdict().complete, true);
    const changed = await json('catalog/registry.json', copy.dir);
    changed.devices[0].files.find((f: { role: string; lod?: number; compression?: string }) => f.role === 'model' && f.lod === 0 && f.compression !== 'meshopt').sha256 = '1'.repeat(64);
    await writeFile(path.join(copy.dir, 'catalog/registry.json'), JSON.stringify(changed));
    assert.deepEqual([verdict().current, verdict().status.size, verdict().complete], [false, 'open', false], 'a model that was not measured');
    await rm(path.join(copy.dir, 'references/measured.json'));
    assert.equal(verdict().complete, false);
  });
});
