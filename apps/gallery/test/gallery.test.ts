/** Checks the built site in a real browser. Run `npm run build -w apps/gallery` first. */
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { describe, test } from 'node:test';
import type { Page } from 'playwright-core';
import sharp from 'sharp';
import { QUADRANTS, cleaned, project, quadrants, raster, repo } from '../../../tests/helpers.ts';
import { dist, phone, visit } from './visit.ts';


test('every internal link and file in the built pages exists', async () => {
  const files = (await readdir(dist, { recursive: true })).filter((f) => f.endsWith('.html'));
  const missing = new Set<string>();
  const ids = new Map<string, string>();
  for (const f of files) ids.set(f.replaceAll('\\', '/'), await readFile(path.join(dist, f), 'utf8'));
  for (const [f, html] of ids) {
    const plain = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]!);
    const sizes = [...html.matchAll(/srcset="([^"]+)"/g)].flatMap((m) => m[1]!.split(',').map((x) => x.trim().split(/\s+/)[0]!));
    for (const raw of [...plain, ...sizes]) {
      const link = new URL(raw.replaceAll('&amp;', '&'), `http://site/${f}`);
      if (link.host !== 'site' || !/^https?:$/.test(link.protocol)) continue;
      let target = decodeURIComponent(link.pathname).slice(1);
      if (target === '' || target.endsWith('/')) target += 'index.html';
      if (!(await stat(path.join(dist, target)).catch(() => null))?.isFile()) missing.add(`${f} -> ${raw}`);
      else if (link.hash && ids.has(target) && !ids.get(target)!.includes(`id="${decodeURIComponent(link.hash.slice(1))}"`)) missing.add(`${f} -> ${raw} (no such heading)`);
    }
  }
  assert.deepEqual([...missing], []);
});

test('pictures below the fold load when they are scrolled into view', async () => {
  await visit('', {}, undefined, async (page) => {
    const image = page.locator('.scenes img').last();
    assert.equal(await image.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0), false, 'loaded before it was needed');
    await image.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.scenes img')].at(-1)!.naturalWidth > 0);
  });
});

describe('catalogue', { concurrency: 3 }, () => {
  test('filters live in the address, survive a reload and can be cleared by keyboard', async () => {
    await visit('devices/', {}, undefined, async (page) => {
      const count = page.locator('[data-count]');
      await page.getByLabel('Search').focus();
      await page.keyboard.type('fold');
      await page.getByLabel('Poses').selectOption('fold');
      const text = await count.textContent();
      assert.match(text!, /^\d+ of \d+ devices$/);
      assert.match(page.url(), /q=fold/);
      await page.reload();
      assert.equal(await count.textContent(), text);
      await page.getByLabel('Search').fill('no such thing');
      const clear = page.locator('[data-clear]');
      assert.ok(await clear.isVisible(), 'an empty result explains itself');
      await clear.focus();
      await page.keyboard.press('Enter');
      assert.match((await count.textContent())!, /^\d+ devices$/);
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLInputElement).name), 'q', 'focus returns to the search field');
      assert.equal(new URL(page.url()).search, '');
    });
  });
  test('category buttons work with arrow keys, and old or broken addresses still open', async () => {
    await visit('devices/?category=foldable&max=nonsense', {}, undefined, async (page) => {
      const names = () => page.locator('.grid > li:visible h2').allTextContents();
      assert.deepEqual((await names()).sort(), ['Book foldable', 'Clamshell foldable']);
      assert.equal(await page.getByLabel('Largest 3D file').inputValue(), '');
      const chosen = page.locator('[name=category]:checked');
      await chosen.focus();
      await page.keyboard.press('ArrowRight');
      assert.equal(await chosen.inputValue(), 'tablet');
      assert.match(page.url(), /category=tablet/);
      assert.equal((await names()).length, 3);
    });
  });
  test('works without JavaScript', async () => {
    await visit('devices/', { javaScriptEnabled: false }, undefined, async (page) => {
      assert.ok((await page.locator('.grid > li:visible').count()) >= 18);
      assert.equal(await page.locator('.filters:visible, .kinds:visible').count(), 0, 'controls that cannot work are not shown');
    });
  });
});

