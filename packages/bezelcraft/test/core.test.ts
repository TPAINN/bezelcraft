import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BezelError, deviceSchema, fitScreenshot, parseWith, plateSchema, presetSchema, recipeSchema } from '../src/core/index.ts';
import { parseBackground, parseSize } from '../src/index.ts';
import { supportsNode } from '../src/node/doctor.ts';

const code = (c: string) => (e: unknown) => e instanceof BezelError && e.code === c;

test('cover crops without stretching and keeps the focused edge', () => {
  const f = fitScreenshot(1000, 3000, 0.5, 'cover', 'top');
  assert.deepEqual(f.crop, { x: 0, y: 0, w: 1000, h: 2000 });
  assert.equal(f.crop.w / f.crop.h, 0.5);
  assert.ok(Math.abs(f.cropped - 1 / 3) < 1e-9);
  assert.equal(fitScreenshot(1000, 3000, 0.5, 'cover', 'bottom').crop.y, 1000);
  assert.equal(fitScreenshot(3000, 1000, 1, 'cover', 'right').crop.x, 2000);
});

test('contain keeps the whole screenshot at its own ratio', () => {
  for (const [w, h, target] of [[1000, 3000, 0.5], [3000, 1000, 0.5], [800, 800, 1.6]] as const) {
    const f = fitScreenshot(w, h, target, 'contain', 'center');
    assert.deepEqual(f.crop, { x: 0, y: 0, w, h });
    assert.ok(Math.abs((f.inner.w * target) / f.inner.h - w / h) < 1e-9);
    assert.ok(f.inner.w <= 1 && f.inner.h <= 1 && (f.inner.w === 1 || f.inner.h === 1));
  }
});

test('exact accepts rounding and rejects a real mismatch', () => {
  assert.equal(fitScreenshot(1170, 2535, 390 / 844, 'exact', 'top').crop.w <= 1170, true);
  assert.throws(() => fitScreenshot(1000, 1000, 0.5, 'exact', 'top'), code('E_INPUT'));
});

test('sizes and backgrounds parse, and nonsense is refused', () => {
  const preset = { width: 1600, height: 1200 };
  assert.deepEqual(parseSize('2x', preset), { width: 3200, height: 2400 });
  assert.deepEqual(parseSize('github', preset), { width: 1280, height: 640 });
  assert.deepEqual(parseSize('x900', preset), { height: 900 });
  for (const bad of ['', 'big', '10x10x10', '-5']) assert.throws(() => parseSize(bad, preset), code('E_USAGE'), bad);
  assert.deepEqual(parseBackground('#abc'), { type: 'solid', color: '#aabbcc' });
  assert.deepEqual(parseBackground('#000000,#ffffff,90'), { type: 'linear', from: '#000000', to: '#ffffff', angle: 90 });
  for (const bad of ['red', '#12', '#000000,#fff,abc', 'studio:#fff', 'url(http://x)']) assert.throws(() => parseBackground(bad), code('E_USAGE'), bad);
});

test('schemas refuse unknown fields, wrong types and unsafe paths', () => {
  const recipe = { recipeVersion: 1, preset: 'front', devices: [{ slot: 'device', screen: { src: 'a.png' } }] };
  assert.ok(parseWith(recipeSchema, recipe, 'recipe'));
  assert.throws(() => parseWith(recipeSchema, { ...recipe, command: 'rm' }, 'recipe'), code('E_SCHEMA'));
  assert.throws(() => parseWith(recipeSchema, { ...recipe, recipeVersion: 2 }, 'recipe'), code('E_SCHEMA'));
  for (const src of ['/etc/passwd', 'C:\\Windows\\win.ini', '\\\\host\\share\\a.png', 'http://169.254.169.254/a.png', 'file:///etc/passwd', '']) {
    assert.throws(() => parseWith(recipeSchema, { ...recipe, devices: [{ slot: 'device', screen: { src } }] }, 'recipe'), code('E_SCHEMA'), src);
  }
  for (const schema of [deviceSchema, presetSchema, plateSchema]) assert.throws(() => parseWith(schema as never, { schemaVersion: 1 }, 'x'), code('E_SCHEMA'));
});

test('schema errors name the field', () => {
  assert.throws(
    () => parseWith(recipeSchema, { recipeVersion: 1, preset: 'front', devices: [{ slot: 'device', screen: { src: 'a.png', fit: 'stretch' } }] }, 'my.json'),
    (e: unknown) => e instanceof BezelError && /my\.json/.test(e.message) && /devices\.0\.screen\.fit/.test(e.message),
  );
});

test('doctor turns down a Node.js older than the oldest one we test with', () => {
  assert.deepEqual(['20.19.0', '22.17.1', '22.18.0', '24.0.0', '26.15.0'].map(supportsNode), [false, false, true, true, true]);
});
