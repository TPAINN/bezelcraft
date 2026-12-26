import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// Cached files stay open on Windows and would block the cleanup below.
sharp.cache(false);

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Removes the thing when its test ends. `await using` would do this, but Node.js 22 cannot read it. */
export async function cleaned<T extends AsyncDisposable>(t: TestContext, thing: Promise<T>): Promise<T> {
  const made = await thing;
  t.after(() => made[Symbol.asyncDispose]());
  return made;
}

/** A throwaway project folder that can remove itself. */
export async function project(): Promise<{ dir: string; [Symbol.asyncDispose](): Promise<void> }> {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'bezelcraft-test-')));
  return { dir, [Symbol.asyncDispose]: () => rm(dir, { recursive: true, force: true, maxRetries: 5 }) };
}

export const QUADRANTS = { tl: [226, 40, 40], tr: [30, 160, 70], br: [40, 80, 220], bl: [240, 200, 30] } as const;

/** Four flat colours, one per quadrant, so a flip, rotation or offset is unmistakable. */
export async function quadrants(file: string, width: number, height: number): Promise<string> {
  const [w, h] = [width / 2, height / 2];
  const rect = (x: number, y: number, c: readonly number[]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="rgb(${c.join(',')})" shape-rendering="crispEdges"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rect(0, 0, QUADRANTS.tl)}${rect(w, 0, QUADRANTS.tr)}${rect(w, h, QUADRANTS.br)}${rect(0, h, QUADRANTS.bl)}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
  return file;
}

export interface Raster {
  width: number;
  height: number;
  at(x: number, y: number): [number, number, number, number];
}
export async function raster(file: string): Promise<Raster> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    at: (x, y) => {
      const i = (Math.round(y) * info.width + Math.round(x)) * 4;
      return [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
    },
  };
}
export const distance = (a: readonly number[], b: readonly number[]) => Math.max(...[0, 1, 2].map((i) => Math.abs(a[i]! - b[i]!)));

export interface Run {
  code: number;
  stdout: string;
  stderr: string;
}
/** Runs the CLI from source as its own process, the way a script would. */
export function cli(args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): Promise<Run> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['--conditions=bezelcraft-source', '--no-warnings', path.join(repo, 'packages/bezelcraft/src/cli/main.ts'), ...args], { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let [stdout, stderr] = ['', ''];
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('error', reject);
    p.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}
