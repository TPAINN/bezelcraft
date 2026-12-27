import assert from 'node:assert/strict';
import { access, open, readFile, readdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import sharp from 'sharp';
import { cli, project, quadrants, repo } from '../../../tests/helpers.ts';

const connect = async (root: string, ...more: string[]) => {
  const client = new Client({ name: 'bezelcraft-tests', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--conditions=bezelcraft-source', '--no-warnings', path.join(repo, 'packages/mcp/src/main.ts'), '--root', root, ...more], stderr: 'pipe' }));
  return client;
};
type Result = { isError?: boolean; content: { type: string; text?: string; mimeType?: string; data?: string }[]; structuredContent?: any };
const problem = (r: Result) => JSON.parse(r.content[0]!.text!).error.code;

describe('MCP server over stdio', () => {
  let p: Awaited<ReturnType<typeof project>>;
  let client: Client;
  const call = async (name: string, args: object = {}) => (await client.callTool({ name, arguments: args as Record<string, unknown> })) as Result;
  before(async () => {
    p = await project();
    await quadrants(path.join(p.dir, 'home.png'), 780, 1690);
    client = await connect(p.dir);
  });
  after(async () => {
    await client.close();
    await p[Symbol.asyncDispose]();
  });

  test('offers exactly the eight documented tools, each described and annotated', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), ['fetch_asset', 'get_credits', 'inspect_asset', 'list_presets', 'render_mockup', 'render_recipe', 'search_assets', 'validate_asset']);
    for (const t of tools) {
      assert.ok(t.description && t.description.length > 40, t.name);
      assert.equal(typeof t.annotations?.readOnlyHint, 'boolean', t.name);
    }
    assert.ok(JSON.stringify(tools).length < 12_000, `tool list is ${JSON.stringify(tools).length} characters; keep it small for agent context`);
  });

  test('tool arguments stay compatible: nothing removed, nothing newly required', async () => {
    const { tools } = await client.listTools();
    const contract: Record<string, [required: string[], optional: string[]]> = {
      search_assets: [[], ['query', 'category', 'license', 'renderer', 'orientation', 'fidelity', 'aspect', 'pose', 'format', 'max_bytes', 'limit', 'offset']],
      inspect_asset: [['id'], []],
      list_presets: [[], ['renderer']],
      fetch_asset: [['id', 'out_dir'], ['format', 'mask', 'lod', 'finish', 'pose', 'overwrite']],
      render_mockup: [['screens', 'out'], ['preset', 'device', 'finish', 'pose', 'orientation', 'fit', 'focus', 'background', 'shadow', 'glare', 'text', 'size', 'save_recipe', 'overwrite', 'preview']],
      render_recipe: [['recipe', 'out'], ['overwrite', 'preview']],
      validate_asset: [['path'], []],
      get_credits: [[], ['recipe', 'devices']],
    };
    for (const [name, [required, optional]] of Object.entries(contract)) {
      const schema = tools.find((t) => t.name === name)!.inputSchema as { required?: string[]; properties?: object };
      assert.deepEqual([...(schema.required ?? [])].sort(), [...required].sort(), name);
      for (const key of [...required, ...optional]) assert.ok(key in (schema.properties ?? {}), `${name}.${key} is gone`);
    }
  });

  test('a cancelled or overlong render stops and leaves no file', async () => {
    const stop = new AbortController();
    const args = { screens: { main: 'home.png' }, size: '4k', out: 'cancelled.png' };
    const running = client.callTool({ name: 'render_mockup', arguments: args }, { signal: stop.signal });
    setTimeout(() => stop.abort(), 40);
    await assert.rejects(running);
    const hasty = await connect(p.dir, '--timeout', '0.02');
    try {
      const r = (await hasty.callTool({ name: 'render_mockup', arguments: { ...args, out: 'late.png' } })) as Result;
      assert.equal(problem(r), 'E_TIMEOUT');
    } finally {
      await hasty.close();
    }
    // The server is still healthy, and by the time it has answered this the cancelled job is over.
    assert.ok(!(await call('render_mockup', { ...args, out: 'fine.png' })).isError);
    assert.deepEqual((await readdir(p.dir)).filter((f) => /cancelled|late|tmp/.test(f)), []);
  });

  test('answers never contain machine paths or environment values', async () => {
    const answers = [
      await call('render_mockup', { screens: { main: 'missing.png' }, out: 'x.png' }),
      await call('render_mockup', { screens: { main: '../../secret.png' }, out: 'x.png' }),
      await call('inspect_asset', { id: 'phone-slim' }),
      await call('validate_asset', { path: 'home.png' }),
    ];
    const text = JSON.stringify(answers).toLowerCase();
    for (const secret of [p.dir, homedir(), repo, path.basename(homedir())]) assert.ok(!text.includes(JSON.stringify(secret).slice(1, -1).toLowerCase()), `an answer contains ${secret}`);
  });

  test('search, inspect, render, re-render and credit form one flow', async () => {
    const found = (await call('search_assets', { query: 'slim phone', limit: 3 })).structuredContent;
    assert.equal(found.items[0].id, 'phone-slim');
    const detail = (await call('inspect_asset', { id: 'phone-slim' })).structuredContent;
    assert.equal(detail.poses[0].screens[0].capture.viewport.width, 420);
    assert.ok((await call('list_presets')).structuredContent.items.length >= 8);
    const r = await call('render_mockup', { screens: { main: 'home.png' }, device: 'phone-slim', out: 'mockups/a.png', size: '480', save_recipe: 'mockups/a.recipe.json', preview: true });
    assert.ok(!r.isError, r.content[0]?.text);
    assert.equal(r.structuredContent.output.path, 'mockups/a.png');
    // An agent reads all of this, so the answer must not grow with the screenshot.
    assert.deepEqual(Object.keys(r.structuredContent.screens[0].source), ['width', 'height']);
    assert.ok(r.content[0]!.text!.length < 1500, `the answer is ${r.content[0]!.text!.length} characters long`);
    const image = r.content.find((c) => c.type === 'image')!;
    assert.equal(image.mimeType, 'image/jpeg');
    assert.ok(image.data!.length < 200_000);
    const again = await call('render_recipe', { recipe: 'mockups/a.recipe.json', out: 'mockups/b.png' });
    assert.equal(again.structuredContent.output.sha256, r.structuredContent.output.sha256);
    assert.equal((await call('validate_asset', { path: 'mockups/a.recipe.json' })).structuredContent.ok, true);
    assert.equal((await call('get_credits', { recipe: 'mockups/a.recipe.json' })).structuredContent.required, false);
    const saved = await call('fetch_asset', { id: 'phone-slim', out_dir: 'assets', format: 'glb' });
    assert.equal((await call('validate_asset', { path: saved.structuredContent.file.path })).structuredContent.ok, true);
  });

  test('the command line and the server give the same answers', async () => {
    const ask = async (...args: string[]) => JSON.parse((await cli([...args, '--json'], p.dir)).stdout);
    const [a, b] = [await ask('list', 'fold', '--pose', 'book', '--aspect', '1968x2184', '--limit', '10'), (await call('search_assets', { query: 'fold', pose: 'book', aspect: '1968x2184' })).structuredContent];
    assert.deepEqual(a, { ok: true, ...b });
    assert.equal(a.items.length, 1);
    assert.deepEqual(await ask('list', 'iphone', '--limit', '10'), { ok: true, ...(await call('search_assets', { query: 'iphone' })).structuredContent });
    assert.deepEqual(await ask('describe', 'phone-fold'), { ok: true, ...(await call('inspect_asset', { id: 'phone-fold' })).structuredContent });
    const { items: credits, required } = (await call('get_credits', { devices: ['phone-slim'] })).structuredContent;
    assert.deepEqual([credits.length, credits[0].license, required], [1, 'CC0-1.0', false]);
    const own = await ask('credits', 'phone-slim');
    assert.deepEqual([own.items, own.required], [credits, required]);

    // A screenshot with transparent parts, one of the wrong shape, one that is too large, and one that is not a picture.
    await sharp({ create: { width: 420, height: 912, channels: 4, background: { r: 200, g: 40, b: 40, alpha: 0.5 } } }).png().toFile(path.join(p.dir, 'clear.png'));
    await quadrants(path.join(p.dir, 'wide.png'), 900, 500);
    const huge = await open(path.join(p.dir, 'huge.png'), 'w');
    await huge.truncate(65 * 1024 * 1024);
    await huge.close();
    await writeFile(path.join(p.dir, 'not-a-picture.png'), 'hello');
    const both = async (screen: string, more: { device?: string; fit?: string; preset?: string } = {}, out = 'same') => {
      const flags = Object.entries(more).flatMap(([k, v]) => [`--${k}`, v]);
      const c = await ask('render', '--screen', screen, ...flags, '--size', '600', '--out', `${out}-cli.png`);
      const s = await call('render_mockup', { screens: { main: screen }, ...more, size: '600', out: `${out}-mcp.png` });
      return [c.ok ? c.output.sha256 : c.error.code, s.isError ? problem(s) : s.structuredContent.output.sha256];
    };
    for (const [name, screen, more] of [['flat', 'home.png', {}], ['clear', 'clear.png', { device: 'phone-slim' }], ['studio', 'home.png', { preset: 'hero-phone' }]] as const) {
      const [c, s] = await both(screen, more, name);
      assert.match(c, /^[0-9a-f]{64}$/, name);
      assert.equal(c, s, name);
    }
    // Existing files are kept, by both.
    const kept = await readFile(path.join(p.dir, 'flat-cli.png'));
    assert.deepEqual(await both('wide.png', {}, 'flat'), ['E_EXISTS', 'E_EXISTS']);
    assert.ok(kept.equals(await readFile(path.join(p.dir, 'flat-cli.png'))));
    for (const [screen, more, want] of [
      ['../outside.png', {}, 'E_PATH_SCOPE'], ['missing.png', {}, 'E_NOT_FOUND'], ['home.png', { device: 'phone-nine' }, 'E_NOT_FOUND'], ['wide.png', { fit: 'exact' }, 'E_INPUT'],
      ['huge.png', {}, 'E_LIMIT'], ['not-a-picture.png', {}, 'E_INPUT'],
    ] as const) assert.deepEqual(await both(screen, more, 'refused'), [want, want], `${screen} ${JSON.stringify(more)}`);
    assert.deepEqual((await readdir(p.dir)).filter((f) => f.startsWith('refused')), []);
  });

  test('mistakes come back as readable tool errors', async () => {
    assert.equal(problem(await call('render_mockup', { screens: { main: '../secret.png' }, out: 'x.png' })), 'E_PATH_SCOPE');
    assert.equal(problem(await call('render_mockup', { screens: { main: 'home.png' }, out: '../x.png' })), 'E_PATH_SCOPE');
    assert.equal(problem(await call('render_mockup', { screens: { nope: 'home.png' }, out: 'x.png' })), 'E_USAGE');
    assert.equal(problem(await call('inspect_asset', { id: 'does-not-exist' })), 'E_NOT_FOUND');
    assert.equal(problem(await call('get_credits', {})), 'E_USAGE');
    assert.equal((await call('render_mockup', { screens: { main: 'home.png' } })).isError, true);
    await assert.rejects(access(path.join(p.dir, 'x.png')));
  });

  test('a server started in the home folder can browse but not touch files', async () => {
    const home = await connect(homedir());
    try {
      assert.ok(!((await home.callTool({ name: 'list_presets', arguments: {} })) as Result).isError);
      assert.equal(problem((await home.callTool({ name: 'render_mockup', arguments: { screens: { main: 'a.png' }, out: 'x.png' } })) as Result), 'E_PATH_SCOPE');
    } finally {
      await home.close();
    }
  });
});
