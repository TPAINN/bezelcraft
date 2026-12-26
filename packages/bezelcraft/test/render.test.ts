import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';
import sharp from 'sharp';
import { BezelError, Catalog, readRecipe, recipeFromFlags, render } from '../src/index.ts';
import { cleaned, project, quadrants, raster, repo } from '../../../tests/helpers.ts';

const catalog = await Catalog.open();
const hash = async (f: string) => createHash('sha256').update(await readFile(f)).digest('hex');
const shots = path.join(repo, 'examples/screens');

describe('recipes', () => {
  test('a saved recipe pins versions and renders the same bytes again', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 780, 1690);
    const recipe = await recipeFromFlags(catalog, { preset: 'graphite', device: 'phone-max', screens: ['a.png'], text: 'Hello', size: '640' });
    await render({ recipe, out: 'one.png', root: p.dir, catalog, saveRecipe: 'saved/mockup.recipe.json' });
    const saved = await readRecipe(p.dir, 'saved/mockup.recipe.json');
    assert.match(saved.recipe.preset, /^graphite@\d+\.\d+\.\d+$/);
    assert.equal(saved.recipe.devices[0]!.device, `phone-max@${catalog.entry('phone-max').version}`);
    await render({ ...saved, out: 'two.png', root: p.dir, catalog });
    assert.equal(await hash(path.join(p.dir, 'one.png')), await hash(path.join(p.dir, 'two.png')));
    assert.ok(!/[A-Z]:[\\/]|\/(home|Users|tmp)\//.test(await readFile(path.join(p.dir, 'saved/mockup.recipe.json'), 'utf8')), 'recipe contains a machine path');
  });

  test('an unknown version is refused instead of silently replaced', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 390, 844);
    await assert.rejects(
      render({ recipe: { recipeVersion: 1, preset: 'front@9.0.0', devices: [{ slot: 'device', screen: { src: 'a.png' } }] }, out: 'o.png', root: p.dir, catalog }),
      (e: unknown) => e instanceof BezelError && e.code === 'E_NOT_FOUND',
    );
  });
});

describe('output', () => {
  test('every format has the right type, size and transparency', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 780, 1690);
    const recipe = await recipeFromFlags(catalog, { preset: 'isolated', screens: ['a.png'], size: '400' });
    for (const [ext, format] of [['png', 'png'], ['webp', 'webp'], ['svg', 'svg']] as const) {
      const r = await render({ recipe, out: `o.${ext}`, root: p.dir, catalog });
      assert.deepEqual([r.output.width, r.output.height], [400, 400]);
      const meta = await sharp(path.join(p.dir, `o.${ext}`)).metadata();
      assert.equal(meta.format, format);
      assert.equal((await raster(path.join(p.dir, `o.${ext}`))).at(3, 3)[3], 0, `${ext} corner is not transparent`);
    }
    await assert.rejects(render({ recipe, out: 'o.jpg', root: p.dir, catalog }), (e: unknown) => e instanceof BezelError && /transparen/i.test(e.message));
    const flat = await recipeFromFlags(catalog, { screens: ['a.png'], size: '400' });
    assert.equal((await sharp((await render({ recipe: flat, out: 'o.jpg', root: p.dir, catalog }), path.join(p.dir, 'o.jpg'))).metadata()).format, 'jpeg');
  });

  test('4K renders finish at the requested size', async (t) => {
    const p = await cleaned(t, project());
    const recipe = await recipeFromFlags(catalog, { preset: 'browser-hero', screens: ['examples/screens/browser-window.png'], size: '4k' });
    await mkdir(path.join(p.dir, 'examples/screens'), { recursive: true });
    await writeFile(path.join(p.dir, 'examples/screens/browser-window.png'), await readFile(path.join(shots, 'browser-window.png')));
    const r = await render({ recipe, out: 'o.webp', root: p.dir, catalog });
    assert.deepEqual([r.output.width, r.output.height], [3840, 2160]);
  });

  test('cropping and enlarging are reported', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'square.png'), 200, 200);
    const recipe = await recipeFromFlags(catalog, { screens: ['square.png'], size: '1600' });
    const r = await render({ recipe, out: 'o.png', root: p.dir, catalog });
    assert.ok(r.warnings.some((w) => /crop/i.test(w)), r.warnings.join('; '));
    assert.ok(r.warnings.some((w) => /enlarge|soft|scal/i.test(w)), r.warnings.join('; '));
  });

  test('a missing screenshot is an error unless blank screens are allowed', async (t) => {
    const p = await cleaned(t, project());
    const recipe = await recipeFromFlags(catalog, { device: 'phone-slim' });
    await assert.rejects(render({ recipe, out: 'o.png', root: p.dir, catalog }), BezelError);
    await render({ recipe, out: 'o.png', root: p.dir, catalog, allowBlank: true });
  });

  test('cancelling stops the render and leaves no file', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 390, 844);
    const recipe = await recipeFromFlags(catalog, { screens: ['a.png'] });
    await assert.rejects(render({ recipe, out: 'o.png', root: p.dir, catalog, signal: AbortSignal.abort() }), (e: unknown) => e instanceof BezelError && e.code === 'E_CANCELLED');
    await assert.rejects(readFile(path.join(p.dir, 'o.png')));
  });
});

