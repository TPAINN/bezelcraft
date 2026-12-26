import assert from 'node:assert/strict';
import { cp, mkdir, open, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { describe, test } from 'node:test';
import sharp from 'sharp';
import { BezelError, Catalog, LIMITS, fetchAsset, render, resolveInput, resolveOutput, validateModel } from '../src/index.ts';
import { cleaned, project, quadrants, repo } from '../../../tests/helpers.ts';

const catalog = await Catalog.open();
const code = (c: string) => (e: unknown) => {
  assert.ok(e instanceof BezelError, `expected a BezelError, got ${e}`);
  assert.equal(e.code, c, e.message);
  return true;
};
const recipe = (src: string) => ({ recipeVersion: 1 as const, preset: 'front', devices: [{ slot: 'device', screen: { src } }], output: { width: 320 } });

describe('project folder is a hard boundary', () => {
  test('traversal, absolute and UNC paths are refused before the disk is touched', async (t) => {
    const p = await cleaned(t, project());
    for (const bad of ['../x.png', 'a/../../x.png', path.resolve('/etc/passwd'), '\\\\127.0.0.1\\share\\x.png', '//127.0.0.1/share/x.png', 'a\0.png']) {
      if (process.platform !== 'win32' && bad.startsWith('\\\\')) continue; // a normal file name there
      await assert.rejects(resolveInput(p.dir, bad), code('E_PATH_SCOPE'), bad);
      await assert.rejects(resolveOutput(p.dir, bad, true), code('E_PATH_SCOPE'), bad);
    }
  });

  test('links cannot be used to read or write outside', async (t) => {
    const p = await cleaned(t, project());
    const other = await cleaned(t, project());
    await quadrants(path.join(other.dir, 'secret.png'), 40, 40);
    // Folder junctions need no special rights on Windows; file links do.
    await symlink(other.dir, path.join(p.dir, 'link'), 'junction');
    await assert.rejects(resolveInput(p.dir, 'link/secret.png'), code('E_PATH_SCOPE'));
    await assert.rejects(resolveOutput(p.dir, 'link/new.png', false), code('E_PATH_SCOPE'));
    await assert.rejects(resolveOutput(p.dir, 'link/deep/er/new.png', false), code('E_PATH_SCOPE'));
    await assert.rejects(render({ recipe: recipe('link/secret.png'), out: 'o.png', root: p.dir, catalog }), code('E_PATH_SCOPE'));
    assert.deepEqual(await readdir(other.dir), ['secret.png']);
    try {
      await symlink(path.join(other.dir, 'secret.png'), path.join(p.dir, 'out.png'), 'file');
    } catch {
      return t.diagnostic('file links are not permitted for this user; folder links were checked');
    }
    await assert.rejects(resolveOutput(p.dir, 'out.png', true), code('E_PATH_SCOPE'));
  });

  test('a recipe can reach sideways inside the project but not out of it', async (t) => {
    const p = await cleaned(t, project());
    await mkdir(path.join(p.dir, 'app/recipes'), { recursive: true });
    await mkdir(path.join(p.dir, 'app/shots'));
    await quadrants(path.join(p.dir, 'app/shots/a.png'), 390, 844);
    await quadrants(path.join(p.dir, 'outside.png'), 390, 844);
    const root = path.join(p.dir, 'app');
    const base = path.join(root, 'recipes');
    await render({ recipe: recipe('../shots/a.png'), base, out: 'o.png', root, catalog });
    await assert.rejects(render({ recipe: recipe('../../outside.png'), base, out: 'p.png', root, catalog }), code('E_PATH_SCOPE'));
  });

  test('nothing is overwritten unless asked', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 390, 844);
    await writeFile(path.join(p.dir, 'o.png'), 'keep me');
    await assert.rejects(render({ recipe: recipe('a.png'), out: 'o.png', root: p.dir, catalog }), code('E_EXISTS'));
    assert.equal(await readFile(path.join(p.dir, 'o.png'), 'utf8'), 'keep me');
    await render({ recipe: recipe('a.png'), out: 'o.png', root: p.dir, catalog, overwrite: true });
    assert.equal((await sharp(path.join(p.dir, 'o.png')).metadata()).format, 'png');
    assert.deepEqual((await readdir(p.dir)).sort(), ['a.png', 'o.png'], 'temporary files are left behind');
  });

  test('a saved recipe is protected like a picture, and a screenshot cannot be replaced by its own mockup', async (t) => {
    const p = await cleaned(t, project());
    const shot = await readFile(await quadrants(path.join(p.dir, 'a.png'), 390, 844));
    await writeFile(path.join(p.dir, 'mine.recipe.json'), 'keep me');
    const job = { recipe: recipe('a.png'), root: p.dir, catalog };
    await assert.rejects(render({ ...job, out: 'o.png', saveRecipe: 'mine.recipe.json' }), code('E_EXISTS'));
    assert.deepEqual((await readdir(p.dir)).sort(), ['a.png', 'mine.recipe.json'], 'refused before anything was written');
    assert.equal(await readFile(path.join(p.dir, 'mine.recipe.json'), 'utf8'), 'keep me');
    await assert.rejects(render({ ...job, out: 'a.png', overwrite: true }), code('E_USAGE'));
    assert.deepEqual(await readFile(path.join(p.dir, 'a.png')), shot);
  });
});

