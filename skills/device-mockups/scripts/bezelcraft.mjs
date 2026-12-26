#!/usr/bin/env node
/**
 * Runs the Bezelcraft tool from wherever it is, with the arguments as given:
 *   1. the project the user is in, when it has the `bezelcraft` package,
 *   2. the plugin or clone this skill belongs to,
 *   3. the clone named by BEZELCRAFT_HOME.
 * It installs nothing. When the tool is missing it says what to run, and stops.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const json = args.includes('--json');
const stop = (code, message, hint) => {
  if (json) console.log(JSON.stringify({ ok: false, error: { code, message, hint } }));
  else console.error(`${message}\n${hint}`);
  process.exit(1);
};

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) stop('E_NODE', `Bezelcraft needs Node.js 22.18 or newer. This is ${process.versions.node}.`, 'Install a newer Node.js, then try again.');

/** The built package in the nearest node_modules of the user's project. */
function installed() {
  for (let dir = process.cwd(); ; dir = path.dirname(dir)) {
    const main = path.join(dir, 'node_modules/bezelcraft/dist/cli/main.js');
    if (existsSync(main)) return [main];
    if (dir === path.dirname(dir)) return undefined;
  }
}

/** A clone runs from its sources, so it needs its dependencies but no build. */
function clone(root) {
  const main = path.join(root, 'packages/bezelcraft/src/cli/main.ts');
  if (!existsSync(main)) return undefined;
  const need = Object.keys(JSON.parse(readFileSync(path.join(root, 'packages/bezelcraft/package.json'), 'utf8')).dependencies);
  const find = createRequire(main);
  const ready = need.every((name) => (find.resolve.paths(name) ?? []).some((dir) => existsSync(path.join(dir, name, 'package.json'))));
  return { root, ready, run: ['--conditions=bezelcraft-source', '--no-warnings', main] };
}

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const clones = [here, process.env.BEZELCRAFT_HOME].filter(Boolean).map((dir) => clone(path.resolve(dir))).filter(Boolean);
const command = installed() ?? clones.find((c) => c.ready)?.run;
if (!command) {
  const home = clones[0]?.root;
  stop(
    'E_SETUP',
    'Bezelcraft is not set up yet.',
    home
      ? `Ask the user, then run this once. It downloads the dependencies into the Bezelcraft folder and changes nothing else: npm ci --omit=dev --prefix "${home}" --workspace bezelcraft --workspace bezelcraft-live`
      : 'Ask the user for a clone of the Bezelcraft repository, run "npm ci" in it, and set BEZELCRAFT_HOME to its folder.',
  );
}
const run = spawnSync(process.execPath, [...command, ...args], { stdio: 'inherit' });
if (run.error) stop('E_START', run.error.message, 'Check that Node.js can start programs here.');
process.exit(run.status ?? 1);
