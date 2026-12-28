import { Command, CliUx, Flags } from '@oclif/core';
import { Docker } from '../../docker';
import { DeployStop } from './stop';
import { CliUpdate } from '../cli/update';
import {
  getTargetDeploymentPaths,
  getActiveDeploymentTag,
  unsetActiveDeployment,
  getSecretsPath,
} from '../../deploy/utils';
import { booleanPrompt } from '../../utils/cli';
import { DeploymentConfiguration } from '../../deploy/types';
import { parse } from 'yaml';
import * as fs from 'fs-extra';
import * as dotenv from 'dotenv';

export class DeployRemove extends Command {
  static description = 'Remove your local Conduit deployment';
  static flags = {
    'wipe-data': Flags.boolean({
      description: 'Wipe data volumes',
    }),
    defaults: Flags.boolean({
      description: 'Select default values',
    }),
  };

  private docker!: Docker;
  private wipeData!: boolean;
  private stickToDefaults!: boolean;
  private composePath!: string;
  private deploymentConfig!: DeploymentConfiguration;

  async run() {
    await CliUpdate.displayUpdateHint(this);
    const flags = (await this.parse(DeployRemove)).flags;
    this.wipeData = flags['wipe-data'] ?? false;
    this.stickToDefaults = flags.defaults ?? false;
    this.docker = Docker.getInstance(); // init or fail early
    // Retrieve Target Deployment
    const target = getActiveDeploymentTag(this);
    // Retrieve Compose Files
    const {
      manifestPath: cwd,
      envPath,
      deploymentConfigPath,
      composePath,
    } = getTargetDeploymentPaths(this);
    this.composePath = composePath;
    const processEnv = JSON.parse(JSON.stringify(process.env));
    process.env = {};
    dotenv.config({ path: envPath });
    // Retrieve User Configuration
    this.deploymentConfig = await fs.readJSONSync(deploymentConfigPath);
    const composeOptions = this.deploymentConfig.modules.map(m => ['--profile', m]);
    const env = {
      ...JSON.parse(JSON.stringify(process.env)),
      ...this.deploymentConfig.environment,
    };
    process.env = processEnv;
    // Prompt Data Wipe
    if (!this.wipeData && !this.stickToDefaults) {
      CliUx.ux.log(
        'You may remove your existing deployment while preserving persistent data volumes.',
      );
      this.wipeData = await booleanPrompt(
        'Do you wish to permanently wipe persistent data? 🗑️ ',
        'no',
      );
    }
    // Stop Deployment, also when only some of its containers are still running
    await DeployStop.run();
    // Run Docker Compose
    await this.docker.compose
      .rm({
        cwd,
        env,
        log: true,
        composeOptions,
        // Anonymous volumes: PostgreSQL kept its data in one until 0.17
        commandOptions: this.wipeData ? ['-v'] : [],
      })
      .catch(err => {
        CliUx.ux.error(err.message ?? 'Docker Compose failed, see its output above.');
        CliUx.ux.exit(-1);
      });
    // Remove Named Volumes
    if (this.wipeData) {
      await this.removeNamedVolumes();
    }
    // Purge Deployment Configuration
    CliUx.ux.log(`Removing deployment configuration for ${target}...`);
    fs.rmSync(deploymentConfigPath, { recursive: true, force: true });
    unsetActiveDeployment(this);
  }

  /*
   * Removes named container volumes.
   * Required as compose rm -v only removes anonymous volumes
   */
  private async removeNamedVolumes() {
    // Retrieve Defined Modules
    const composeFile = parse(fs.readFileSync(this.composePath, 'utf8'));
    const definedVolumes = Object.keys(composeFile.volumes ?? {});
    // Remove those of this deployment only
    const project = this.deploymentConfig.environment.COMPOSE_PROJECT_NAME;
    const remaining: string[] = [];
    for (const vol of definedVolumes) {
      const name = `${project}_${vol}`;
      if (!(await this.docker.removeVolume(name))) remaining.push(name);
    }
    if (remaining.length > 0) {
      // Without the secrets, the data in these volumes could not be opened anymore
      CliUx.ux.error(
        `Could not remove the volumes ${remaining.join(', ')}. ` +
          `Remove the containers that use them, and run 'conduit deploy rm --wipe-data' again.`,
        { exit: -1 },
      );
    }
    fs.removeSync(getSecretsPath(this));
  }
}
