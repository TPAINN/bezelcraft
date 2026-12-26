/** Every kind of page: accessibility rules and phone width. Build the site first. */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';
import sharp from 'sharp';
import { repo } from '../../../tests/helpers.ts';
import { dist, phone, visit } from './visit.ts';

const axe = await readFile(path.join(repo, 'node_modules/axe-core/axe.min.js'), 'utf8');
const pages = ['', 'devices/', 'devices/phone-slim/', 'devices/phone-fold/', 'devices/browser-window/', 'scenes/', 'docs/', 'docs/agents/', 'docs/commands/', 'docs/device-schema/'];

describe('every kind of page', { concurrency: 3 }, () => {
  for (const address of pages) {
    test(`${address || 'home'} has no accessibility violations and fits a phone`, async () => {
      for (const options of [{}, phone]) {
        await visit(address, { ...options, reducedMotion: 'reduce' }, undefined, async (page) => {
          await page.evaluate(axe);
          const found = await page.evaluate(async () => {
            const result = await (globalThis as any).axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] });
            return result.violations.map((v: any) => `${v.id}: ${v.nodes.slice(0, 3).map((n: any) => n.html.slice(0, 120)).join(' | ')}`);
          });
          assert.deepEqual(found, []);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'the page scrolls sideways');
          assert.equal(await page.locator('h1').count(), 1);
        });
      }
    });
  }
});

test('the HTML example of every device puts the screenshot exactly into the hole', async () => {
  const devices = (await readdir(path.join(dist, 'devices'), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.ok(devices.length >= 20);
  for (const id of devices) {
    const html = (await readFile(path.join(dist, 'devices', id, 'index.html'), 'utf8')).replace(/<[^>]+>/g, '').replaceAll('&#34;', '"').replaceAll('&quot;', '"').replaceAll('&lt;', '<');
    const said = /left:([\d.]+)%; top:([\d.]+)%; width:([\d.]+)%; height:([\d.]+)%/.exec(html)?.slice(1).map(Number);
    const [frame] = /[\w-]+\.svg(?=" alt="" style="position:relative)/.exec(html) ?? [];
    assert.ok(said && frame, `${id} has an example`);
    const { version } = JSON.parse(await readFile(path.join(repo, 'catalog/devices', `${id}.json`), 'utf8')) as { version: string };
    const files = path.join(repo, 'assets/devices', id, version);
    const pose = /^frame-(?:(.+)-)?[^-]+\.svg$/.exec(frame)![1];
    const { data, info } = await sharp(path.join(files, `mask${pose ? `-${pose}` : ''}.svg`)).resize(2000).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let [l, t, r, b] = [info.width, info.height, 0, 0];
    for (let y = 0, i = 3; y < info.height; y++) for (let x = 0; x < info.width; x++, i += 4) if (data[i]! > 127) [l, t, r, b] = [Math.min(l, x), Math.min(t, y), Math.max(r, x + 1), Math.max(b, y + 1)];
    const real = [l / info.width, t / info.height, (r - l) / info.width, (b - t) / info.height].map((v) => v * 100);
    for (const [i, side] of ['left', 'top', 'width', 'height'].entries()) assert.ok(Math.abs(said[i]! - real[i]!) < 0.2, `${id}: ${side} is ${real[i]!.toFixed(2)}%, the page says ${said[i]}%`);
  }
});
