/**
 * Looks at the 3D models from every side.
 *   node --conditions=bezelcraft-source scripts/views.mjs [device ...] [--out folder] [--models folder] [--no-turn] [--web] [--lod n]
 *
 * For each device and pose it writes one sheet with six flat views to one scale, a
 * millimetre ruler, two angled views and close-ups, and one sheet with 24 steps of a full turn.
 * The pictures come from the exported .glb files, not from Blender.
 */
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { launch } from '../packages/live/src/browser.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const take = (name, other) => { const i = args.indexOf(name); return i < 0 ? other : args.splice(i, 2)[1]; };
const out = path.resolve(root, take('--out', 'out/views'));
const models = path.resolve(root, take('--models', 'assets/devices'));
const specs = path.resolve(root, take('--specs', 'catalog/devices'));
const lod = take('--lod', '0');
const web = args.includes('--web') ? '.web' : '';
const turn = !args.includes('--no-turn');
const wanted = args.filter((a) => !a.startsWith('--'));
await mkdir(out, { recursive: true });

const three = path.join(root, 'node_modules/three');
const live = path.join(root, 'packages/live/src');
const ORIGIN = 'http://views.invalid';
const PAGE = `<!doctype html><script type="importmap">{"imports":{"three":"${ORIGIN}/three/build/three.module.js","three/addons/":"${ORIGIN}/three/examples/jsm/"}}</script><script type="module" src="/views.js"></script>`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/**
 * Upright test picture: a thin line along the edge, two letters near each corner and an arrow that points up.
 * The letters stay inside the safe area, or a round screen or a camera would hide them.
 */
function testPicture(w, h, safe, round) {
  const s = Math.min(w, h);
  const line = Math.max(1, Math.round(s * 0.006));
  const [top, right, bottom, left] = ['top', 'right', 'bottom', 'left'].map((k) => Math.max(s * 0.12, safe[k] + s * 0.03));
  const f = Math.round(s * 0.09);
  const mark = (x, y, a, t) => `<text x="${x}" y="${y}" text-anchor="${a}" font-family="Arial" font-weight="700" font-size="${f}" fill="#fff">${t}</text>`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#315a73"/><stop offset="1" stop-color="#16303f"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><rect x="${line / 2}" y="${line / 2}" width="${w - line}" height="${h - line}" rx="${round ? w / 2 : 0}" fill="none" stroke="#ffd21f" stroke-width="${line}"/>${mark(left, top + f, 'start', 'TL')}${mark(w - right, top + f, 'end', 'TR')}${mark(left, h - bottom, 'start', 'BL')}${mark(w - right, h - bottom, 'end', 'BR')}<path d="M${w / 2} ${h / 2 - s * 0.2}l${s * 0.12} ${s * 0.15}h${-s * 0.07}v${s * 0.22}h${-s * 0.1}v${-s * 0.22}h${-s * 0.07}z" fill="#fff"/></svg>`);
}

/** Close-ups by kind of device: name, direction to the viewer, target as a fraction of the size, and how much is shown in mm. */
function closeUps(body, size, box) {
  const [w, h, d] = size;
  const at = (x, y, z) => [box.min[0] + x * w, box.min[1] + y * h, box.min[2] + z * d];
  if (body.kind === 'slab' && (body.crease?.angle ?? 180) >= 180) {
    const s = Math.min(w, h);
    return [
      ['Lower edge', [0.18, -0.95, 0.5], at(0.5, 0, 0.5), Math.min(w * 1.04, 90)],
      ['Back, upper corner', [0.45, 0.35, -1], at(0.72, 0.84, 0), s * 0.72],
      ['Front, upper corner', [0.55, 0.6, 1], at(0.84, 0.94, 1), Math.min(s * 0.42, 40)],
      ['Side keys', [1, 0.12, 0.5], at(1, 0.68, 0.5), Math.min(h * 0.55, 90)],
    ];
  }
  if (body.kind === 'laptop' && body.hinge > 180) {
    return [
      ['Hinge', [0.8, 0.9, 1], at(0.86, 0.98, 0.5), 120],
      ['Side', [1, 0.2, 0.15], at(1, 0.5, 0.5), Math.max(h, d) * 1.1],
      ['Underside and feet', [0.35, 0.2, -1], at(0.5, 0.45, 0), w * 0.9],
      ['Openings', [1, 0.1, -0.1], at(1, 0.75, 0.3), 120],
    ];
  }
  if (body.kind === 'laptop') {
    return [
      ['Left openings', [-1, 0.3, 0.12], at(0, 0.02, 0.45), 110],
      ['Right openings', [1, 0.3, 0.12], at(1, 0.02, 0.45), 110],
      ['Keyboard and trackpad', [0.1, 1, 0.75], at(0.5, 0.05, 0.62), w * 0.75],
      ['Camera and corner', [0.2, 0.15, 1], at(0.75, 0.93, 0.15), w * 0.55],
    ];
  }
  if (body.kind === 'display') {
    return [
      ['Openings from below', [-0.3, -0.75, -1], [body.openings?.some((o) => o.side === 'bottom') ? 20 : w * 0.22, box.max[1] - body.height * 0.9, -body.depth / 2], body.housing === 'lower' ? 420 : 240],
      ['Stand', [-0.8, 0.35, -1], at(0.5, 0.2, 0.3), Math.min(w * 0.6, 460)],
      ['Front, upper corner', [0.5, 0.35, 1], [w / 2 - 14, box.max[1] - 12, body.depth / 2], 70],
      ['Side', [1, 0.12, -0.25], at(0.95, 0.6, 0.4), Math.min(h * 0.7, 330)],
    ];
  }
  if (body.kind === 'watch') {
    return [
      ['Crown', [1, 0.3, 0.5], at(0.95, 0.52, 0.75), 34],
      ['Sensor side', [0.35, 0.2, -1], at(0.5, 0.5, 0.6), 60],
      ['Glass edge', [0.7, 0.55, 0.75], at(0.8, 0.62, 0.95), 30],
      ['Strap end', [0.4, -0.5, 1], at(0.5, 0.28, 0.9), 44],
    ];
  }
  return [];
}

