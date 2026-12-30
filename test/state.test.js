const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test, beforeEach, afterEach } = require('node:test');
const { createClient, resolveConnection } = require('../dist/state/client');
const { isSafeName, readState, writeState } = require('../dist/state/files');
const { fetchState } = require('../dist/state/server');

const TOKEN = 'cdt_test-token_0123456789';
const SYSTEM_SCHEMAS = ['_DeclaredSchema', 'CustomEndpoints'];

let server;
let url;
let home;
let dir;
let db;
let requests;
let override;

const date = '2026-01-02T03:04:05.000Z';

function schema(name, extra = {}) {
  const { fields, modelOptions, ...rest } = extra;
  return {
    _id: `id-${name}`,
    name,
    fields: {
      title: { type: 'String', required: true },
      _id: { type: 'ObjectId', required: true, unique: true },
      createdAt: { type: 'Date', required: false },
      updatedAt: { type: 'Date', required: false },
      ...fields,
    },
    extensions: [],
    compiledFields: {},
    modelOptions: {
      timestamps: true,
      conduit: {
        cms: { enabled: true },
        permissions: { extendable: true, canCreate: true },
      },
      ...modelOptions,
    },
    ownerModule: 'database',
    collectionName: `cnd_${name}`,
    createdAt: date,
    updatedAt: date,
    ...rest,
  };
}

function extension(ownerModule, fields) {
  return { _id: `ext-${ownerModule}`, ownerModule, fields, createdAt: date };
}

function endpoint(name, extra = {}) {
  return {
    _id: `id-${name}`,
    name,
    operation: 0,
    selectedSchema: 'id-Post',
    selectedSchemaName: 'Post',
    returns: 'Post',
    enabled: true,
    authentication: false,
    paginated: true,
    sorted: false,
    inputs: [
      { name: 'b', type: 'String', location: 1 },
      { name: 'a', type: 'String', location: 1 },
    ],
    query: { AND: [{ schemaField: 'title', operation: 0 }] },
    assignments: [],
    createdAt: date,
    updatedAt: date,
    ...extra,
  };
}

function seed() {
  return {
    schemas: [
      schema('Post', {
        modelOptions: {
          indexes: [
            {
              name: 'cnd_idx_cnd_Post_title_asc',
              fields: ['title'],
              options: { name: 'cnd_idx_cnd_Post_title_asc' },
            },
          ],
        },
      }),
      schema('Draft', {
        modelOptions: { conduit: { cms: { enabled: false } } },
        extensions: [extension('database', { note: { type: 'String' } })],
      }),
      schema('User', {
        ownerModule: 'authentication',
        extensions: [
          extension('chat', { nickname: { type: 'String' } }),
          extension('database', { age: { type: 'Number' } }),
        ],
      }),
      schema('_DeclaredSchema'),
      schema('CustomEndpoints', { extensions: [] }),
    ],
    endpoints: [endpoint('listPosts')],
  };
}

/** The list routes of the admin API, with their default page size. */
function respond(req) {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  if (req.headers.authorization !== `Bearer ${TOKEN}`) {
    return [401, { name: 'UNAUTHENTICATED', status: 401, message: 'Invalid token' }];
  }
  const skip = Number(searchParams.get('skip') ?? 0);
  const limit = Number(searchParams.get('limit') ?? 25);
  const list = (key, rows) => {
    const sorted = [...rows].sort((a, b) => (a.name < b.name ? -1 : 1));
    return [200, { [key]: sorted.slice(skip, skip + limit), count: rows.length }];
  };
  if (pathname === '/database/schemas') {
    const rows = db.schemas.filter(s => !SYSTEM_SCHEMAS.includes(s.name));
    return list('schemas', rows);
  }
  if (pathname === '/database/schemas/extensions') {
    const rows = db.schemas.map(({ _id, name, extensions }) => ({
      _id,
      name,
      extensions,
    }));
    return list('schemasExtensions', rows);
  }
  if (pathname === '/database/customEndpoints') {
    return list('customEndpoints', db.endpoints);
  }
  return [404, { message: 'Not found' }];
}

beforeEach(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'conduit-state-'));
  dir = path.join(home, 'conduit');
  db = seed();
  requests = [];
  override = undefined;
  server = http.createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    const [status, body] = override?.(req) ?? respond(req);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(home, { recursive: true, force: true });
});

/** Runs the built CLI in the temporary folder, with a cached update check. */
function cli(args, env = {}) {
  const cache = path.join(home, 'cache', '@conduitplatform', 'cli');
  const { version } = require('../package.json');
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(
    path.join(cache, 'latest-gh-version-cache'),
    JSON.stringify({ version: `v${version}`, timestamp: new Date() }),
  );
  const options = {
    cwd: home,
    env: {
      PATH: process.env.PATH,
      HOME: home,
      XDG_CACHE_HOME: path.join(home, 'cache'),
      CONDUIT_URL: url,
      CONDUIT_TOKEN: TOKEN,
      ...env,
    },
  };
  const bin = path.join(__dirname, '..', 'bin', 'run');
  return new Promise(resolve => {
    execFile(process.execPath, [bin, ...args], options, (error, stdout, stderr) =>
      resolve({ code: error ? error.code : 0, stdout, stderr }),
    );
  });
}

const read = file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const client = () => createClient({ url, token: TOKEN });
const pull = async () => writeState(dir, await fetchState(client()));

function snapshot(folder = dir) {
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .flatMap(entry => {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) return snapshot(file);
      return [[path.relative(dir, file), fs.readFileSync(file, 'utf8')]];
    })
    .sort();
}

test('pull writes what the app defines, without ids, dates and derived values', async () => {
  const result = await cli(['state', 'pull']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(
    snapshot().map(([file]) => file),
    [
      'endpoints/listPosts.json',
      'extensions/Draft.json',
      'extensions/User.json',
      'schemas/Draft.json',
      'schemas/Post.json',
    ],
  );
  const post = read('schemas/Post.json');
  assert.deepEqual(Object.keys(post), ['fields', 'modelOptions', 'name']);
  assert.deepEqual(Object.keys(post.fields), ['title']);
  assert.deepEqual(post.modelOptions.indexes, [{ fields: ['title'] }]);
  assert.deepEqual(read('extensions/User.json'), {
    fields: { age: { type: 'Number' } },
    schemaName: 'User',
  });
  const listPosts = read('endpoints/listPosts.json');
  assert.deepEqual(Object.keys(listPosts), [
    'authentication',
    'inputs',
    'name',
    'operation',
    'paginated',
    'query',
    'selectedSchemaName',
    'sorted',
  ]);
  assert.deepEqual(
    listPosts.inputs.map(input => input.name),
    ['b', 'a'],
  );
  assert.ok(snapshot().every(([, content]) => content.endsWith('}\n')));
  assert.ok(requests.every(request => request.startsWith('GET ')));
  assert.ok(!(result.stdout + JSON.stringify(snapshot())).includes(TOKEN));
});

test('keeps the fields and collection of imported and untimed schemas', async () => {
  // an introspected schema, as the server stores it once it is finalized
  const introspected = {
    noSync: true,
    permissions: {
      extendable: false,
      canCreate: false,
      canModify: 'Nothing',
      canDelete: false,
    },
    cms: { enabled: false },
    authorization: { enabled: false },
  };
  db.schemas = [
    schema('imp_old', {
      collectionName: 'old',
      modelOptions: { conduit: introspected },
    }),
    schema('Flagged', {
      collectionName: 'flagged',
      modelOptions: { conduit: { imported: true } },
    }),
    schema('Log', { modelOptions: { timestamps: false } }),
  ];
  db.endpoints = [];
  await pull();
  assert.equal(read('schemas/imp_old.json').collectionName, 'old');
  assert.equal(read('schemas/Flagged.json').collectionName, 'flagged');
  assert.equal(read('schemas/Log.json').collectionName, undefined);
  assert.ok(read('schemas/Log.json').fields.createdAt);
});

test('two pulls give identical files, whatever the server orders or renews', async () => {
  await pull();
  const first = snapshot();
  const reversed = value => {
    if (Array.isArray(value)) return value.map(reversed);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, item]) => [
          key,
          ['_id', 'updatedAt'].includes(key) && typeof item === 'string'
            ? `new-${item}`
            : reversed(item),
        ]),
    );
  };
  db = reversed(db);
  // arrays were not reversed, so meaningful order is untouched
  const result = await pull();
  assert.deepEqual(snapshot(), first);
  assert.equal(result.written, 0);
});

test('reads all pages of all lists', async () => {
  for (let i = 0; i < 230; i++) {
    const name = `S${String(i).padStart(3, '0')}`;
    const extensions = [extension('database', { x: { type: 'String' } })];
    db.schemas.push(schema(name, { extensions }));
    db.endpoints.push(endpoint(`e${name}`));
  }
  const state = await fetchState(client());
  assert.equal(state.schemas.size, 232);
  assert.equal(state.extensions.size, 232);
  assert.equal(state.endpoints.size, 231);
});

