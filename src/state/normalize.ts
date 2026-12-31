import { isObject, Json, JsonObject, Kind } from './types';

// Names that the server generates from the collection name, which can differ per database
const GENERATED_INDEX_NAME = /^cnd_u?idx_/;

/*
 * Server objects and files go through the same functions, so that ids, dates and key
 * order in a hand written file are not reported as differences.
 */
export function normalize(kind: Kind, raw: unknown): JsonObject {
  const object = asObject(raw, kind);
  if (kind === 'schemas') return normalizeSchema(object);
  if (kind === 'extensions') {
    return sortKeys({
      schemaName: asName(object.schemaName, kind),
      fields: asObject(object.fields, kind),
    });
  }
  return normalizeEndpoint(object);
}

export function nameOf(kind: Kind, object: JsonObject): string {
  return kind === 'extensions' ? object.schemaName : object.name;
}

export function serialize(object: JsonObject) {
  return JSON.stringify(object, null, 2) + '\n';
}

/** Sorts the keys of all objects. Arrays keep their order. */
export function sortKeys(value: any): any {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isObject(value)) return value;
  // without a prototype, a field named '__proto__' stays a field
  const sorted: JsonObject = Object.create(null);
  for (const key of Object.keys(value).sort()) sorted[key] = sortKeys(value[key]);
  return sorted;
}

function normalizeSchema(schema: JsonObject) {
  const modelOptions = { ...asObject(schema.modelOptions, 'schemas') };
  const fields = { ...asObject(schema.fields, 'schemas') };
  // schemas of existing collections: the server marks introspected ones with noSync
  const { imported, noSync } = modelOptions.conduit ?? {};
  // added to the fields by the server
  delete fields._id;
  if (modelOptions.timestamps !== false) {
    delete fields.createdAt;
    delete fields.updatedAt;
  }
  setList(modelOptions, 'indexes', stripIndex);
  // the state of a vector index is that of one database
  setList(modelOptions, 'vectorIndexes', ({ status, queryable, ...index }) => index);
  return sortKeys({
    name: asName(schema.name, 'schemas'),
    fields,
    modelOptions,
    // derived from the name, unless the schema reads a collection that already existed
    ...((imported || noSync) && { collectionName: schema.collectionName }),
  });
}

/** The order of indexes has no meaning, so they are sorted by their content. */
function setList(
  options: JsonObject,
  key: string,
  strip: (item: JsonObject) => JsonObject,
) {
  const list: Json[] = (options[key] ?? []).map((item: JsonObject) =>
    sortKeys(strip(item)),
  );
  const text = (item: Json) => JSON.stringify(item);
  if (list.length === 0) delete options[key];
  else options[key] = list.sort((a, b) => (text(a) < text(b) ? -1 : 1));
}

function stripIndex(index: JsonObject) {
  const stripped = { ...index };
  const options = { ...stripped.options };
  if (GENERATED_INDEX_NAME.test(stripped.name)) delete stripped.name;
  if (GENERATED_INDEX_NAME.test(options.name)) delete options.name;
  // the default that the server adds on PostgreSQL to an index with types
  if (options.using === 'BTREE') delete options.using;
  if (Object.keys(options).length === 0) delete stripped.options;
  else stripped.options = options;
  return stripped;
}

// 'selectedSchema' (an id) and 'returns' follow from the schema. 'enabled' does not always:
// switching CMS off through a schema update leaves the endpoints on
function normalizeEndpoint(endpoint: JsonObject) {
  const { operation, endpointDescription, query, inputs, assignments } = endpoint;
  return sortKeys({
    name: asName(endpoint.name, 'endpoints'),
    operation,
    selectedSchemaName: endpoint.selectedSchemaName,
    ...(endpointDescription && { endpointDescription }),
    authentication: !!endpoint.authentication,
    paginated: !!endpoint.paginated,
    sorted: !!endpoint.sorted,
    ...(endpoint.enabled === false && { enabled: false }),
    ...(query && { query }),
    ...(inputs?.length && { inputs }),
    ...(assignments?.length && { assignments }),
  });
}

function asObject(value: unknown, kind: Kind) {
  if (!isObject(value)) throw new Error(`Unexpected data in ${kind}: not an object.`);
  return value;
}

function asName(value: unknown, kind: Kind) {
  if (typeof value !== 'string') throw new Error(`Unexpected data in ${kind}: no name.`);
  return value;
}
