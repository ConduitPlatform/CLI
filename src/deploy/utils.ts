import { CliUx, Command } from '@oclif/core';
import { Docker } from '../docker';
import { TagComparison } from './types';
import * as path from 'path';
import * as fs from 'fs-extra';
import axios from 'axios';

export function getBaseDeploymentPaths(command: Command) {
  const configBasePath = path.join(command.config.configDir, 'deploy');
  const manifestBasePath = path.join(command.config.cacheDir, 'deploy', 'manifests');
  return { configBasePath, manifestBasePath };
}

export function getTargetDeploymentPaths(command: Command, tag?: string, chatty = false) {
  if (!tag) tag = getActiveDeploymentTag(command);
  const { configBasePath, manifestBasePath } = getBaseDeploymentPaths(command);
  const deploymentConfigPath = path.join(configBasePath, tag!);
  const manifestPath = path.join(manifestBasePath, tag!);
  const composePath = path.join(manifestPath, 'compose.yml');
  const envPath = path.join(manifestPath, 'env');
  if (
    !fs.existsSync(composePath) || !fs.existsSync(envPath) || tag
      ? false
      : !fs.existsSync(deploymentConfigPath)
  ) {
    CliUx.ux.error(
      chatty
        ? 'Deployment files could not be retrieved. Did you run deploy setup?'
        : 'No deployment available',
    );
    CliUx.ux.exit(-1);
  }
  return { deploymentConfigPath, manifestPath, composePath, envPath };
}

export function setActiveDeploymentTag(command: Command, tag: string) {
  const { configBasePath } = getBaseDeploymentPaths(command);
  fs.writeFileSync(path.join(configBasePath, 'active'), tag);
}

function _getActiveDeploymentTag(command: Command, throwOnNull = true) {
  const { configBasePath } = getBaseDeploymentPaths(command);
  let activeTag: string | undefined = undefined;
  try {
    activeTag = fs
      .readFileSync(path.join(configBasePath, 'active'), {
        encoding: 'utf-8',
        flag: 'r',
      })
      .trim();
    activeTag = activeTag !== '' ? activeTag : undefined;
  } catch {}
  if (throwOnNull && !activeTag) {
    CliUx.ux.error('No deployment available 😵', { exit: -1 });
  }
  return activeTag;
}

export function getActiveDeploymentTag(command: Command) {
  return _getActiveDeploymentTag(command)!;
}

export function getActiveDeploymentUiTag(command: Command) {
  const cfgPath = getTargetDeploymentPaths(command).deploymentConfigPath;
  const activeEnv = fs.readJSONSync(cfgPath);
  return activeEnv.environment.UI_IMAGE_TAG;
}

export function getActiveDeploymentTagOrUndefined(command: Command) {
  return _getActiveDeploymentTag(command, false);
}

/** Generated secrets. They belong to the data volumes, so they are kept until the data is wiped. */
export function getSecretsPath(command: Command) {
  return path.join(getBaseDeploymentPaths(command).configBasePath, 'secrets.json');
}

export function unsetActiveDeployment(command: Command) {
  const { configBasePath } = getBaseDeploymentPaths(command);
  try {
    fs.unlinkSync(path.join(configBasePath, 'active'));
  } catch {}
}

export async function deploymentIsRunning(command: Command) {
  const tag = getActiveDeploymentTagOrUndefined(command);
  if (!tag) return false;
  if (await Docker.getInstance().containerIsUp('conduit')) {
    return true;
  }
}

/** Splits a tag such as 'v0.17.0-alpha.14' or 'v0.15.1-rc1' into comparable parts. */
function parseTag(tag: string) {
  const [version, ...rest] = tag.replace(/^v/, '').split('-');
  return {
    version: version.split('.').map(Number),
    // 'rc1' and 'rc.1' are the same prerelease
    prerelease: (rest.join('-').match(/[a-z]+|\d+/gi) ?? []).map(p =>
      /^\d+$/.test(p) ? Number(p) : p,
    ),
  };
}

export function isPrerelease(tag: string) {
  return parseTag(tag).prerelease.length > 0;
}

/** Whether a tag belongs to 0.17 or a later version, its prereleases included. */
export function isV17OrLater(tag: string) {
  const [major, minor] = parseTag(tag).version;
  return major > 0 || minor >= 17;
}

/** Conduit images are tagged without the leading 'v' since 0.17. */
export function getImageTag(tag: string) {
  return isV17OrLater(tag) ? tag.replace(/^v/, '') : tag;
}

