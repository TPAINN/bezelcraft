/** Opens pages of the built site in a real browser. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before } from 'node:test';
import type { Browser, BrowserContextOptions, Page } from 'playwright-core';
import { launch } from '../../../packages/live/src/browser.ts';
import { repo } from '../../../tests/helpers.ts';
import { serve } from '../../../tests/static-server.ts';

export const dist = path.join(repo, 'apps/gallery/dist');
let site: Awaited<ReturnType<typeof serve>>;
let browser: Browser;
before(async () => {
  [site, browser] = await Promise.all([serve(dist), launch()]);
});
after(async () => {
  await browser?.close();
  await site?.close();
});

/** Opens a page and fails the test on script errors, missing files or any request to another host. */
export async function visit(address: string, options: BrowserContextOptions = {}, prepare?: (p: Page) => Promise<void>, run?: (p: Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...options });
  const problems: string[] = [];
  try {
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`script error: ${e.message}`));
    page.on('response', (r) => void (r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`)));
    page.on('request', (r) => void (/^https?:/.test(r.url()) && !r.url().startsWith(site.url) && problems.push(`outside request ${r.url()}`)));
    await prepare?.(page);
    await page.goto(`${site.url}/${address}`, { waitUntil: 'load' });
    await run?.(page);
    assert.deepEqual(problems, []);
  } finally {
    await context.close();
  }
}
export const phone: BrowserContextOptions = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };
