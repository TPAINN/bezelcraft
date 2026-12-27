// Compiles the three packages to dist/ and gives the npm package its own copy of the catalogue.
import { execFile } from 'node:child_process';
import { copyFile, cp, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = promisify(execFile);
const pkg = (name, ...rest) => path.join(root, 'packages', name, ...rest);
const compile = async (name) => {
  await rm(pkg(name, 'dist'), { recursive: true, force: true });
  await run(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', pkg(name, 'tsconfig.build.json')], { cwd: root }).catch((e) => {
    throw new Error(`${name} did not compile:\n${e.stdout || e.message}`);
  });
};

await compile('bezelcraft'); // The other two compile against its types.
await Promise.all([compile('live'), compile('mcp')]);

const data = pkg('bezelcraft', 'data');
await rm(data, { recursive: true, force: true });
await Promise.all([
  cp(path.join(root, 'catalog'), path.join(data, 'catalog'), { recursive: true }),
  cp(path.join(root, 'schemas'), path.join(data, 'schemas'), { recursive: true }),
  cp(path.join(root, 'assets/devices'), path.join(data, 'assets/devices'), { recursive: true }),
  cp(path.join(root, 'assets/plates'), path.join(data, 'assets/plates'), { recursive: true }),
  ...['bezelcraft', 'live', 'mcp'].map((n) => copyFile(path.join(root, 'LICENSE'), pkg(n, 'LICENSE'))),
  copyFile(path.join(root, 'assets/LICENSE.md'), pkg('bezelcraft', 'ASSET-LICENSES.md')),
  copyFile(path.join(root, 'THIRD-PARTY-NOTICES.md'), pkg('bezelcraft', 'THIRD-PARTY-NOTICES.md')),
]);
let bytes = 0;
for (const f of await readdir(data, { recursive: true, withFileTypes: true })) if (f.isFile()) bytes += (await stat(path.join(f.parentPath, f.name))).size;
console.log(`Built 3 packages. Bundled catalogue: ${(bytes / 1048576).toFixed(1)} MB`);
