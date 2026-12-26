import path from 'node:path';
import { BezelError, checkOrientation, display, resolveOutput, resolvePose, writeOutput, type Device, type Orientation } from 'bezelcraft';
import { launch } from './browser.ts';

export interface CaptureOptions {
  url: string;
  out: string;
  root?: string;
  device: Device;
  pose?: string | undefined;
  /** Hold a phone or tablet the other way round. */
  orientation?: Orientation | undefined;
  colorScheme?: 'light' | 'dark' | undefined;
  /** Extra settling time in milliseconds after the page has loaded. */
  wait?: number | undefined;
  /** Non-local sites this one capture may contact, for example https://example.com. */
  allowOrigins?: string[];
  overwrite?: boolean;
  signal?: AbortSignal | undefined;
}
export interface CaptureResult {
  path: string;
  width: number;
  height: number;
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  /** Hosts the page asked for that were refused. */
  blocked: string[];
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const isLocal = (host: string) => LOCAL.has(host) || host.endsWith('.localhost');

/**
 * Screenshots one page in a fresh, empty browser profile. Only this computer
 * and the origins named by the caller can be reached. That is enforced twice:
 * per request, and in the resolver, because redirects skip request handlers.
 */
export async function capture(options: CaptureOptions): Promise<CaptureResult> {
  const root = path.resolve(options.root ?? process.cwd());
  let url: URL;
  try {
    url = new URL(options.url);
  } catch {
    throw new BezelError('E_USAGE', `Not a URL: "${options.url}"`, { hint: 'For example http://localhost:3000' });
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BezelError('E_USAGE', `Only http and https pages can be captured, not ${url.protocol}`);
  if (url.username || url.password) throw new BezelError('E_USAGE', 'Put no user name or password in the URL');
  const allowed = new Set(
    (options.allowOrigins ?? []).map((o) => {
      try {
        const u = new URL(o);
        if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin;
      } catch {}
      throw new BezelError('E_USAGE', `Not an origin: "${o}"`, { hint: 'For example https://example.com' });
    }),
  );
  if (!isLocal(url.hostname) && !allowed.has(url.origin)) throw new BezelError('E_NETWORK', `${url.origin} is not on this computer`, { hint: `To capture it, add --allow-origin ${url.origin}` });
  if (path.extname(options.out).toLowerCase() !== '.png') throw new BezelError('E_USAGE', 'Captures are saved as .png');
  const wait = Math.min(10_000, Math.max(0, options.wait ?? 0));
  const pose = resolvePose(options.device, options.pose);
  const upright = pose.screens[0]!.capture;
  if (!upright) throw new BezelError('E_UNSUPPORTED', `${options.device.id} has no capture size`);
  const profile = checkOrientation(options.device, pose, options.orientation) ? { ...upright, viewport: { width: upright.viewport.height, height: upright.viewport.width } } : upright;
  const target = await resolveOutput(root, options.out, options.overwrite ?? false);

  const hosts = [...LOCAL, '*.localhost', ...[...allowed].map((o) => new URL(o).hostname)];
  const browser = await launch([`--host-resolver-rules=MAP * ~NOTFOUND, ${hosts.map((h) => `EXCLUDE ${h.replace(/^\[|\]$/g, '')}`).join(', ')}`]);
  const stop = () => void browser.close();
  options.signal?.addEventListener('abort', stop, { once: true });
  const blocked = new Set<string>();
  try {
    const context = await browser.newContext({
      viewport: profile.viewport,
      deviceScaleFactor: profile.deviceScaleFactor,
      isMobile: profile.isMobile,
      hasTouch: profile.hasTouch,
      colorScheme: options.colorScheme ?? 'light',
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    const permitted = (raw: string) => {
      const u = new URL(raw);
      if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return true;
      if (isLocal(u.hostname) && /^(https?|wss?):$/.test(u.protocol)) return true;
      if (allowed.has(u.origin) || allowed.has(u.origin.replace(/^ws/, 'http'))) return true;
      blocked.add(u.host || u.protocol);
      return false;
    };
    await context.route('**/*', (route) => (permitted(route.request().url()) ? route.continue() : route.abort()));
    await context.routeWebSocket(/.*/, (ws) => {
      if (permitted(ws.url())) ws.connectToServer();
      else void ws.close();
    });
    const page = await context.newPage();
    const response = await page.goto(url.href, { waitUntil: 'load', timeout: 30_000 }).catch((cause: Error) => {
      if (options.signal?.aborted) throw new BezelError('E_CANCELLED', 'Capture cancelled');
      throw new BezelError('E_NETWORK', `Could not open ${url.origin}${url.pathname}`, { hint: 'Is the server running? A redirect to another site is refused unless you allow it.', cause });
    });
    if (!permitted(page.url())) throw new BezelError('E_NETWORK', 'The page moved to a site that is not allowed');
    if (response && response.status() >= 400) throw new BezelError('E_NETWORK', `The page answered ${response.status()}`, { hint: 'Nothing was saved.' });
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    if (wait) await page.waitForTimeout(wait);
    const data = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide', scale: 'device' });
    await writeOutput(target, data, options.overwrite ?? false);
    const k = profile.deviceScaleFactor;
    return { path: display(root, target), width: Math.round(profile.viewport.width * k), height: Math.round(profile.viewport.height * k), viewport: profile.viewport, deviceScaleFactor: k, blocked: [...blocked].sort() };
  } finally {
    options.signal?.removeEventListener('abort', stop);
    await browser.close().catch(() => {});
  }
}