describe('device page', { concurrency: 3 }, () => {
  test("a visitor's screenshot goes upright into the screen, without WebGL, and nothing leaves the tab", async (t) => {
    const p = await cleaned(t, project());
    const file = await quadrants(path.join(p.dir, 'mine.png'), 780, 1690);
    const noGpu = (page: Page) => page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext as any;
      (HTMLCanvasElement.prototype as any).getContext = function (type: string, ...rest: unknown[]) { return /webgl/.test(type) ? null : real.call(this, type, ...rest); };
    });
    await visit('devices/phone-slim/', {}, noGpu, async (page) => {
      const sent: string[] = [];
      page.on('request', (r) => void (r.method() !== 'GET' && sent.push(r.url())));
      await page.locator('[data-file]').setInputFiles(file);
      await page.waitForFunction(() => /fits the screen/.test(document.querySelector('[data-status]')!.textContent!));
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-save]').click()]);
      const out = path.join(p.dir, 'out.png');
      await download.saveAs(out);
      const r = await raster(out);
      const near = (x: number, y: number, want: readonly number[]) => assert.ok(r.at(Math.round(x * r.width), Math.round(y * r.height)).slice(0, 3).every((v, i) => Math.abs(v - want[i]!) < 6), `${x},${y}`);
      near(0.25, 0.25, QUADRANTS.tl);
      near(0.75, 0.25, QUADRANTS.tr);
      near(0.75, 0.75, QUADRANTS.br);
      near(0.25, 0.75, QUADRANTS.bl);
      assert.equal(r.at(0, 0)[3], 0, 'the background is transparent');
      await page.locator('[data-turn]').click();
      await page.waitForFunction(() => /3D is not available/.test(document.querySelector('[data-status]')!.textContent!));
      assert.ok(await page.locator('[data-flat]').isVisible(), 'the picture stays when 3D fails');
      assert.deepEqual(sent, []);
    });
  });
  test('3D loads only on request, turns with the keyboard and changes finish', async () => {
    await visit('devices/watch-round/', { reducedMotion: 'reduce' }, undefined, async (page) => {
      const loaded = () => page.evaluate(() => performance.getEntriesByType('resource').some((r) => /\.glb$|stage\./.test(r.name)));
      assert.equal(await loaded(), false);
      await page.locator('[data-turn]').click();
      const gl = page.locator('[data-gl]');
      await gl.waitFor({ state: 'visible', timeout: 20_000 });
      const look = async () => (await sharp(await gl.screenshot()).resize(80).removeAlpha().raw().toBuffer());
      const changed = (a: Buffer, b: Buffer) => a.reduce((n, v, i) => n + Number(Math.abs(v - b[i]!) > 12), 0);
      await page.waitForTimeout(300);
      const first = await look();
      assert.ok(new Set(first).size > 40, 'something is drawn');
      await gl.focus();
      for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      const turned = await look();
      assert.ok(changed(first, turned) > 200, 'arrow keys turn it');
      await page.keyboard.press('0');
      await page.waitForTimeout(150);
      assert.ok(changed(first, await look()) < 60, '0 returns to the first view');
      await page.locator('[name=finish]').nth(1).check({ force: true });
      await page.waitForTimeout(200);
      assert.ok(changed(first, await look()) > 60, 'the finish changes');
      assert.match((await page.locator('#cli').textContent())!, /^bezelcraft live .*--finish \S+ --yaw -32 --pitch 14 --screen/);
    });
  });
  test('the command to copy makes the view on show, including poses that exist only in 3D', async () => {
    await visit('devices/phone-flip/', { reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] }, undefined, async (page) => {
      const command = () => page.locator('[data-command]').getAttribute('data-copy');
      assert.equal(await command(), 'bezelcraft render --device phone-flip --screen shot.png --out mockup.png');
      await page.locator('[name=pose][value=closed]').check({ force: true });
      assert.equal(await command(), 'bezelcraft render --device phone-flip --pose closed --screen shot.png --out mockup.png');
      await page.locator('[name=pose][value=half]').check({ force: true });
      assert.equal(await command(), 'bezelcraft live --device phone-flip --pose half --yaw -32 --pitch 14 --screen shot.png --out mockup.png');
      await page.locator('[data-turn]').click();
      const gl = page.locator('[data-gl]');
      await gl.waitFor({ state: 'visible', timeout: 20_000 });
      await gl.focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => /--yaw -24 /.test(document.querySelector<HTMLElement>('[data-command]')!.dataset.copy!));
      await page.locator('[data-command]').click();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await command());
      assert.equal(await page.locator('#cli').textContent(), await command());
    });
  });
  test('full size shows every pixel, closes with Escape and gives focus back', async () => {
    for (const options of [{}, phone]) {
      await visit('devices/tablet-11/', options, undefined, async (page) => {
        await page.locator('[name=ground][value=none]').check({ force: true });
        const open = page.locator('[data-full]');
        await open.focus();
        await page.keyboard.press('Enter');
        const picture = page.locator('[data-full-image]');
        await picture.waitFor({ state: 'visible' });
        const size = await picture.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.getBoundingClientRect().width]);
        assert.ok(size[0]! >= 1200 && size[0] === size[1], String(size));
        assert.match((await page.locator('[data-full-size]').textContent())!, /^\d+ × \d+ pixels$/);
        await page.keyboard.press('Escape');
        assert.equal(await picture.isVisible(), false);
        assert.ok(await open.evaluate((b) => b === document.activeElement), 'focus returns to the button');
      });
    }
  });
  test('a wrong file gets a useful message', async () => {
    await visit('devices/phone-slim/', {}, undefined, async (page) => {
      await page.locator('[data-file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
      assert.match((await page.locator('[data-status]').textContent())!, /notes\.txt is not an image/);
      await page.locator('[data-file]').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a png') });
      await page.waitForFunction(() => /could not be opened/.test(document.querySelector('[data-status]')!.textContent!));
    });
  });
});