describe('hostile input', () => {
  test('files that are not PNG, JPEG or WebP are refused, whatever they are called', async (t) => {
    const p = await cleaned(t, project());
    const cases: [string, string | Buffer][] = [
      ['svg.png', '<svg xmlns="http://www.w3.org/2000/svg"><image href="file:///etc/passwd"/></svg>'],
      ['text.png', 'hello'],
      ['empty.png', ''],
      ['gif.png', Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1')],
    ];
    for (const [name, data] of cases) {
      await writeFile(path.join(p.dir, name), data);
      await assert.rejects(render({ recipe: recipe(name), out: 'o.png', root: p.dir, catalog }), code('E_INPUT'), name);
    }
  });

  test('a truncated image is an input error, not a half-rendered result', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 1170, 2535);
    const whole = await sharp(path.join(p.dir, 'a.png')).jpeg().toBuffer();
    await writeFile(path.join(p.dir, 'cut.jpg'), whole.subarray(0, whole.length / 2));
    await assert.rejects(render({ recipe: recipe('cut.jpg'), out: 'o.png', root: p.dir, catalog }), code('E_INPUT'));
    assert.ok(!(await readdir(p.dir)).includes('o.png'));
  });

  test('a small file that claims enormous dimensions is refused without decoding', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 10, 10);
    const png = await readFile(path.join(p.dir, 'a.png'));
    const { crc32 } = await import('node:zlib');
    png.writeUInt32BE(60_000, 16);
    png.writeUInt32BE(60_000, 20);
    png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
    await writeFile(path.join(p.dir, 'bomb.png'), png);
    const before = process.memoryUsage().rss;
    await assert.rejects(render({ recipe: recipe('bomb.png'), out: 'o.png', root: p.dir, catalog }), code('E_LIMIT'));
    assert.ok(process.memoryUsage().rss - before < 100e6);
  });

  test('a screenshot over the size limit is refused before it is read', async (t) => {
    const p = await cleaned(t, project());
    // A sparse file: large on paper, nothing to write.
    const file = await open(path.join(p.dir, 'huge.png'), 'w');
    await file.truncate(LIMITS.inputBytes + 1);
    await file.close();
    await assert.rejects(render({ recipe: recipe('huge.png'), out: 'o.png', root: p.dir, catalog }), code('E_LIMIT'));
  });

  test('oversized output is refused up front', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 390, 844);
    for (const output of [{ width: 8000, height: 8000 }, { width: 8192, height: 5000 }]) {
      await assert.rejects(render({ recipe: { ...recipe('a.png'), output }, out: 'o.png', root: p.dir, catalog }), code('E_LIMIT'));
    }
    assert.ok(LIMITS.outputPixels >= 3840 * 2160, '4K must stay possible');
  });

  test('headlines are drawn as text, never as markup', async (t) => {
    const p = await cleaned(t, project());
    await quadrants(path.join(p.dir, 'a.png'), 390, 844);
    await render({ recipe: { ...recipe('a.png'), text: [{ text: '</svg><script>&"' }] }, out: 'o.svg', root: p.dir, catalog });
    const svg = await readFile(path.join(p.dir, 'o.svg'), 'utf8');
    assert.ok(!/<script/i.test(svg));
    assert.equal(svg.match(/<\/svg>\s*$/g)?.length, 1);
    for (const href of svg.matchAll(/href="([^"]{0,40})/g)) assert.match(href[1]!, /^(data:image\/png;base64|#)/);
  });

  test('damaged or dangerous models are reported', async (t) => {
    const p = await cleaned(t, project());
    const good = await readFile(path.join(repo, catalog.file(catalog.entry('phone-slim'), { role: 'model', lod: 1 }).path));
    const write = async (name: string, data: Buffer) => {
      await writeFile(path.join(p.dir, name), data);
      return path.join(p.dir, name);
    };
    assert.equal((await validateModel(await write('good.glb', good))).ok, true);
    await assert.rejects(validateModel(await write('cut.glb', good.subarray(0, 900))), code('E_INPUT'));
    await assert.rejects(validateModel(await write('not.glb', Buffer.from('hello, this is not a model'))), code('E_INPUT'));
    const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'http://127.0.0.1/x.bin', byteLength: 4 }] }).padEnd(120));
    const head = Buffer.alloc(20);
    [0x46546c67, 2, 20 + json.length, json.length, 0x4e4f534a].forEach((v, i) => head.writeUInt32LE(v, i * 4));
    const report = await validateModel(await write('remote.glb', Buffer.concat([head, json])));
    assert.equal(report.ok, false);
    assert.ok(report.problems.some((x) => x.code === 'EXTERNAL_REFERENCE'));
  });
});

