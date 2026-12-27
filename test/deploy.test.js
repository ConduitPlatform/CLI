const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, beforeEach, afterEach, mock } = require('node:test');
const axios = require('axios');
const { CliUx } = require('@oclif/core');
const { Docker } = require('../dist/docker');
const { Setup } = require('../dist/deploy/Setup');
const utils = require('../dist/deploy/utils');
const { TagComparison } = require('../dist/deploy/types');
const { CliUpdate } = require('../dist/commands/cli/update');
const { DeployRemove } = require('../dist/commands/deploy/rm');
const { DeployStart } = require('../dist/commands/deploy/start');
const { DeployStop } = require('../dist/commands/deploy/stop');
const { DeployUpdate } = require('../dist/commands/deploy/update');

const V17_FILES = [
  'docker/docker-compose.yml',
  'docker/.env.example',
  'docker/mongo/init-replica.sh',
  'docker/prometheus.cfg.yml',
  'docker/loki.cfg.yml',
];
const V16_FILES = [
  'docker/docker-compose.yml',
  'docker/.env',
  'docker/prometheus.cfg.yml',
  'docker/loki.cfg.yml',
];

let command;
let releases;
let repoFiles;
let volumes;
let removed;
let usedVolumes;
let compose;

beforeEach(() => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'conduit-cli-'));
  command = {
    config: {
      configDir: path.join(home, 'config'),
      cacheDir: path.join(home, 'cache'),
      version: '0.0.0',
    },
  };
  releases = {
    Conduit: ['v0.17.0-alpha.2', 'v0.16.9', 'v0.17.0-alpha.14', 'v0.16.35', 'v0.9.0'],
    'Conduit-UI': ['v0.17.0-alpha.0', 'v0.16.0-rc.1', 'v0.16.0', 'v0.15.15'],
  };
  repoFiles = V17_FILES;
  volumes = [];
  removed = [];
  usedVolumes = [];
  compose = undefined;
  mock.method(Docker, 'getInstance', () => ({
    compose,
    containerIsUp: async () => false,
    listVolumes: async name => volumes.filter(v => v.includes(name)),
    removeVolume: async name => {
      if (usedVolumes.includes(name)) return false;
      removed.push(name);
      return true;
    },
  }));
  mock.method(axios, 'get', async url => {
    const repo = /ConduitPlatform\/([\w-]+)\/releases/.exec(url);
    if (repo) {
      if (!releases) throw new Error('offline');
      if (url.endsWith('/latest')) return { data: { tag_name: 'v9.9.9' } };
      return { data: releases[repo[1]].map(tag_name => ({ tag_name })) };
    }
    const file = repoFiles.find(f => url.endsWith(`/${f}`));
    if (!file) throw new Error('404');
    return { data: Buffer.from(`content of ${file}`) };
  });
});
afterEach(() => mock.restoreAll());

async function setupEnvironment(tag, modules) {
  const setup = new Setup(command, false, tag);
  if (modules) setup._deploymentConfig.modules = modules;
  await setup.setupEnvironment();
  return setup;
}

test('compares versions by number and prereleases below their release', () => {
  const { FirstIsNewer, SecondIsNewer, Equal } = TagComparison;
  const cases = [
    ['v0.16.9', 'v0.16.35', SecondIsNewer],
    ['v0.17.0-alpha.14', 'v0.17.0-alpha.2', FirstIsNewer],
    ['v0.17.0', 'v0.17.0-alpha.14', FirstIsNewer],
    ['v0.16.35', 'v0.17.0-alpha.0', SecondIsNewer],
    ['v0.15.1-rc1', 'v0.15.1-rc.2', SecondIsNewer],
    ['v1.0.0', 'v0.17.0', FirstIsNewer],
    ['v0.17.0', 'v0.17.0', Equal],
  ];
  for (const [a, b, expected] of cases) {
    assert.equal(utils.compareTags(a, b), expected, `${a} ${b}`);
  }
});

test('selects the newest release, and a prerelease only on request', async () => {
  const tags = await utils.getAvailableTags('Conduit');
  assert.deepEqual(tags, ['v0.16.35', 'v0.16.9', 'v0.17.0-alpha.14', 'v0.17.0-alpha.2']);
  assert.equal(await utils.selectConduitTag(tags, false), 'v0.16.35');
  assert.equal(
    await utils.selectConduitTag(tags, false, 'v0.17.0-alpha.14'),
    'v0.17.0-alpha.14',
  );
});

