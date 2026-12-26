import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import sharp from 'sharp';
import { buildFlatScene, buildStudioScene, outputSize, parseWith, recipeSchema, resolveUses, type Recipe } from '../src/core/index.ts';
import { Catalog, render } from '../src/index.ts';
import { QUADRANTS, cleaned, distance, project, quadrants, raster, repo } from '../../../tests/helpers.ts';

const catalog = await Catalog.open();
const devicesById = new Map(await Promise.all(catalog.registry.devices.map(async (d) => [d.id, await catalog.device(d.id)] as const)));
type Point = readonly [number, number];
/** Bilinear is close enough well inside a screen; edges use the exact quad. */
const inside = (q: readonly Point[], u: number, v: number): Point => {
  const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return mix(mix(q[0]!, q[1]!, u), mix(q[3]!, q[2]!, u), v);
};
/** Exact perspective: where a point of the unit square lands in a quad. */
const project2d = (q: readonly Point[], u: number, v: number): Point => {
  const [a, b, c, d] = q as [Point, Point, Point, Point];
  const [sx, sy] = [a[0] - b[0] + c[0] - d[0], a[1] - b[1] + c[1] - d[1]];
  const [dx1, dx2, dy1, dy2] = [b[0] - c[0], d[0] - c[0], b[1] - c[1], d[1] - c[1]];
  const det = dx1 * dy2 - dx2 * dy1;
  const [g, h] = [(sx * dy2 - dx2 * sy) / det, (dx1 * sy - sx * dy1) / det];
  const w = g * u + h * v + 1;
  return [((b[0] - a[0] + g * b[0]) * u + (d[0] - a[0] + h * d[0]) * v + a[0]) / w, ((b[1] - a[1] + g * b[1]) * u + (d[1] - a[1] + h * d[1]) * v + a[1]) / w];
};
/** Where a point of the screenshot belongs. A folded screen is a row of flat strips. */
type Bend = { axis: 'x' | 'y'; strips: readonly { to: number; quad: unknown }[] };
const onScreen = (s: { quad: unknown; bend?: Bend | undefined }, u: number, v: number): Point => {
  if (!s.bend) return project2d(s.quad as readonly Point[], u, v);
  const { axis, strips } = s.bend;
  const i = Math.max(0, strips.findIndex((x) => (axis === 'x' ? u : v) <= x.to));
  const from = i ? strips[i - 1]!.to : 0;
  const k = ((axis === 'x' ? u : v) - from) / (strips[i]!.to - from);
  return project2d(strips[i]!.quad as readonly Point[], axis === 'x' ? k : u, axis === 'x' ? v : k);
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
        // A notch covers the middle of its edge, so look closer to the corner there.
        const q = screen.cutouts.some((c) => c.type === 'notch') ? 0.2 : 0.3;
        for (const [a, b, u, v, name] of [[1, 0, 0, q, 'tl'], [-1, 0, 1, q, 'tr'], [0, -1, q, 1, 'bl']] as const) {
          const [x, y] = inside(quad, u, v);
          if (distance(image.at(x + a * 2, y + b * 2), QUADRANTS[name]) > 8 && entry.id !== 'watch-round') assert.fail(`${name} edge does not reach the screen border`);
          assert.ok(distance(image.at(x - a * 3, y - b * 3), QUADRANTS[name]) > 40, `${name} leaks past the screen border`);
        }
      });
    }
  }
}
});

/** A screenshot that says where it is: red grows to the right, green grows downwards. */
async function ramp(file: string, width: number, height: number): Promise<void> {
  const data = Buffer.alloc(width * height * 3, 128);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 3) [data[i], data[i + 1]] = [Math.round((x / (width - 1)) * 255), Math.round((y / (height - 1)) * 255)];
  await sharp(data, { raw: { width, height, channels: 3 } }).png().toFile(file);
}

for (const p0 of catalog.registry.presets.filter((x) => x.renderer === 'studio')) {
  test(`studio: ${p0.id} puts every part of the screenshot where the glass is`, async (t) => {
    const p = await cleaned(t, project());
    const preset = await catalog.preset(p0.id);
    if (preset.renderer !== 'studio') return;
    const plate = await catalog.plate(preset.plate);
    const devices = [];
    for (const s of plate.screens) {
      const [w, h] = s.aspect > 1 ? [1600, Math.round(1600 / s.aspect)] : [Math.round(1600 * s.aspect), 1600];
      await ramp(path.join(p.dir, `${s.slot}.png`), w, h);
      devices.push({ slot: s.slot, screen: { src: `${s.slot}.png` } });
    }
    const input = { recipeVersion: 1 as const, preset: preset.id, devices, glare: 0 };
    await render({ recipe: input, out: 'o.png', root: p.dir, catalog });
    const recipe = parseWith(recipeSchema, input, 'r') as Recipe;
    const uses = resolveUses(recipe, preset, (id) => devicesById.get(id.split('@')[0]!)!);
    const scene = buildStudioScene(recipe, preset, plate, uses, outputSize(recipe, preset));
    const image = await raster(path.join(p.dir, 'o.png'));
    const mask = await raster(path.join(repo, 'assets/plates', preset.plate, plate.mask.file));
    const glass = ([x, y]: Point) => mask.at(Math.min(mask.width - 1, ((x - scene.place.x) / scene.place.w) * mask.width), Math.min(mask.height - 1, ((y - scene.place.y) / scene.place.h) * mask.height));
    const steps = Array.from({ length: 19 }, (_, i) => (i + 1) / 20);
    for (const s of scene.screens) {
      // Another device, or a camera, may cover part of a screen. The mask knows.
      let [seen, off, worst] = [0, 0, ''];
      for (const u of steps) for (const v of steps) {
        const at = onScreen(s, u, v);
        // Two pixels around it too: a pixel on the edge of a device in front is a mixture.
        if ([[0, 0], [2, 2], [-2, 2], [2, -2], [-2, -2]].some(([x, y]) => glass([at[0] + x!, at[1] + y!])[s.channel]! < 250)) continue;
        seen++;
        const [r, g] = image.at(...at);
        const wrong = Math.max(Math.abs(r / 255 - u), Math.abs(g / 255 - v));
        if (wrong > off) [off, worst] = [wrong, `at ${u}, ${v} the screen shows ${(r / 255).toFixed(3)}, ${(g / 255).toFixed(3)}`];
      }
      assert.ok(seen > 361 * 0.6, `${s.use.slot}: only ${seen} of 361 points are visible`);
      assert.ok(off < 0.015, `${s.use.slot}: ${worst}`);
      // The glass in the picture has to end where the plate says the screen ends.
      let [edges, missed] = [0, 0];
      for (const k of steps) for (const [u, v, du, dv] of [[k, 0, 0, -1], [k, 1, 0, 1], [0, k, -1, 0], [1, k, 1, 0]] as const) {
        const [just, past] = [onScreen(s, u - du * 0.012, v - dv * 0.012), onScreen(s, u, v)];
        const beyond: Point = [past[0] + (past[0] - just[0]), past[1] + (past[1] - just[1])];
        if (glass(just)[s.channel]! < 250) continue;
        edges++;
        if (glass(beyond)[s.channel]! > 5) missed++;
      }
      const round = s.use.device.id === 'watch-round';
      assert.ok(edges > (round ? 11 : 76 * 0.6), `${s.use.slot}: only ${edges} of 76 points along the edges are visible`);
      assert.equal(missed, 0, `${s.use.slot}: the glass goes on past the screen at ${missed} of ${edges} points`);
    }
  });
}