describe('downloads', () => {
  /** A catalog whose files are missing locally, served by a small local host. */
  async function remote(reply: (file: Buffer) => { status?: number; headers?: Record<string, string>; body?: Buffer }) {
    const p = await project();
    await mkdir(path.join(p.dir, 'data/catalog'), { recursive: true });
    const registry = await readFile(path.join(repo, 'catalog/registry.json'));
    await writeFile(path.join(p.dir, 'data/catalog/registry.json'), registry);
    for (const dir of ['devices', 'presets']) {
      await mkdir(path.join(p.dir, 'data/catalog', dir), { recursive: true });
      for (const f of await readdir(path.join(repo, 'catalog', dir))) await writeFile(path.join(p.dir, 'data/catalog', dir, f), await readFile(path.join(repo, 'catalog', dir, f)));
    }
    let hits = 0;
    const server = createServer(async (req, res) => {
      hits++;
      const r = reply(await readFile(path.join(repo, new URL(req.url!, 'http://x').pathname)));
      res.writeHead(r.status ?? 200, r.headers).end(r.body);
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    return {
      root: p.dir,
      catalog: await Catalog.open(path.join(p.dir, 'data')),
      url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
      hits: () => hits,
      async [Symbol.asyncDispose]() {
        server.close();
        await p[Symbol.asyncDispose]();
      },
    };
  }

  test('a matching file is saved', async (t) => {
    const r = await cleaned(t, remote((body) => ({ body })));
    const got = await fetchAsset(r.catalog, 'phone-slim', { root: r.root, out: 'assets', format: 'glb', registry: r.url });
    assert.equal(got.source, 'registry');
    assert.equal((await validateModel(path.join(r.root, got.file.path))).ok, true);
  });

  test('a changed, longer or redirected file is never saved', async (t) => {
    for (const [want, reply] of [
      ['E_INTEGRITY', (b: Buffer) => ({ body: Buffer.concat([b.subarray(0, -1), Buffer.from([b.at(-1)! ^ 1])]) })],
      ['E_INTEGRITY', (b: Buffer) => ({ body: Buffer.concat([b, Buffer.alloc(200_000)]) })],
      ['E_NETWORK', () => ({ status: 302, headers: { location: 'http://127.0.0.1:1/' } })],
      ['E_NETWORK', () => ({ status: 404 })],
    ] as const) {
      const r = await cleaned(t, remote(reply as never));
      await assert.rejects(fetchAsset(r.catalog, 'phone-slim', { root: r.root, out: 'assets', format: 'glb', registry: r.url }), code(want));
      assert.deepEqual(await readdir(path.join(r.root, 'assets')).catch(() => []), []);
      assert.equal(r.hits(), 1);
    }
  });

  test('plain http hosts are refused, and nothing is contacted without a host', async (t) => {
    const r = await cleaned(t, remote((body) => ({ body })));
    await assert.rejects(fetchAsset(r.catalog, 'phone-slim', { root: r.root, out: 'assets', format: 'glb', registry: 'http://example.com' }), code('E_USAGE'));
    await assert.rejects(fetchAsset(r.catalog, 'phone-slim', { root: r.root, out: 'assets', format: 'glb' }), code('E_NETWORK'));
    assert.equal(r.hits(), 0);
  });
});

test('a damaged file in the installed catalogue stops the render', async (t) => {
  const p = await cleaned(t, project());
  await Promise.all(['catalog', 'assets/plates/hero-phone'].map((d) => cp(path.join(repo, d), path.join(p.dir, 'data', d), { recursive: true })));
  await quadrants(path.join(p.dir, 'shot.png'), 393, 852);
  const copy = await Catalog.open(path.join(p.dir, 'data'));
  const job = { recipe: { recipeVersion: 1 as const, preset: 'hero-phone', devices: [{ slot: 'phone', screen: { src: 'shot.png' } }], output: { width: 320 } }, root: p.dir, catalog: copy };
  await render({ ...job, out: 'before.png' });
  const plate = path.join(p.dir, 'data/assets/plates/hero-phone/graphite.webp');
  const bytes = await readFile(plate);
  bytes[bytes.length >> 1]! ^= 1;
  await writeFile(plate, bytes);
  await assert.rejects(render({ ...job, out: 'after.png' }), code('E_INTEGRITY'));
  assert.ok(!(await readdir(p.dir)).includes('after.png'));
});
