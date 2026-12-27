import { DeploymentConfiguration } from './types';
import { booleanPrompt, promptWithOptions } from '../utils/cli';
import {
  getBaseDeploymentPaths,
  getAvailableTags,
  setActiveDeploymentTag,
  getMatchingUiTag,
  getImageTag,
  getSecretsPath,
  isV17OrLater,
} from './utils';
import { Docker } from '../docker';
import { randomBytes } from 'crypto';
import { CliUx, Command } from '@oclif/core';
import axios from 'axios';
import * as path from 'path';
import * as fs from 'fs-extra';
import * as yaml from 'js-yaml';

export const UPGRADE_GUIDE =
  'https://github.com/ConduitPlatform/Conduit/tree/main/deploy/docker#upgrading-from-016';

export class Setup {
  private readonly manifestBasePath: string;
  private readonly deployConfigBasePath: string;
  private supportedModules: string[] = [];
  private _deploymentConfig: DeploymentConfiguration = {
    modules: [],
    environment: {},
  };

  get deploymentConfig() {
    return this._deploymentConfig;
  }

  constructor(
    private readonly command: Command,
    private readonly userConfiguration: boolean,
    private readonly selectedTag: string,
    private readonly defaultModules: string[] = ['mongodb'],
  ) {
    this.manifestBasePath = getBaseDeploymentPaths(command).manifestBasePath;
    this.deployConfigBasePath = getBaseDeploymentPaths(command).configBasePath;
  }

  async setupEnvironment() {
    await this.assertUsableVolumes();
    // Pull Compose Files
    await this.pullComposeFiles();
    // Select Modules
    if (!this.userConfiguration) {
      this._deploymentConfig.modules.push(...this.defaultModules);
    } else {
      await this.indexSupportedModules();
      await this.selectModules();
    }
    // Configure Environment
    await this.configureEnvironment();
  }

  private async indexSupportedModules() {
    // TODO: Parse and store dependencies too
    let modules: string[] = [];
    const composeFile = yaml.load(
      fs.readFileSync(
        path.join(this.manifestBasePath, this.selectedTag, 'compose.yml'),
        'utf-8',
      ),
    ) as { services: { [key: string]: { profiles?: string[] } } };
    Object.entries(composeFile.services).forEach(([_, serviceDefinition]) => {
      if (serviceDefinition.profiles) {
        modules = modules.concat(serviceDefinition.profiles);
      }
    });
    this.supportedModules = modules;
  }

  private async selectModules() {
    this._deploymentConfig.modules.push(
      await promptWithOptions(
        `Select database engine type`,
        ['mongodb', 'postgres'],
        'mongodb',
        false,
      ),
    );
    for (const pkg of this.supportedModules) {
      if (pkg === 'mongodb' || pkg === 'postgres') continue;
      const enable = await booleanPrompt(`Bring up ${pkg}?`, 'no');
      if (enable) this._deploymentConfig.modules.push(pkg);
    }
  }

  private async configureEnvironment() {
    const uiTags = await getAvailableTags('Conduit-UI');
    const selectedUiTag = await getMatchingUiTag(this.selectedTag, uiTags);
    this._deploymentConfig.environment = {
      COMPOSE_PROJECT_NAME: 'conduit',
      IMAGE_TAG: getImageTag(this.selectedTag),
      UI_IMAGE_TAG: selectedUiTag,
    };
    let dbPass = 'pass';
    if (isV17OrLater(this.selectedTag)) {
      const secrets = await this.getSecrets();
      dbPass = secrets.DB_PASS;
      Object.assign(this._deploymentConfig.environment, { DB_USER: 'conduit' }, secrets);
    }
    // TODO: Parse .env file and prompt for overrides
    if (this._deploymentConfig.modules.includes('postgres')) {
      this._deploymentConfig.environment.DB_CONN_URI = `postgres://conduit:${dbPass}@conduit-postgres:5432/conduit`;
      this._deploymentConfig.environment.DB_TYPE = 'postgres';
      this._deploymentConfig.environment.DB_PORT = '5432';
    }
  }

  /** Conduit 0.17 has no default secrets. Generates them once and reuses them afterwards. */
  private async getSecrets(): Promise<{ [key: string]: string }> {
    const secretsPath = getSecretsPath(this.command);
    if (await fs.pathExists(secretsPath)) return fs.readJson(secretsPath);
    const secrets = {
      CORE_MASTER_KEY: randomBytes(32).toString('hex'),
      GRPC_KEY: randomBytes(32).toString('hex'),
      DB_PASS: randomBytes(24).toString('hex'),
      REDIS_PASSWORD: randomBytes(24).toString('hex'),
    };
    await fs.outputJson(secretsPath, secrets, { mode: 0o600 });
    return secrets;
  }

  /** The database images of 0.17 cannot open the volumes of earlier versions, or the reverse. */
  private async assertUsableVolumes() {
    const volumes = await Docker.getInstance().listVolumes('conduit_');
    if (!volumes.some(v => v === 'conduit_mongo' || v === 'conduit_postgres')) return;
    const createdByV17 = await fs.pathExists(getSecretsPath(this.command));
    if (createdByV17 === isV17OrLater(this.selectedTag)) return;
    CliUx.ux.error(
      `Conduit ${this.selectedTag} cannot use the database volumes of your previous deployment. ` +
        `To keep the data, follow ${UPGRADE_GUIDE}. ` +
        `To go on with the previous version, run 'conduit deploy setup --target <version>'. ` +
        `To discard it, remove the volumes 'conduit_mongo' and 'conduit_postgres'.`,
      { exit: -1 },
    );
  }

  async storeDeploymentConfig() {
    const deployConfigPath = path.join(this.deployConfigBasePath, this.selectedTag);
    await fs.outputJson(deployConfigPath, this._deploymentConfig, { mode: 0o600 });
    setActiveDeploymentTag(this.command, this.selectedTag);
  }

  private async pullComposeFiles() {
    await this.pullFile(['docker/docker-compose.yml'], 'compose', 'compose.yml');
    const isV17 = isV17OrLater(this.selectedTag);
    await this.pullFile(
      isV17 ? ['docker/.env.example', 'docker/.env'] : ['docker/.env'],
      'env',
      'env',
    );
    if (isV17) {
      await this.pullFile(
        ['docker/mongo/init-replica.sh'],
        'MongoDB replica set script',
        'mongo/init-replica.sh',
      );
    }
    await this.pullFile(
      ['docker/prometheus.cfg.yml'],
      'prometheus configuration',
      'prometheus.cfg.yml',
    );
    await this.pullFile(['docker/loki.cfg.yml'], 'loki configuration', 'loki.cfg.yml');
  }

  /** Stores the first of the paths that exists in the repository at the selected tag. */
  private async pullFile(gitPaths: string[], humanName: string, dstFileName: string) {
    for (const gitPath of gitPaths) {
      const url = `https://raw.githubusercontent.com/ConduitPlatform/Conduit/${this.selectedTag}/${gitPath}`;
      const res = await axios.get(url, { responseType: 'arraybuffer' }).catch(() => null);
      if (!res) continue;
      await fs.outputFile(
        path.join(this.manifestBasePath, this.selectedTag, dstFileName),
        res.data,
      );
      return;
    }
    CliUx.ux.error(`Failed to download ${humanName} file`, { exit: -1 });
  }
}
