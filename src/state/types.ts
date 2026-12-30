export const KINDS = ['schemas', 'extensions', 'endpoints'] as const;
export type Kind = typeof KINDS[number];

export type Json = null | boolean | number | string | Json[] | JsonObject;
export type JsonObject = { [key: string]: any };

/** The normalized objects of each kind by name, from the server or from the files. */
export type State = Record<Kind, Map<string, JsonObject>>;

export function emptyState(): State {
  return { schemas: new Map(), extensions: new Map(), endpoints: new Map() };
}

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
