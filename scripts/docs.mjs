/**
 * Writes the command reference from the CLI's own help text, so the two cannot
 * disagree. Run with --check in CI.
 */
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = promisify(execFile);
const help = async (...args) => (await run(process.execPath, ['--conditions=bezelcraft-source', '--no-warnings', path.join(root, 'packages/bezelcraft/src/cli/main.ts'), ...args])).stdout.trimEnd();
const overview = await help('--help');
const names = [...overview.matchAll(/^  ([a-z]+)  /gm)].map((m) => m[1]);
const pages = await Promise.all(names.map((n) => help(n, '--help')));
const fence = '```';
const body = `# Commands

Generated from \`bezelcraft <command> --help\`. Every command also takes \`--json\`, \`--root <dir>\` and \`--help\`.

${names.map((n, i) => `## ${n}\n\n${fence}text\n${pages[i]}\n${fence}`).join('\n\n')}

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Done |
| 1 | Unexpected error (\`E_INTERNAL\`) |
| 2 | Wrong usage (\`E_USAGE\`) |
| 3 | A file does not match its schema (\`E_SCHEMA\`) |
| 4 | Device, preset or file not found (\`E_NOT_FOUND\`) |
| 5 | Path outside the project (\`E_PATH_SCOPE\`) |
| 6 | Output exists (\`E_EXISTS\`) |
| 7 | Unreadable or unsuitable input (\`E_INPUT\`) |
| 8 | Too large (\`E_LIMIT\`) |
| 9 | Checksum mismatch (\`E_INTEGRITY\`) |
| 10 | Network problem or refused site (\`E_NETWORK\`) |
| 11 | Not supported by this preset or device (\`E_UNSUPPORTED\`) |
| 12 | Optional package or browser missing (\`E_MISSING_OPTIONAL\`) |
| 13 | Validation failed (\`E_VALIDATION\`) |
| 130 | Cancelled (\`E_CANCELLED\`) |
`;
const front = '---\ntitle: Commands\ndescription: Every command, option and exit status.\norder: 4\n---\n\n';
const targets = { 'skills/bezelcraft/references/commands.md': body, 'docs/commands.md': front + body };
const check = process.argv.includes('--check');
for (const [rel, text] of Object.entries(targets)) {
  const file = path.join(root, rel);
  if (!check) await writeFile(file, text);
  else if ((await readFile(file, 'utf8').catch(() => '')) !== text) {
    console.error(`${rel} is stale. Run: npm run docs`);
    process.exitCode = 1;
  }
}
console.log(`${names.length} commands documented`);