test('writes nothing when a later request fails', async () => {
  await pull();
  const before = snapshot();
  db.schemas.push(schema('New'));
  override = req =>
    req.url.includes('customEndpoints') ? [500, { message: 'boom' }] : undefined;
  const result = await cli(['state', 'pull']);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /500 boom/);
  assert.deepEqual(snapshot(), before);

  fs.rmSync(dir, { recursive: true });
  assert.equal((await cli(['state', 'pull'])).code, 2);
  assert.ok(!fs.existsSync(dir));
});

test('keeps and lists the files of objects the server does not have', async () => {
  await pull();
  db.endpoints = [];
  const result = await cli(['state', 'pull']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Not on the server \(kept\):\n.*listPosts\.json/);
  assert.ok(fs.existsSync(path.join(dir, 'endpoints', 'listPosts.json')));
});

test('writes nothing for names that are not safe file names', async () => {
  for (const name of ['../x', 'a/b', 'a\\b', '..', '.x', 'CON', 'nul.txt', 'a.', '']) {
    assert.equal(isSafeName(name), false, name);
  }
  for (const name of ['Post', 'list posts', 'v1.list', 'console']) {
    assert.equal(isSafeName(name), true, name);
  }
  db.endpoints.push(endpoint('../../escaped'));
  await assert.rejects(pull(), /cannot be a file name/);
  assert.ok(!fs.existsSync(dir));
  assert.ok(!fs.existsSync(path.join(home, 'escaped.json')));

  db.endpoints = [endpoint('posts'), endpoint('Posts')];
  await assert.rejects(pull(), /differ only by letter case/);
  assert.ok(!fs.existsSync(dir));

  db.endpoints = [endpoint('posts')];
  await pull();
  db.endpoints = [endpoint('Posts')];
  await assert.rejects(pull(), /differs only by letter case/);
});

test('does not write through links', async () => {
  const outside = path.join(home, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'file'), 'kept');
  fs.mkdirSync(path.join(dir, 'schemas'), { recursive: true });
  fs.symlinkSync(path.join(outside, 'file'), path.join(dir, 'schemas', 'Post.json'));
  await pull();
  assert.equal(fs.readFileSync(path.join(outside, 'file'), 'utf8'), 'kept');
  assert.ok(fs.lstatSync(path.join(dir, 'schemas', 'Post.json')).isFile());

  fs.rmSync(path.join(dir, 'endpoints'), { recursive: true });
  fs.symlinkSync(outside, path.join(dir, 'endpoints'));
  await assert.rejects(pull(), /links are not followed/);
  assert.deepEqual(fs.readdirSync(outside), ['file']);
});

test('diff groups the differences and exits with 1 only if asked', async () => {
  await pull();
  let result = await cli(['state', 'diff', '--exit-code']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, 'No differences.\n');

  // key order and ids in a hand written file are not differences
  const post = read('schemas/Post.json');
  const file = path.join(dir, 'schemas', 'Post.json');
  fs.writeFileSync(file, JSON.stringify({ _id: 'x', ...post }));
  assert.equal((await cli(['state', 'diff', '--exit-code'])).code, 0);

  post.fields.title.required = false;
  post.fields.body = { type: 'String' };
  fs.writeFileSync(file, JSON.stringify(post));
  fs.rmSync(path.join(dir, 'extensions', 'User.json'));
  db.endpoints = [];
  const before = snapshot();

  result = await cli(['state', 'diff']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    result.stdout,
    [
      'To add on the server (1):',
      '  endpoint listPosts',
      '',
      'Changed (1):',
      '  schema Post: fields.body, fields.title.required',
      '',
      'Only on the server (1):',
      '  extension User',
      '',
    ].join('\n'),
  );

  result = await cli(['state', 'diff', '--json', '--exit-code']);
  assert.equal(result.code, 1, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    toAdd: [{ type: 'endpoint', name: 'listPosts' }],
    changed: [
      {
        type: 'schema',
        name: 'Post',
        paths: ['fields.body', 'fields.title.required'],
      },
    ],
    onlyOnServer: [{ type: 'extension', name: 'User' }],
  });
  assert.deepEqual(snapshot(), before);
  assert.ok(requests.every(request => request.startsWith('GET ')));
});

