import { Get } from './client';
import { normalize } from './normalize';
import { emptyState, JsonObject, State } from './types';

const PAGE_SIZE = 100;

/*
 * The state of the app is what the admin API (and not a module) defines:
 * - schemas owned by 'database', with CMS on or off. Those of other owners are declared
 *   by the code of their module, and system schemas are not listed by the server.
 * - the 'database' extension of any schema. Extensions of modules come from their code.
 * - all custom endpoints.
 * GET /database/schemas/export is not used, as with older versions of Conduit it leaves
 * out schemas with CMS off and extensions of CMS schemas.
 */
export async function fetchState(get: Get): Promise<State> {
  const state = emptyState();

  const schemas = await listAll(get, '/database/schemas', 'schemas');
  for (const schema of schemas) {
    if (schema.ownerModule !== 'database') continue;
    state.schemas.set(schema.name, normalize('schemas', schema));
  }

  const route = '/database/schemas/extensions';
  for (const { name, extensions } of await listAll(get, route, 'schemasExtensions')) {
    const own = extensions?.find((e: JsonObject) => e.ownerModule === 'database');
    if (!own || Object.keys(own.fields ?? {}).length === 0) continue;
    const extension = { schemaName: name, fields: own.fields };
    state.extensions.set(name, normalize('extensions', extension));
  }

  const endpoints = await listAll(get, '/database/customEndpoints', 'customEndpoints');
  for (const endpoint of endpoints) {
    state.endpoints.set(endpoint.name, normalize('endpoints', endpoint));
  }
  return state;
}

/** Reads every page. Fails if the list changed in between, as items could be missed. */
async function listAll(get: Get, route: string, key: string): Promise<JsonObject[]> {
  const items: JsonObject[] = [];
  let count: number;
  do {
    const data = await get(route, { skip: items.length, limit: PAGE_SIZE, sort: 'name' });
    if (!Array.isArray(data?.[key]) || typeof data.count !== 'number') {
      throw new Error(
        `Unexpected response of GET ${route}. Is this a Conduit admin API?`,
      );
    }
    count = data.count;
    items.push(...data[key]);
    if (data[key].length === 0) break;
  } while (items.length < count);
  if (items.length !== count || new Set(items.map(item => item.name)).size !== count) {
    throw new Error(`The list of GET ${route} changed while it was read. Try again.`);
  }
  return items;
}