export function compareTags(tagA: string, tagB: string): TagComparison {
  const a = parseTag(tagA);
  const b = parseTag(tagB);
  const compareParts = (x: (string | number)[], y: (string | number)[]) => {
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if (x[i] === y[i]) continue;
      if (x[i] === undefined) return -1;
      if (y[i] === undefined) return 1;
      return x[i] > y[i] ? 1 : -1;
    }
    return 0;
  };
  let order = compareParts(a.version, b.version);
  if (order === 0) {
    // A release is newer than its prereleases
    order =
      Number(b.prerelease.length > 0) - Number(a.prerelease.length > 0) ||
      compareParts(a.prerelease, b.prerelease);
  }
  if (order === 0) return TagComparison.Equal;
  return order > 0 ? TagComparison.FirstIsNewer : TagComparison.SecondIsNewer;
}

function newestFirst(a: string, b: string) {
  const order = compareTags(a, b);
  if (order === TagComparison.Equal) return 0;
  return order === TagComparison.FirstIsNewer ? -1 : 1;
}

/** Supported tags: releases first, then prereleases, each from the newest to the oldest. */
export async function getAvailableTags(repo: 'Conduit' | 'Conduit-UI') {
  const MIN_SUPPORTED_VERSION = 'v0.15.0-0';
  const res = await axios.get(
    `https://api.github.com/repos/ConduitPlatform/${repo}/releases?per_page=100`,
    { headers: { Accept: 'application/vnd.github.v3+json' } },
  );
  const tags: string[] = res.data
    .map((release: any) => release.tag_name)
    .filter(
      (tag: string) =>
        /^v\d+\.\d+\.\d+/.test(tag) &&
        compareTags(tag, MIN_SUPPORTED_VERSION) === TagComparison.FirstIsNewer,
    )
    .sort(newestFirst);
  if (tags.length === 0) {
    CliUx.ux.error(`No supported ${repo} versions available`, { exit: -1 });
  }
  return [...tags.filter(t => !isPrerelease(t)), ...tags.filter(isPrerelease)];
}

export async function selectConduitTag(
  conduitTags: string[],
  userConfig: boolean,
  explicitTag?: string,
) {
  if (explicitTag) {
    await assertValidConduitTag(conduitTags, explicitTag);
    return explicitTag;
  } else {
    let conduitTag = '';
    if (!userConfig) {
      conduitTag = conduitTags[0];
    } else {
      while (!conduitTags.includes(conduitTag)) {
        conduitTag = await CliUx.ux.prompt('Specify your desired Conduit version', {
          default: conduitTags[0],
        });
        if (!conduitTags.includes(conduitTag)) {
          CliUx.ux.log(`Please choose a valid target tag. Example: ${conduitTags[0]}\n`);
        }
      }
    }
    return conduitTag;
  }
}

export async function getMatchingUiTag(conduitTag: string, uiTags: string[]) {
  const [major, minor] = parseTag(conduitTag).version;
  const matching = uiTags
    .filter(tag => {
      const { version } = parseTag(tag);
      return version[0] === major && version[1] === minor;
    })
    .sort(newestFirst);
  // A prerelease only when there is no release yet
  const tag = matching.find(t => !isPrerelease(t)) ?? matching[0];
  if (!tag) {
    CliUx.ux.error(
      `Could not locate a compatible Conduit UI release for Conduit ${conduitTag}`,
      { exit: -1 },
    );
  }
  return tag;
}

export function assertValidConduitTag(conduitTags: string[], targetTag: string) {
  if (!conduitTags.includes(targetTag)) {
    CliUx.ux.error(`Unknown or unsupported Conduit tag '${targetTag}' provided!`, {
      exit: -1,
    });
  }
}

// Memes
export function abortAsFriends() {
  const abortLines = [
    'Alright then, see you around handsome 😘',
    `Don't be a stranger! 👋`,
    'After a while 🐊',
  ];
  CliUx.ux.log(abortLines[Math.floor(Math.random() * abortLines.length)]);
  CliUx.ux.exit(0);
}

export function abortAsEnemies() {
  const abortLines = [
    'Hey, make up your mind buddy! 🤔',
    'I am sworn to carry your burdens... 🙄',
    'Pathetic! How dare you disturb my slumber over this? 🧞',
  ];
  CliUx.ux.log(abortLines[Math.floor(Math.random() * abortLines.length)]);
  CliUx.ux.exit(0);
}
