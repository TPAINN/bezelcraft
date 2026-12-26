import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { describe, test } from 'node:test';
import sharp from 'sharp';
import { BezelError, Catalog } from 'bezelcraft';
import { capture, renderLive } from '../src/index.ts';
import { launch } from '../src/browser.ts';
import { QUADRANTS, cleaned, distance, project, quadrants, raster } from '../../../tests/helpers.ts';

const catalog = await Catalog.open();
const phone = await catalog.device('phone-slim');
const skip = await launch([]).then(async (b) => (await b.close(), false as const), () => 'Chrome or Edge is not installed');
const code = (c: string) => (e: unknown) => e instanceof BezelError && e.code === c;

async function serve(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const hits: string[] = [];
  const server = createServer((req, res) => (hits.push(req.url!), handler(req, res)));
  server.on('upgrade', (req, socket) => (hits.push(`upgrade ${req.url}`), socket.destroy()));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { hits, port: (server.address() as { port: number }).port, [Symbol.asyncDispose]: () => new Promise<void>((ok) => (server.closeAllConnections(), server.close(() => ok()))) };
}

describe('capture', { skip, concurrency: 2 }, () => {
  test('uses the device viewport and pixel ratio', async (t) => {
    const p = await cleaned(t, project());
    const s = await cleaned(t, serve((_q, r) => r.setHeader('content-type', 'text/html').end('<style>body{margin:0;background:rgb(40,80,220)}</style>')));
    const r = await capture({ url: `http://127.0.0.1:${s.port}/`, out: 'a.png', root: p.dir, device: phone });
    assert.deepEqual([r.width, r.height], [390 * 3, 845 * 3]);
    assert.deepEqual((await raster(path.join(p.dir, 'a.png'))).at(500, 500).slice(0, 3), [40, 80, 220]);
  });

  test('refuses other sites, file pages and credentials before opening a browser', async (t) => {
    const p = await cleaned(t, project());
    for (const [url, want] of [
      ['https://example.com/', 'E_NETWORK'],
      ['http://169.254.169.254/latest/meta-data', 'E_NETWORK'],
      ['http://192.168.0.1/', 'E_NETWORK'],
      ['http://localhost.example.com/', 'E_NETWORK'],
      ['file:///etc/passwd', 'E_USAGE'],
      ['javascript:alert(1)', 'E_USAGE'],
      ['http://me:pw@localhost/', 'E_USAGE'],
      ['nonsense', 'E_USAGE'],
    ] as const) {
      await assert.rejects(capture({ url, out: 'a.png', root: p.dir, device: phone }), code(want), url);
    }
  });

  test('a local page cannot reach other hosts by request, redirect, frame or socket', async (t) => {
    const p = await cleaned(t, project());
    // The outside world, played by a second local port reached through a name that must not resolve.
    const outside = await cleaned(t, serve((_q, r) => r.end('secret')));
    const away = `http://outside.example:${outside.port}`;
    const s = await cleaned(t, serve((q, r) => {
      if (q.url === '/go') return void r.writeHead(302, { location: `${away}/redirected` }).end();
      r.setHeader('content-type', 'text/html').end(`<body><img src="${away}/img"><img src="/go"><iframe src="${away}/frame"></iframe><iframe src="file:///C:/Windows/win.ini"></iframe>
        <script>fetch('${away}/fetch').catch(()=>{}); new WebSocket('ws://outside.example:${outside.port}/ws'); navigator.serviceWorker?.register('/sw.js').catch(()=>{});</script>`);
    }));
    const r = await capture({ url: `http://127.0.0.1:${s.port}/`, out: 'a.png', root: p.dir, device: phone, wait: 300 });
    assert.deepEqual(outside.hits, []);
    assert.ok(r.blocked.some((h) => h.includes('outside.example')), JSON.stringify(r.blocked));
    assert.ok(!s.hits.includes('/sw.js'), 'service worker was registered');
  });

  test('a page that redirects itself away is not captured', async (t) => {
    const p = await cleaned(t, project());
    const s = await cleaned(t, serve((_q, r) => void r.writeHead(302, { location: 'http://outside.example/' }).end()));
    await assert.rejects(capture({ url: `http://127.0.0.1:${s.port}/`, out: 'a.png', root: p.dir, device: phone }), BezelError);
  });
});

