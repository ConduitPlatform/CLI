import * as fs from 'fs';
import * as path from 'path';
import { printable } from './client';
import { nameOf, normalize, serialize } from './normalize';
import { emptyState, Kind, KINDS, State } from './types';

const DEVICE_NAMES =
  /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\..*)?$/i;

/** Whether '<name>.json' is a plain file in its folder on Linux, macOS and Windows. */
export function isSafeName(name: string) {
  return (
    name.length > 0 &&
    Buffer.byteLength(name) <= 200 &&
    !name.startsWith('.') &&
    !/[\\/<>:"|?*\x00-\x1f\x7f]/.test(name) &&
    !/[. ]$/.test(name) &&
    !DEVICE_NAMES.test(name)
  );
}

// how case-insensitive file systems compare names
const fold = (name: string) => name.normalize('NFC').toLowerCase();

/** The '.json' files of one kind, without the extension. Hidden files are not ours. */
function listNames(dir: string, kind: Kind): string[] {
  const folder = path.join(dir, kind);
  if (!fs.existsSync(folder)) return [];
  return fs
    .readdirSync(folder)
    .filter(file => file.endsWith('.json') && !file.startsWith('.'))
    .map(file => file.slice(0, -'.json'.length))
    .sort();
}

export function readState(dir: string): State {
  if (!fs.existsSync(dir)) {
    throw new Error(`${dir} does not exist. Run 'conduit state pull' first.`);
  }
  const state = emptyState();
  for (const kind of KINDS) {
    for (const name of listNames(dir, kind)) {
      const file = path.join(dir, kind, `${name}.json`);
      let object;
      try {
        object = normalize(kind, JSON.parse(fs.readFileSync(file, 'utf8')));
      } catch (e) {
        throw new Error(`Could not read ${file}: ${(e as Error).message}`);
      }
      if (nameOf(kind, object) !== name) {
        throw new Error(`The name in ${file} does not match the name of the file.`);
      }
      state[kind].set(name, object);
    }
  }
  return state;
}

/** Refuses what cannot be written safely, before anything is. */
function assertWritable(dir: string, state: State) {
  for (const kind of KINDS) {
    const folder = path.join(dir, kind);
    const stats = fs.existsSync(folder) ? fs.lstatSync(folder) : undefined;
    if (stats && !stats.isDirectory()) {
      throw new Error(`${folder} is not a directory (links are not followed).`);
    }
    const existing = new Map(listNames(dir, kind).map(name => [fold(name), name]));
    const seen = new Map<string, string>();
    for (const name of state[kind].keys()) {
      if (!isSafeName(name)) {
        throw new Error(
          `The server has ${kind} named '${printable(
            name,
          )}', which cannot be a file name.`,
        );
      }
      const other = seen.get(fold(name));
      if (other !== undefined) {
        throw new Error(
          `The server has ${kind} named '${other}' and '${name}', ` +
            'which differ only by letter case.',
        );
      }
      seen.set(fold(name), name);
      const file = existing.get(fold(name));
      if (file !== undefined && file !== name) {
        throw new Error(
          `${path.join(folder, file)}.json differs only by letter case from '${name}' ` +
            'on the server. Rename or delete the file.',
        );
      }
    }
  }
}

/**
 * Writes the objects of the server. Everything is first written to temporary files, which
 * replace the targets only once all of them exist. Files of objects that the server does
 * not have are kept and returned.
 */
export function writeState(dir: string, state: State) {
  assertWritable(dir, state);
  const pending: { temporary: string; target: string }[] = [];
  const missing: string[] = [];
  let unchanged = 0;
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const kind of KINDS) {
      const folder = path.join(dir, kind);
      if (state[kind].size > 0) fs.mkdirSync(folder, { recursive: true });
      for (const name of listNames(dir, kind)) {
        if (!state[kind].has(name)) missing.push(path.join(folder, `${name}.json`));
      }
      for (const [name, object] of state[kind]) {
        const target = path.join(folder, `${name}.json`);
        const content = serialize(object);
        const stats = lstat(target);
        if (stats?.isDirectory()) throw new Error(`${target} is a directory.`);
        if (stats?.isFile() && fs.readFileSync(target, 'utf8') === content) {
          unchanged++;
          continue;
        }
        const temporary = path.join(folder, `.${process.pid}-${pending.length}.tmp`);
        fs.writeFileSync(temporary, content, { flag: 'wx' });
        pending.push({ temporary, target });
      }
    }
    // a link at a target is replaced, not followed
    for (const { temporary, target } of pending) fs.renameSync(temporary, target);
  } finally {
    for (const { temporary } of pending) {
      if (lstat(temporary)) fs.unlinkSync(temporary);
    }
  }
  return { written: pending.length, unchanged, missing };
}

function lstat(file: string) {
  try {
    return fs.lstatSync(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
}