test('a headline the bundled font cannot draw is an error, not empty boxes', async (t) => {
  const p = await cleaned(t, project());
  await quadrants(path.join(p.dir, 'a.png'), 390, 844);
  const draw = (text: string) => render({ recipe: { recipeVersion: 1, preset: 'front', devices: [{ slot: 'device', screen: { src: 'a.png' } }], text: [{ text }], output: { width: 320 } }, out: 'o.png', root: p.dir, catalog, overwrite: true });
  await assert.rejects(draw('潮汐 Tides'), (e: unknown) => e instanceof BezelError && e.code === 'E_INPUT' && /潮/.test(e.message));
  await draw('Zażółć, “señor”\nÀ demain');
});

/**
 * Small reference images catch visual changes. They are compared by average
 * difference, not by hash, because image libraries round differently per CPU.
 * Blocks of 8 by 8 pixels are compared too: a redrawn device in a large scene
 * hardly moves the average of the whole picture.
 * Update on purpose with UPDATE_GOLDEN=1 and look at the diff.
 */
describe('reference images', { concurrency: 3 }, () => {
  for (const entry of catalog.registry.presets) {
    test(entry.id, async (t) => {
      const p = await cleaned(t, project());
      const preset = await catalog.preset(entry.id);
      const devices = [];
      for (const s of preset.slots) {
        const d = await catalog.device(s.device);
        const pose = s.pose ?? d.poses[0]!.id;
        const src = `${d.id}${d.poses.length > 1 ? `-${pose}` : ''}${s.orientation === 'landscape' ? '-landscape' : ''}.png`;
        await writeFile(path.join(p.dir, `${s.id}.png`), await readFile(path.join(shots, src)));
        devices.push({ slot: s.id, screen: { src: `${s.id}.png` } });
      }
      await render({ recipe: { recipeVersion: 1, preset: entry.id, devices, output: { width: 640 } }, out: 'o.png', root: p.dir, catalog });
      const small = () => sharp(path.join(p.dir, 'o.png')).flatten({ background: '#ff00ff' }).resize(160).removeAlpha();
      const golden = path.join(repo, 'tests/golden', `${entry.id}.png`);
      if (process.env.UPDATE_GOLDEN) await small().png({ compressionLevel: 9 }).toFile(golden);
      const [{ data: a, info }, b] = await Promise.all([small().raw().toBuffer({ resolveWithObject: true }), sharp(golden).removeAlpha().raw().toBuffer()]);
      assert.equal(a.length, b.length, 'size changed');
      let [sum, worst] = [0, 0];
      const blocks = new Map<string, { sum: number; n: number }>();
      for (let i = 0; i < a.length; i++) {
        const d = Math.abs(a[i]! - b[i]!);
        const pixel = Math.floor(i / 3);
        const key = `${Math.floor((pixel % info.width) / 8)},${Math.floor(pixel / info.width / 8)}`;
        const block = blocks.get(key) ?? { sum: 0, n: 0 };
        blocks.set(key, { sum: block.sum + d, n: block.n + 1 });
        sum += d;
        worst = Math.max(worst, d);
      }
      const local = Math.max(...[...blocks.values()].map((x) => x.sum / x.n));
      assert.ok(sum / a.length < 0.6 && worst < 48 && local < 3, `average difference ${(sum / a.length).toFixed(2)}, largest ${worst}, worst block ${local.toFixed(1)}`);
    });
  }
});
