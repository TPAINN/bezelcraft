import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { buildFlatScene, buildStudioScene, outputSize, parseWith, recipeSchema, resolveUses, type Recipe } from '../src/core/index.ts';
import { Catalog, render } from '../src/index.ts';
import { QUADRANTS, cleaned, distance, project, quadrants, raster } from '../../../tests/helpers.ts';

const catalog = await Catalog.open();
const devicesById = new Map(await Promise.all(catalog.registry.devices.map(async (d) => [d.id, await catalog.device(d.id)] as const)));
type Point = readonly [number, number];
/** Bilinear is close enough well inside a screen; edges use the exact quad. */
const inside = (q: readonly Point[], u: number, v: number): Point => {
  const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return mix(mix(q[0]!, q[1]!, u), mix(q[3]!, q[2]!, u), v);
};
/** A folded screen is a row of flat strips; find the one that holds this point. */
type Bend = { axis: 'x' | 'y'; strips: readonly { to: number; quad: unknown }[] };
const onBend = (bend: Bend, u: number, v: number): Point => {
  const t = bend.axis === 'x' ? u : v;
  const i = bend.strips.findIndex((s) => t <= s.to);
  const from = i ? bend.strips[i - 1]!.to : 0;
  const k = (t - from) / (bend.strips[i]!.to - from);
  return inside(bend.strips[i]!.quad as readonly Point[], bend.axis === 'x' ? k : u, bend.axis === 'x' ? v : k);
};
const parts = [['tl', 0.3, 0.3], ['tr', 0.7, 0.3], ['br', 0.7, 0.7], ['bl', 0.3, 0.7]] as const;

describe('flat scenes', { concurrency: 3 }, () => {
for (const entry of catalog.registry.devices) {
  for (const pose of entry.poses.filter((p) => !entry.only3d.includes(p))) {
    for (const orientation of entry.orientations) {
      test(`flat: ${entry.id} ${pose} ${orientation} shows the screenshot upright and exactly placed`, async (t) => {
        const p = await cleaned(t, project());
        const device = await catalog.device(entry.id);
        const screen = device.poses.find((x) => x.id === pose)!.screens[0]!;
        const natural = screen.rect.h >= screen.rect.w ? 'portrait' : 'landscape';
        const turned = entry.orientations.length > 1 && natural !== orientation;
        const [w, h] = turned ? [screen.rect.h, screen.rect.w] : [screen.rect.w, screen.rect.h];
        const k = 900 / Math.max(w, h);
        await quadrants(path.join(p.dir, 'a.png'), Math.round((w * k) / 2) * 2, Math.round((h * k) / 2) * 2);
        const input = { recipeVersion: 1 as const, preset: 'front', devices: [{ slot: 'device', device: entry.id, pose, orientation, screen: { src: 'a.png', fit: 'exact' as const } }], output: { width: 800 } };
        await render({ recipe: input, out: 'o.png', root: p.dir, catalog });
        const recipe = parseWith(recipeSchema, input, 'r') as Recipe;
        const preset = await catalog.preset('front');
        const uses = resolveUses(recipe, preset, (id) => devicesById.get(id.split('@')[0]!)!);
        const scene = buildFlatScene(recipe, preset as never, uses, outputSize(recipe, preset));
        const s = scene.layers[0]!.screen;
        const quad = s.quad as readonly Point[];
        const image = await raster(path.join(p.dir, 'o.png'));
        for (const [name, u, v] of parts) {
          const [x, y] = inside(quad, u, v);
          assert.ok(distance(image.at(x, y), QUADRANTS[name]) <= 3, `${name} is ${image.at(x, y)}`);
        }
        // Where red turns to green is the middle of the screenshot. Find that crossing to a fraction of a pixel.
        const [cx, cy] = inside(quad, 0.5, 0.3);
        const redness = (x: number) => (image.at(x, cy)[0] - QUADRANTS.tr[0]) / (QUADRANTS.tl[0] - QUADRANTS.tr[0]);
        let x = Math.round(cx) - 6;
        while (redness(x + 1) > 0.5 && x < cx + 6) x++;
        const crossing = x + (redness(x) - 0.5) / (redness(x) - redness(x + 1)) + 0.5;
        assert.ok(Math.abs(crossing - cx) <= 0.75, `centre line is ${(crossing - cx).toFixed(2)} px off`);
        // Just inside each edge is screenshot; just outside is hardware.
        for (const [a, b, u, v, name] of [[1, 0, 0, 0.3, 'tl'], [-1, 0, 1, 0.3, 'tr'], [0, -1, 0.3, 1, 'bl']] as const) {
          const [x, y] = inside(quad, u, v);
          if (distance(image.at(x + a * 2, y + b * 2), QUADRANTS[name]) > 8 && entry.id !== 'watch-round') assert.fail(`${name} edge does not reach the screen border`);
          assert.ok(distance(image.at(x - a * 3, y - b * 3), QUADRANTS[name]) > 40, `${name} leaks past the screen border`);
        }
      });
    }
  }
}
});

for (const p0 of catalog.registry.presets.filter((x) => x.renderer === 'studio')) {
  test(`studio: ${p0.id} maps every screen to its real corners`, async (t) => {
    const p = await cleaned(t, project());
    const preset = await catalog.preset(p0.id);
    if (preset.renderer !== 'studio') return;
    const plate = await catalog.plate(preset.plate);
    const devices = [];
    for (const s of plate.screens) {
      const [w, h] = s.aspect > 1 ? [1600, Math.round(800 / s.aspect) * 2] : [Math.round(800 * s.aspect) * 2, 1600];
      await quadrants(path.join(p.dir, `${s.slot}.png`), w, h);
      devices.push({ slot: s.slot, screen: { src: `${s.slot}.png`, fit: 'exact' as const } });
    }
    const input = { recipeVersion: 1 as const, preset: preset.id, devices, glare: 0 };
    await render({ recipe: input, out: 'o.png', root: p.dir, catalog });
    const recipe = parseWith(recipeSchema, input, 'r') as Recipe;
    const uses = resolveUses(recipe, preset, (id) => devicesById.get(id.split('@')[0]!)!);
    const scene = buildStudioScene(recipe, preset, plate, uses, outputSize(recipe, preset));
    const image = await raster(path.join(p.dir, 'o.png'));
    for (const s of scene.screens) {
      const quad = s.quad as unknown as readonly Point[];
      let seen = 0;
      for (const [name, u, v] of parts) {
        const [x, y] = s.bend ? onBend(s.bend as Bend, u, v) : inside(quad, u, v);
        const d = distance(image.at(x, y), QUADRANTS[name]);
        // Another device may stand in front of one quarter of a screen.
        if (d <= 6) seen++;
        else assert.ok(plate.screens.length > 1, `${s.use.slot} ${name} is ${image.at(x, y)}`);
      }
      assert.ok(seen >= 3, `${s.use.slot}: only ${seen} of 4 quarters are where they should be`);
    }
  });
}
