import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { project, quadrants, repo } from '../../../tests/helpers.ts';

const connect = async (root: string) => {
  const client = new Client({ name: 'bezelcraft-tests', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--conditions=bezelcraft-source', '--no-warnings', path.join(repo, 'packages/mcp/src/main.ts'), '--root', root], stderr: 'pipe' }));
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

  test('search, inspect, render, re-render and credit form one flow', async () => {
    const found = (await call('search_assets', { query: 'slim phone', limit: 3 })).structuredContent;
    assert.equal(found.items[0].id, 'phone-slim');
    const detail = (await call('inspect_asset', { id: 'phone-slim' })).structuredContent;
    assert.equal(detail.poses[0].screens[0].capture.viewport.width, 390);
    assert.ok((await call('list_presets')).structuredContent.items.length >= 8);
    const r = await call('render_mockup', { screens: { main: 'home.png' }, device: 'phone-slim', out: 'mockups/a.png', size: '480', save_recipe: 'mockups/a.recipe.json', preview: true });
    assert.ok(!r.isError, r.content[0]?.text);
    assert.equal(r.structuredContent.output.path, 'mockups/a.png');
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