test('selects the dashboard of the same minor version', async () => {
  const uiTags = await utils.getAvailableTags('Conduit-UI');
  assert.equal(await utils.getMatchingUiTag('v0.16.35', uiTags), 'v0.16.0');
  assert.equal(await utils.getMatchingUiTag('v0.17.0', uiTags), 'v0.17.0-alpha.0');
});

test('uses the image tags that are published', () => {
  assert.equal(utils.getImageTag('v0.17.0-alpha.14'), '0.17.0-alpha.14');
  assert.equal(utils.getImageTag('v0.17.0'), '0.17.0');
  assert.equal(utils.getImageTag('v0.16.35'), 'v0.16.35');
});

test('generates the secrets of 0.17 once and stores them for the user only', async () => {
  const first = await setupEnvironment('v0.17.0');
  await first.storeDeploymentConfig();
  const { environment } = first.deploymentConfig;
  const names = ['CORE_MASTER_KEY', 'GRPC_KEY', 'DB_PASS', 'REDIS_PASSWORD'];
  names.forEach(name => assert.match(environment[name], /^[0-9a-f]{48,64}$/, name));
  assert.equal(new Set(names.map(name => environment[name])).size, names.length);

  const configDir = path.join(command.config.configDir, 'deploy');
  for (const file of ['secrets.json', 'v0.17.0']) {
    assert.equal(fs.statSync(path.join(configDir, file)).mode & 0o777, 0o600, file);
  }

  volumes = ['conduit_mongo'];
  const second = await setupEnvironment('v0.17.1');
  names.forEach(name =>
    assert.equal(second.deploymentConfig.environment[name], environment[name], name),
  );

  const postgres = await setupEnvironment('v0.17.1', ['postgres']);
  assert.equal(
    postgres.deploymentConfig.environment.DB_CONN_URI,
    `postgres://conduit:${environment.DB_PASS}@conduit-postgres:5432/conduit`,
  );
});

test('downloads the files that 0.17 and 0.16 need', async () => {
  const manifests = path.join(command.config.cacheDir, 'deploy', 'manifests');
  await setupEnvironment('v0.17.0');
  const read = (...file) => fs.readFileSync(path.join(manifests, ...file), 'utf8');
  assert.equal(read('v0.17.0', 'env'), 'content of docker/.env.example');
  assert.equal(
    read('v0.17.0', 'mongo', 'init-replica.sh'),
    'content of docker/mongo/init-replica.sh',
  );

  repoFiles = V16_FILES;
  const { deploymentConfig } = await setupEnvironment('v0.16.35');
  assert.equal(read('v0.16.35', 'env'), 'content of docker/.env');
  assert.deepEqual(deploymentConfig.environment, {
    COMPOSE_PROJECT_NAME: 'conduit',
    IMAGE_TAG: 'v0.16.35',
    UI_IMAGE_TAG: 'v0.16.0',
  });
});

test('refuses to start on the database volumes of the other version', async () => {
  volumes = ['conduit_mongo'];
  repoFiles = V16_FILES;
  // Brings back a 0.16 deployment that version 0.0.15 of the CLI removed
  await setupEnvironment('v0.16.35');
  repoFiles = V17_FILES;
  await assert.rejects(setupEnvironment('v0.17.0'), /conduit deploy setup --target/);
  volumes = ['other_mongo'];
  await setupEnvironment('v0.17.0');
  volumes = ['conduit_mongo'];
  repoFiles = V16_FILES;
  await assert.rejects(setupEnvironment('v0.16.35'), /cannot use the database volumes/);
});

/** Runs 'deploy rm --wipe-data' on a stored deployment and returns the compose calls. */
async function wipe() {
  const { configDir, cacheDir } = command.config;
  await (await setupEnvironment('v0.17.0')).storeDeploymentConfig();
  const manifest = path.join(cacheDir, 'deploy', 'manifests', 'v0.17.0');
  fs.writeFileSync(path.join(manifest, 'compose.yml'), 'volumes:\n  mongo:\n  loki:\n');
  volumes = ['conduit_mongo', 'conduit_loki', 'shop_mongo'];
  const calls = [];
  compose = { rm: async options => calls.push(['rm', ...options.commandOptions]) };
  mock.method(DeployStop, 'run', async () => calls.push(['stop']));
  const parse = async () => ({ flags: { 'wipe-data': true } });
  const rm = Object.assign(Object.create(DeployRemove.prototype), command, { parse });
  const error = await rm.run().catch(err => err);
  const files = ['secrets.json', 'active', 'v0.17.0'];
  const kept = files.filter(f => fs.existsSync(path.join(configDir, 'deploy', f)));
  return { calls, error, kept };
}

