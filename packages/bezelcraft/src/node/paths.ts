import { lstat, mkdir, open, realpath, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { BezelError } from '../core/errors.ts';

/**
 * All reads and writes are limited to one project folder. Checks run twice: on
 * the text of the path, before the disk is touched (so a UNC path never opens a
 * network connection), and on the real location, so a symlink cannot leave it.
 */
const inside = (root: string, target: string) => {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

function lexical(root: string, p: string, what: string): string {
  if (p.includes('\0')) throw new BezelError('E_PATH_SCOPE', `${what} contains a null byte`);
  const target = path.resolve(root, p);
  if (!inside(path.resolve(root), target)) {
    throw new BezelError('E_PATH_SCOPE', `${what} "${path.relative(root, target)}" is outside the project folder "${path.basename(path.resolve(root))}"`, { hint: 'Run from the project folder, or pass --root <folder> to widen the scope.' });
  }
  return target;
}

export async function resolveInput(root: string, p: string, what = 'Input'): Promise<string> {
  const real = await locate(root, p, what);
  if (!(await stat(real)).isFile()) throw new BezelError('E_INPUT', `${what} is not a file: ${shown(root, p)}`);
  return real;
}

export async function resolveFolder(root: string, p: string, what = 'Folder'): Promise<string> {
  const real = await locate(root, p, what);
  if (!(await stat(real)).isDirectory()) throw new BezelError('E_INPUT', `${what} is not a folder: ${shown(root, p)}`);
  return real;
}

async function locate(root: string, p: string, what: string): Promise<string> {
  const target = lexical(root, p, what);
  let real: string;
  try {
    real = await realpath(target);
  } catch {
    throw new BezelError('E_NOT_FOUND', `${what} not found: ${shown(root, p)}`);
  }
  if (!inside(await realpath(root), real)) throw new BezelError('E_PATH_SCOPE', `${what} "${shown(root, p)}" is a link that leaves the project folder`);
  return real;
}

export async function resolveOutput(root: string, p: string, overwrite: boolean): Promise<string> {
  const target = lexical(root, p, 'Output');
  // Check the nearest folder that already exists, so a linked parent cannot escape.
  let parent = path.dirname(target);
  for (;;) {
    try {
      if (!inside(await realpath(root), await realpath(parent))) throw new BezelError('E_PATH_SCOPE', `Output "${shown(root, p)}" goes through a link that leaves the project folder`);
      break;
    } catch (error) {
      if (error instanceof BezelError) throw error;
      const up = path.dirname(parent);
      if (up === parent) throw new BezelError('E_PATH_SCOPE', `Output folder cannot be resolved: ${shown(root, p)}`);
      parent = up;
    }
  }
  const existing = await lstat(target).catch(() => undefined);
  if (existing?.isSymbolicLink()) throw new BezelError('E_PATH_SCOPE', `Output "${shown(root, p)}" is a symbolic link; refusing to write through it`);
  if (existing?.isDirectory()) throw new BezelError('E_USAGE', `Output "${shown(root, p)}" is a folder; give a file name`);
  if (existing && !overwrite) throw new BezelError('E_EXISTS', `${shown(root, p)} already exists`, { hint: 'Pass --overwrite to replace it, or choose another name.' });
  return target;
}

/** Write beside the target, then move into place, so a crash never leaves half a file. */
export async function writeOutput(target: string, data: Uint8Array | string, overwrite: boolean): Promise<void> {
  await mkdir(path.dirname(target), { recursive: true });
  if (!overwrite) {
    // `wx` keeps the no-overwrite promise even if the file appeared since the check.
    try {
      const handle = await open(target, 'wx');
      try {
        await handle.writeFile(data);
      } finally {
        await handle.close();
      }
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new BezelError('E_EXISTS', `${path.basename(target)} already exists`, { hint: 'Pass --overwrite to replace it.' });
      throw error;
    }
  }
  const temp = `${target}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    const handle = await open(temp, 'wx');
    try {
      await handle.writeFile(data);
    } finally {
      await handle.close();
    }
    await rename(temp, target);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}

/** For messages: callers may pass absolute paths, but answers never reveal where the project is. */
const shown = (root: string, p: string) => display(path.resolve(root), path.resolve(root, p));

/** Show paths relative to the project with forward slashes, never as machine paths. */
export function display(root: string, target: string): string {
  const rel = path.relative(root, target);
  return (inside(root, target) ? rel : path.basename(target)).split(path.sep).join('/');
}