test('the machine-readable files agree with each other', async () => {
  const read = async (f: string) => JSON.parse(await readFile(path.join(dist, f), 'utf8'));
  const registry = await read('catalog/registry.json');
  const ids: string[] = [];
  for (let n = 1, pages = 1; n <= pages; n++) {
    const page = await read(`catalog/pages/${n}.json`);
    pages = page.pages;
    ids.push(...page.devices.map((d: { id: string }) => d.id));
    assert.equal(page.next === null, n === pages);
  }
  assert.deepEqual(ids, registry.devices.map((d: { id: string }) => d.id));
  for (const id of ids) {
    const card = await sharp(path.join(dist, `share/${id}.jpg`)).metadata();
    assert.deepEqual([card.width, card.height], [1200, 630], `share card for ${id}`);
  }
  const llms = await readFile(path.join(dist, 'llms.txt'), 'utf8');
  for (const id of ids) assert.ok(llms.includes(`[${id}]`), id);
});

test('nothing moves by itself, and hover effects stop when reduced motion is on', async () => {
  for (const [reducedMotion, moves] of [['no-preference', true], ['reduce', false]] as const) {
    await visit('', { reducedMotion }, undefined, async (page) => {
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0, 'an animation starts on its own');
      const link = page.locator('a:has(img)').filter({ hasText: '27-inch monitor' }).first();
      await link.scrollIntoViewIfNeeded();
      await link.hover();
      await page.waitForTimeout(350);
      const transform = await link.locator('img').evaluate((e) => getComputedStyle(e).transform);
      assert.equal(transform !== 'none', moves, `${reducedMotion}: ${transform}`);
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), moves ? 'smooth' : 'auto');
    });
  }
});