test('wipes only the volumes of the deployment', async () => {
  const { calls, error, kept } = await wipe();
  assert.equal(error, undefined);
  assert.deepEqual(removed.sort(), ['conduit_loki', 'conduit_mongo']);
  assert.deepEqual(kept, []);
  // Also when the core container is down: it does not tell whether the others run
  assert.deepEqual(calls, [['stop'], ['rm', '-v']]);
});

test('keeps the secrets when a volume could not be removed', async () => {
  usedVolumes = ['conduit_mongo'];
  const { error, kept } = await wipe();
  assert.match(error?.message ?? '', /Could not remove the volumes conduit_mongo\./);
  assert.deepEqual(kept, ['secrets.json', 'active', 'v0.17.0']);
});

test('tells an existing volume that is in use from one that never existed', async () => {
  const docker = Object.create(Docker.prototype);
  const failWith = statusCode => ({
    getVolume: () => ({
      remove: async () => {
        throw Object.assign(new Error('failed'), { statusCode });
      },
    }),
  });
  docker.docker = failWith(404);
  assert.equal(await docker.removeVolume('conduit_postgres'), true);
  docker.docker = failWith(409);
  assert.equal(await docker.removeVolume('conduit_postgres'), false);
});

test('refuses the update from 0.16 to 0.17 and names the newest 0.16', async () => {
  releases.Conduit.push('v0.17.0');
  releases['Conduit-UI'].push('v0.17.0');
  repoFiles = V16_FILES;
  await (await setupEnvironment('v0.16.9')).storeDeploymentConfig();
  const remove = mock.method(DeployRemove, 'run', async () => undefined);
  const parse = async () => ({ flags: {} });
  const update = Object.assign(Object.create(DeployUpdate.prototype), command, { parse });
  await assert.rejects(update.run(), /conduit deploy update --target v0\.16\.35/);
  assert.equal(remove.mock.callCount(), 0);
});

test('an update keeps the database engine, and the PostgreSQL data of 0.16', async () => {
  const update = async (from, to) => {
    const setup = new Setup(command, false, from, ['postgres']);
    await setup.setupEnvironment();
    await setup.storeDeploymentConfig();
    const calls = [];
    mock.method(DeployRemove, 'run', async () => calls.push('rm'));
    mock.method(DeployStop, 'run', async () => calls.push('stop'));
    mock.method(DeployStart, 'startDeployment', async () => calls.push('start'));
    mock.getter(CliUx.ux, 'prompt', () => async () => 'yes');
    const parse = async () => ({ flags: { target: to } });
    await Object.assign(Object.create(DeployUpdate.prototype), command, { parse }).run();
    const configDir = path.join(command.config.configDir, 'deploy');
    assert.ok(!fs.existsSync(path.join(configDir, from)));
    const { modules } = JSON.parse(fs.readFileSync(path.join(configDir, to), 'utf8'));
    assert.deepEqual(modules, ['postgres']);
    return calls;
  };
  repoFiles = V16_FILES;
  assert.deepEqual(await update('v0.16.9', 'v0.16.35'), ['stop', 'start']);
  repoFiles = V17_FILES;
  releases.Conduit.push('v0.17.0', 'v0.17.1');
  assert.deepEqual(await update('v0.17.0', 'v0.17.1'), ['rm', 'start']);
});

test('the update hint works on a new machine and never stops a command', async () => {
  await CliUpdate.displayUpdateHint(command);
  assert.ok(fs.existsSync(path.join(command.config.cacheDir, 'latest-gh-version-cache')));

  releases = undefined;
  command.config.cacheDir += '-offline';
  mock.method(process, 'exit', () => {
    throw new Error('exit');
  });
  await CliUpdate.displayUpdateHint(command);
});
