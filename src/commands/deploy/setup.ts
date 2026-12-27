import { CliUx, Command, Flags } from '@oclif/core';
import { DeployStart } from './start';
import { DeployUpdate } from './update';
import { CliUpdate } from '../cli/update';
import {
  abortAsFriends,
  assertValidConduitTag,
  compareTags,
  deploymentIsRunning,
  getActiveDeploymentTagOrUndefined,
  getAvailableTags,
  isV17OrLater,
  selectConduitTag,
} from '../../deploy/utils';
import { Setup } from '../../deploy/Setup';
import { TagComparison } from '../../deploy/types';
import { booleanPrompt } from '../../utils/cli';
import { Docker } from '../../docker';
import chalk = require('chalk');

export class DeploySetup extends Command {
  static description = 'Bootstrap a local Conduit deployment';
  static flags = {
    config: Flags.boolean({
      description: 'Enable manual deployment configuration',
    }),
    target: Flags.string({
      description: 'Specify target tag, required for prereleases (e.g. v0.17.0-alpha.14)',
    }),
  };

  private userConfiguration!: boolean;
  private targetTag?: string;
  private conduitTags!: string[];

  async run() {
    await CliUpdate.displayUpdateHint(this);
    const flags = (await this.parse(DeployUpdate)).flags;
    this.userConfiguration = flags.config ?? false;
    this.targetTag = flags.target;
    Docker.getInstance(); // init or fail early
    // Get Available Conduit Releases
    this.conduitTags = await getAvailableTags('Conduit');
    if (this.targetTag) {
      assertValidConduitTag(this.conduitTags, this.targetTag);
    }
    // Check Deployment Status
    const activeTag = getActiveDeploymentTagOrUndefined(this);
    if (activeTag) {
      await this.handleExistingDeployment(activeTag);
    } else {
      const conduitTag = await selectConduitTag(
        this.conduitTags,
        this.userConfiguration,
        this.targetTag,
      );
      const setup = new Setup(this, this.userConfiguration, conduitTag);
      await setup.setupEnvironment();
      await DeployStart.startDeployment(this, conduitTag, setup.deploymentConfig);
      this.displayDefaultCredentials(conduitTag);
      // Store Deployment Configuration After Successful Start
      await setup.storeDeploymentConfig();
    }
  }

  private async handleExistingDeployment(activeTag: string) {
    CliUx.ux.log(`You already have a deployed Conduit (${activeTag}) environment.`);
    const latestStable = await selectConduitTag(this.conduitTags, false);
    const tagComparison = compareTags(activeTag, latestStable);
    if (tagComparison === TagComparison.SecondIsNewer) {
      // Update Available
      CliUx.ux.log(
        'Our dedicated team of highly trained marsupials ' +
          `has detected an available update (${latestStable}).`,
      );
      const update = await booleanPrompt('Do you wish to upgrade your deployment?');
      if (!update) abortAsFriends();
      const updateArgs = [
        ...(this.userConfiguration ? ['--config'] : []),
        ...(this.targetTag ? ['--target', this.targetTag] : []),
      ];
      await DeployUpdate.run(updateArgs);
    } else {
      // No Update Available
      let start: boolean;
      if (await deploymentIsRunning(this)) {
        start = await booleanPrompt(
          'Do you wish to restart your already running deployment?',
        );
      } else {
        start = await booleanPrompt('Do you wish to start your deployment?', 'yes');
      }
      if (!start) abortAsFriends();
      await DeployStart.run();
    }
  }

  private displayDefaultCredentials(conduitTag: string) {
    CliUx.ux.log(
      `\n\n 🤫 ${chalk
        .bgRgb(153, 102, 255)
        .bold.underline('   Default Credentials   ')} 🔑`,
    );
    CliUx.ux.log(
      `${chalk.greenBright('       Username:  ')}${chalk.magentaBright('admin')}`,
    );
    // Core generates the first password since 0.17
    const password = isV17OrLater(conduitTag)
      ? "printed by 'docker logs conduit'"
      : 'admin';
    CliUx.ux.log(
      `${chalk.greenBright('       Password:  ')}${chalk.magentaBright(password)}`,
    );
  }
}
