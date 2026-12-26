/** The plugin for Claude Code and Codex: its manifests agree, and its launcher finds the tool or says what is missing. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { repo } from './helpers.ts';

const json = async (file: string) => JSON.parse(await readFile(path.join(repo, file), 'utf8'));
const launcher = 'skills/device-mockups/scripts/bezelcraft.mjs';
const run = (file: string, args: string[], cwd: string, env = {}) =>
  new Promise<{ code: number; stdout: string }>((ok) => execFile(process.execPath, [file, ...args], { cwd, env: { ...process.env, ...env } }, (error, stdout) => ok({ code: error ? Number(error.code) || 1 : 0, stdout })));

test('all manifests name the same plugin and version, and their files exist', async () => {
  const [claude, codex, tool, claudeShop, codexShop] = await Promise.all(['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'packages/bezelcraft/package.json', '.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json'].map(json));
  for (const key of ['name', 'version', 'description', 'license', 'keywords']) assert.deepEqual(claude[key], codex[key], key);
  assert.equal(claude.version, tool.version);
  assert.match(await readFile(path.join(repo, 'skills/device-mockups/SKILL.md'), 'utf8'), new RegExp(`version: "${tool.version}"`));
  for (const shop of [claudeShop, codexShop]) assert.deepEqual([shop.name, shop.plugins.map((p: { name: string }) => p.name)], [claude.name, [claude.name]]);
  for (const file of [claude.icon, codex.skills, codex.interface.logo, codex.interface.composerIcon]) assert.ok(await stat(path.join(repo, file)), file);
});

test('the launcher runs the tool from another folder', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bezelcraft-plugin-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { version } = await json('packages/bezelcraft/package.json');
  assert.deepEqual(await run(path.join(repo, launcher), ['--version'], dir), { code: 0, stdout: `${version}\n` });
  const wrong = await run(path.join(repo, launcher), ['describe', 'no-such-device', '--json'], dir);
  assert.notEqual(wrong.code, 0, 'the exit status of the tool is passed on');
  assert.equal(JSON.parse(wrong.stdout).error.code, 'E_NOT_FOUND');
});

test('a copied skill explains the setup, and works with BEZELCRAFT_HOME', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bezelcraft-plugin-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const copy = path.join(dir, '.claude/skills/device-mockups');
  await mkdir(path.dirname(copy), { recursive: true });
  await cp(path.join(repo, 'skills/device-mockups'), copy, { recursive: true });
  const file = path.join(copy, 'scripts/bezelcraft.mjs');
  const missing = await run(file, ['--version', '--json'], dir, { BEZELCRAFT_HOME: '' });
  assert.equal(missing.code, 1);
  assert.equal(JSON.parse(missing.stdout).error.code, 'E_SETUP');
  assert.equal((await run(file, ['--version'], dir, { BEZELCRAFT_HOME: repo })).code, 0);
});