test('diff errors exit with 2', async () => {
  const fails = async (pattern, env, args = []) => {
    const result = await cli(['state', 'diff', '--exit-code', ...args], env);
    assert.equal(result.code, 2, result.stderr + result.stdout);
    // oclif wraps long messages
    assert.match(result.stderr.replace(/\s*›\s*/g, ' '), pattern);
    assert.ok(!(result.stdout + result.stderr).includes('secret'));
  };
  await fails(/does not exist/);
  await pull();
  await fails(/did not accept the token/, { CONDUIT_TOKEN: 'cdt_secret' });
  await fails(/not an admin API token/, { CONDUIT_TOKEN: 'secret' });
  await fails(/Set CONDUIT_TOKEN/, { CONDUIT_TOKEN: '' });
  await fails(/Set --url or CONDUIT_URL/, { CONDUIT_URL: '' });
  await fails(/Unexpected argument.*cdt_\*\*\*/, {}, ['--token', 'cdt_secret']);
  await fails(/Could not reach/, {}, ['--url', 'http://127.0.0.1:1']);

  override = () => [403, { message: 'Password change required' }];
  await fails(/not allowed/);
  override = () => [404, '<html></html>'];
  await fails(/does not have the route/);
  override = () => [200, '<html></html>'];
  await fails(/does not have the route/);
  override = () => [200, { result: 'something else' }];
  await fails(/Unexpected response/);

  override = undefined;
  fs.writeFileSync(path.join(dir, 'schemas', 'Post.json'), '{');
  await fails(/Could not read .*Post\.json/);
});

test('masks tokens in errors raised before a command runs', async () => {
  const cases = [
    [['cdt_secretvalue'], 'command cdt_*** not found'],
    [['state', 'cdt_secretvalue'], 'command state:cdt_*** not found'],
    [['state', 'pull', 'cdt_secretvalue'], 'command state:pull:cdt_*** not found'],
    [['help', 'cdt_secretvalue'], 'Command cdt_*** not found.'],
    [['state', 'cdt_secretvalue', '--help'], 'Command state:cdt_*** not found.'],
    [['state', 'nope'], 'command state:nope not found'],
  ];
  for (const [args, message] of cases) {
    const result = await cli(args);
    assert.equal(result.code, 2, result.stderr);
    assert.ok(result.stderr.includes(message), result.stderr);
    assert.ok(!(result.stdout + result.stderr).includes('secretvalue'));
  }
});

test('warns about plain http to other hosts only', () => {
  const env = { CONDUIT_TOKEN: TOKEN };
  const insecure = address => resolveConnection(address, env).insecure;
  assert.equal(insecure('http://localhost:3030'), false);
  assert.equal(insecure('http://127.0.0.1:3030'), false);
  assert.equal(insecure('http://[::1]:3030'), false);
  assert.equal(insecure('https://admin.example.com'), false);
  assert.equal(insecure('http://admin.example.com'), true);
  assert.equal(insecure('http://127.0.0.1.example.com'), true);
  assert.throws(() => resolveConnection('http://user:pw@localhost', env), /credentials/);
  const fromEnv = resolveConnection(undefined, { ...env, CONDUIT_URL: 'http://a/api/' });
  assert.equal(fromEnv.url, 'http://a/api');
});

test('reads the files that it writes', async () => {
  const state = await fetchState(client());
  writeState(dir, state);
  const fromFiles = readState(dir);
  for (const kind of ['schemas', 'extensions', 'endpoints']) {
    assert.ok(state[kind].size > 0);
    assert.deepEqual(fromFiles[kind], state[kind]);
  }
});

test('reports an endpoint that is off on one server only', async () => {
  await pull();
  db.endpoints = [endpoint('listPosts', { enabled: false })];
  const result = await cli(['state', 'diff', '--exit-code']);
  assert.equal(result.code, 1, result.stderr);
  assert.match(result.stdout, /endpoint listPosts: enabled\n/);
  await pull();
  assert.equal(read('endpoints/listPosts.json').enabled, false);
});

test('ignores the index type that PostgreSQL adds', async () => {
  const index = options => ({ fields: ['title'], types: [1], ...options });
  const post = options => [
    schema('Post', { modelOptions: { indexes: [index(options)] } }),
  ];
  db.schemas = post({ options: { using: 'BTREE' } });
  await pull();
  db.schemas = post();
  let result = await cli(['state', 'diff', '--exit-code']);
  assert.equal(result.code, 0, result.stdout + result.stderr);

  db.schemas = post({ options: { using: 'HASH' } });
  result = await cli(['state', 'diff', '--exit-code']);
  assert.equal(result.code, 1, result.stderr);
  assert.match(result.stdout, /schema Post: modelOptions\.indexes/);
});