const browser = await launch(['--host-resolver-rules=MAP * ~NOTFOUND']);
try {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 64, height: 64 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(e.message));
  let glb;
  let shot;
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const js = async (file, strip) => { const t = await readFile(file, 'utf8'); return route.fulfill({ contentType: 'text/javascript', body: strip ? stripTypeScriptTypes(t) : t }); };
    if (url.origin !== ORIGIN) return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
    if (url.pathname === '/views.js') return js(path.join(root, 'scripts/views/page.js'));
    if (url.pathname === '/live/stage.js') return js(path.join(live, 'stage.ts'), true);
    if (url.pathname.startsWith('/three/')) return js(path.join(three, url.pathname.slice(7)));
    if (url.pathname === '/model.glb') return route.fulfill({ contentType: 'model/gltf-binary', body: glb });
    if (url.pathname === '/shot.png') return route.fulfill({ contentType: 'image/png', body: shot });
    return route.fulfill({ status: 404, body: '' });
  });

  const ids = (await readdir(specs)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((id) => !wanted.length || wanted.includes(id));
  for (const id of ids) {
    const device = JSON.parse(await readFile(path.join(specs, `${id}.json`), 'utf8'));
    if (device.category === 'browser' || !device.poses.some((p) => ['slab', 'laptop', 'display', 'watch'].includes(p.body.kind))) continue;
    // The palest finish shows openings and edges best.
    const light = (f) => [1, 3, 5].reduce((n, i) => n + parseInt(f.body.slice(i, i + 2), 16), 0);
    const finish = device.finishes.reduce((a, c) => (light(c) > light(a) ? c : a));
    for (const pose of device.poses) {
      const many = device.poses.length > 1;
      const name = many ? `${id}.${pose.id}` : id;
      const file = path.join(models, id, device.version, `${many ? `${pose.id}.` : ''}lod${lod}${web}.glb`);
      glb = await readFile(file).catch(() => undefined);
      if (!glb) { console.log(`${name}: no model at ${path.relative(root, file)}`); continue; }
      const { rect, radius, safeArea } = pose.screens[0];
      const long = 1600 / Math.max(rect.w, rect.h);
      const safe = Object.fromEntries(['top', 'right', 'bottom', 'left'].map((k) => [k, (safeArea?.[k] ?? 0) * long]));
      shot = await sharp(testPicture(Math.round(rect.w * long), Math.round(rect.h * long), safe, radius >= Math.min(rect.w, rect.h) / 2)).png().toBuffer();
      await page.goto(`${ORIGIN}/`);
      await page.waitForFunction('window.views', undefined, { timeout: 30_000 });
      const box = await page.evaluate(([f, s]) => window.views.load(f, s), [finish, pose.screens.map((s) => s.id)]);
      const size = box.max.map((v, i) => v - box.min[i]);
      const [W, H, D] = size;
      const mid = box.max.map((v, i) => (v + box.min[i]) / 2);
      const shoot = async (o) => Buffer.from(await page.evaluate((x) => window.views.shoot(x), o), 'base64');

      // Six flat views, unfolded around the front so that touching sides line up.
      const gap = Math.max(W, H) * 0.06;
      const px = Math.min(1560 / (2 * W + 2 * D + 3 * gap), 1180 / (H + 2 * D + 2 * gap));
      const m = 1; // a little air, so antialiased edges are not cut
      const flat = async (from, up, w, h) => shoot({ from, up, at: mid, width: w + 2 * m, height: h + 2 * m, px });
      const X = [40, 40 + (D + gap) * px, 40 + (D + W + 2 * gap) * px, 40 + (2 * D + W + 3 * gap) * px];
      const Y = [90, 90 + (D + gap) * px, 90 + (D + H + 2 * gap) * px];
      const cells = [
        ['Top', [0, 1, 0], [0, 0, -1], W, D, X[1], Y[0]],
        ['Left', [-1, 0, 0], [0, 1, 0], D, H, X[0], Y[1]],
        ['Front', [0, 0, 1], [0, 1, 0], W, H, X[1], Y[1]],
        ['Right', [1, 0, 0], [0, 1, 0], D, H, X[2], Y[1]],
        ['Rear', [0, 0, -1], [0, 1, 0], W, H, X[3], Y[1]],
        ['Bottom', [0, -1, 0], [0, 0, 1], W, D, X[1], Y[2]],
      ];
      const layers = [];
      let text = '';
      const label = (x, y, t, s = 15, c = '#3c3c38') => { text += `<text x="${x}" y="${y}" font-family="Arial" font-size="${s}" fill="${c}">${esc(t)}</text>`; };
      for (const [t, from, up, w, h, x, y] of cells) {
        layers.push({ input: await flat(from, up, w, h), left: Math.round(x - m * px), top: Math.round(y - m * px) });
        label(x, y - 8, t, 14, '#77776f');
      }
      // Ruler
      const step = [1, 2, 5, 10, 20, 50, 100, 200].find((v) => v * px >= 14) ?? 200;
      const n = 10;
      const ry = Y[2] + D * px + 44;
      for (let i = 0; i <= n; i++) text += `<path d="M${X[1] + i * step * px} ${ry}v${i % 5 ? 7 : 13}" stroke="#3c3c38" stroke-width="1.2"/>`;
      text += `<path d="M${X[1]} ${ry}h${n * step * px}" stroke="#3c3c38" stroke-width="1.2"/>`;
      label(X[1], ry + 30, `0`, 13);
      label(X[1] + n * step * px - 14, ry + 30, `${n * step} mm`, 13);
      label(40, 38, `${device.name}${many ? `, ${pose.label.toLowerCase()}` : ''}`, 26, '#1c1c1a');
      label(40, 62, `${id} ${device.version}   outer size of the mesh ${W.toFixed(2)} x ${H.toFixed(2)} x ${D.toFixed(2)} mm (with everything that stands out)`, 14, '#77776f');

      // Angled views and close-ups on the right.
      /** How much must be in view, looking from `from`, to hold the whole model. */
      const extent = (from) => {
        const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
        const z = unit(from);
        const x = unit([z[2], 0, -z[0]]);
        const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
        const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
        const half = size.map((v) => v / 2);
        return 2 * Math.max(dot(half, x.map(Math.abs)), dot(half, y.map(Math.abs)));
      };
      const right = 1680;
      const big = 440;
      const angled = [['Front, from the right', [0.62, 0.32, 1]], ['Rear, from the left', [0.62, 0.32, -1]]];
      for (const [i, [t, from]] of angled.entries()) {
        const s = extent(from) * 1.12;
        layers.push({ input: await shoot({ from, at: mid, width: s, height: s, px: big / s, perspective: 16 }), left: right + i * (big + 20), top: 90 });
        label(right + i * (big + 20), 82, t, 14, '#77776f');
      }
      for (const [i, [t, from, at, s]] of closeUps(pose.body, size, box).entries()) {
        const x = right + (i % 2) * (big + 20);
        const y = 90 + big + 40 + Math.floor(i / 2) * (330 + 34);
        layers.push({ input: await shoot({ from, at, width: s, height: s * 0.75, px: big / s, perspective: 16 }), left: x, top: y });
        label(x, y - 8, `${t} (${Math.round(s)} mm wide)`, 14, '#77776f');
      }
      const width = right + 2 * big + 60;
      const height = Math.max(Math.round(ry + 60), 90 + big + 40 + 2 * 364 + 20);
      const base = () => sharp({ create: { width, height, channels: 3, background: '#e9e9e4' } });
      await base().composite([...layers, { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${text}</svg>`) }]).png({ compressionLevel: 8 }).toFile(path.join(out, `${name}.png`));

      if (turn) {
        const [cols, cell] = [8, 300];
        const frames = [];
        let marks = '';
        for (let i = 0; i < 24; i++) {
          const a = (i * 15 * Math.PI) / 180;
          // Seen a little from above, with the near side larger than the far side.
          const across = Math.hypot(W, D);
          const s = Math.max(H * 0.98 + across * 0.2, across) * 1.1;
          const [x, y] = [(i % cols) * cell, Math.floor(i / cols) * cell];
          // Drawn three times as large and reduced, or thin seams would break up into dashes.
          const large = await shoot({ from: [Math.sin(a), 0.2, Math.cos(a)], at: mid, width: s, height: s, px: (3 * cell) / s, perspective: 14 });
          frames.push({ input: await sharp(large).resize(cell, cell).png().toBuffer(), left: x, top: y });
          marks += `<text x="${x + 10}" y="${y + 20}" font-family="Arial" font-size="13" fill="#77776f">${i * 15}°</text>`;
        }
        await sharp({ create: { width: cols * cell, height: 3 * cell, channels: 3, background: '#e9e9e4' } }).composite([...frames, { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cols * cell}" height="${3 * cell}">${marks}</svg>`) }]).png({ compressionLevel: 8 }).toFile(path.join(out, `${name}.turn.png`));
      }
      console.log(`${name.padEnd(28)} ${W.toFixed(2)} x ${H.toFixed(2)} x ${D.toFixed(2)} mm`);
    }
  }
} finally {
  await browser.close();
}
