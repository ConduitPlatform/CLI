import { isDeepStrictEqual } from 'util';
import { printable } from './client';
import { isObject, Kind, KINDS, State } from './types';

export interface Entry {
  type: 'schema' | 'extension' | 'endpoint';
  name: string;
}

export interface Differences {
  toAdd: Entry[];
  changed: (Entry & { paths: string[] })[];
  onlyOnServer: Entry[];
}

const TYPES: Record<Kind, Entry['type']> = {
  schemas: 'schema',
  extensions: 'extension',
  endpoints: 'endpoint',
};
const SHOWN_PATHS = 5;

export function diffStates(local: State, server: State): Differences {
  const result: Differences = { toAdd: [], changed: [], onlyOnServer: [] };
  for (const kind of KINDS) {
    const type = TYPES[kind];
    for (const name of [...local[kind].keys()].sort()) {
      const remote = server[kind].get(name);
      if (!remote) {
        result.toAdd.push({ type, name });
        continue;
      }
      const paths = changedPaths(local[kind].get(name), remote);
      if (paths.length > 0) result.changed.push({ type, name, paths });
    }
    for (const name of [...server[kind].keys()].sort()) {
      if (!local[kind].has(name)) result.onlyOnServer.push({ type, name });
    }
  }
  return result;
}

/** The deepest paths that differ. A list with another length is reported as a whole. */
export function changedPaths(a: any, b: any, path = ''): string[] {
  // compared as JSON, as normalized objects have no prototype
  if (isDeepStrictEqual(plain(a), plain(b))) return [];
  let keys: (string | number)[];
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    keys = [...a.keys()];
  } else if (isObject(a) && isObject(b)) {
    keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  } else {
    return [path];
  }
  const inner = (key: string | number) => {
    if (typeof key === 'number') return `${path}[${key}]`;
    return path ? `${path}.${key}` : key;
  };
  return ([] as string[]).concat(
    ...keys.map(key => changedPaths((a as any)[key], (b as any)[key], inner(key))),
  );
}

function plain(value: unknown) {
  return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

export function hasDifferences(differences: Differences) {
  return Object.values(differences).some(entries => entries.length > 0);
}

export function formatDifferences(differences: Differences): string {
  if (!hasDifferences(differences)) return 'No differences.';
  const groups: [string, (Entry & { paths?: string[] })[]][] = [
    ['To add on the server', differences.toAdd],
    ['Changed', differences.changed],
    ['Only on the server', differences.onlyOnServer],
  ];
  return groups
    .filter(([, entries]) => entries.length > 0)
    .map(([title, entries]) => {
      const lines = entries.map(({ type, name, paths }) => {
        let line = `  ${type} ${name}`;
        if (paths) {
          line += `: ${paths.slice(0, SHOWN_PATHS).join(', ')}`;
          const more = paths.length - SHOWN_PATHS;
          if (more > 0) line += ` and ${more} more`;
        }
        return printable(line);
      });
      return [`${title} (${entries.length}):`, ...lines].join('\n');
    })
    .join('\n\n');
}