describe('live renderer', { skip }, () => {
  test('maps the screenshot upright onto the real model', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 1170, 2534);
    const r = await renderLive({ catalog, root: p.dir, out: 'o.png', device: 'phone-slim', screen: 'a.png', camera: { yaw: 0, pitch: 0 }, size: '600x800', lod: 1 });
    assert.deepEqual([r.output.width, r.output.height], [600, 800]);
    const image = await raster(path.join(p.dir, 'o.png'));
    // 6.3-inch phone centred at 80% of the height: the quarters sit well inside these points.
    for (const [name, x, y] of [['tl', 240, 260], ['tr', 360, 260], ['br', 360, 560], ['bl', 240, 560]] as const) {
      assert.ok(distance(image.at(x, y), QUADRANTS[name]) <= 12, `${name} is ${image.at(x, y)}`);
    }
  });

  test('a phone on its side shows a landscape screenshot upright', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 2534, 1170);
    await renderLive({ catalog, root: p.dir, out: 'o.png', device: 'phone-slim', orientation: 'landscape', screen: 'a.png', camera: { yaw: 0, pitch: 0 }, size: '800x600', lod: 1 });
    const image = await raster(path.join(p.dir, 'o.png'));
    for (const [name, x, y] of [['tl', 260, 240], ['tr', 560, 240], ['br', 560, 360], ['bl', 260, 360]] as const) assert.ok(distance(image.at(x, y), QUADRANTS[name]) <= 12, `${name} is ${image.at(x, y)}`);
    await assert.rejects(renderLive({ catalog, root: p.dir, out: 'p.png', device: 'laptop-thin', orientation: 'portrait', screen: 'a.png' }), code('E_UNSUPPORTED'));
  });

  test('pale metal keeps its shading instead of burning out', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 400, 860);
    await renderLive({ catalog, root: p.dir, out: 'o.png', device: 'phone-slim', finish: 'silver', screen: 'a.png', camera: { yaw: 158, pitch: 8 }, background: 'transparent', size: '400x400', lod: 1 });
    const { data } = await sharp(path.join(p.dir, 'o.png')).raw().toBuffer({ resolveWithObject: true });
    let [solid, white] = [0, 0];
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 250) (solid++, Math.min(data[i]!, data[i + 1]!, data[i + 2]!) > 250 && white++);
    assert.ok(solid > 10_000 && white / solid < 0.02, `${((white / solid) * 100).toFixed(1)}% of the back is pure white`);
  });

  test('glare 0 keeps the exact screenshot colours and a higher glare adds reflection', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 1170, 2534);
    const at = async (glare: number) => {
      await renderLive({ catalog, root: p.dir, out: `${glare}.png`, device: 'phone-slim', screen: 'a.png', camera: { yaw: 0, pitch: 0 }, size: '300x400', lod: 1, glare });
      return (await raster(path.join(p.dir, `${glare}.png`))).at(120, 130);
    };
    const [none, strong] = [await at(0), await at(2)];
    assert.ok(distance(none, QUADRANTS.tl) <= 3, `glare 0 gives ${none}`);
    assert.ok(distance(strong, QUADRANTS.tl) > distance(none, QUADRANTS.tl) + 5, `glare 2 gives ${strong}`);
  });

  test('turning the camera keeps a transparent background and shows the back without the screenshot', async (t) => {
    const p = await cleaned(t, project());
    await sharp({ create: { width: 390, height: 844, channels: 3, background: '#ff00ff' } }).png().toFile(path.join(p.dir, 'a.png'));
    await renderLive({ catalog, root: p.dir, out: 'o.png', device: 'phone-slim', screen: 'a.png', camera: { yaw: 180 }, background: 'transparent', size: '400x400', lod: 1 });
    const image = await raster(path.join(p.dir, 'o.png'));
    assert.equal(image.at(4, 4)[3], 0);
    for (let y = 100; y < 300; y += 20) for (let x = 120; x < 280; x += 20) assert.ok(distance(image.at(x, y), [255, 0, 255]) > 60, `screenshot shows through the back at ${x},${y}`);
  });
});
