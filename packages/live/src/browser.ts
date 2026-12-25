import { BezelError } from 'bezelcraft';
import { chromium, type Browser, type LaunchOptions } from 'playwright-core';

/**
 * Starts an installed Chrome or Edge with a temporary empty profile, so nothing
 * from the person's own browser is read. Set BEZELCRAFT_BROWSER to use another
 * Chromium build.
 */
export async function launch(args: string[] = []): Promise<Browser> {
  const common: LaunchOptions = { headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--disable-background-networking', '--no-pings', ...args] };
  const custom = process.env.BEZELCRAFT_BROWSER;
  const tries: LaunchOptions[] = custom ? [{ executablePath: custom }] : [{ channel: 'chrome' }, { channel: 'msedge' }, {}];
  let last: unknown;
  for (const t of tries) {
    try {
      return await chromium.launch({ ...common, ...t });
    } catch (error) {
      last = error;
    }
  }
  throw new BezelError('E_MISSING_OPTIONAL', custom ? `Could not start the browser in BEZELCRAFT_BROWSER` : 'No Chrome, Edge or Chromium found', {
    hint: 'Install Chrome or Edge, or run `npx playwright-core install chromium` (a download of roughly 150 to 300 MB).',
    cause: last,
  });
}
