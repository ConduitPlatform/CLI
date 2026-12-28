import { CliUx, Command, Flags } from '@oclif/core';
import { DeploymentConfiguration, TagComparison } from '../../deploy/types';
import {
  abortAsEnemies,
  compareTags,
  getActiveDeploymentTag,
  getActiveDeploymentUiTag,
  getAvailableTags,
  getMatchingUiTag,
  getTargetDeploymentPaths,
  isV17OrLater,
  selectConduitTag,
} from '../../deploy/utils';
import { booleanPrompt } from '../../utils/cli';
import { DeployRemove } from './rm';
import { DeployStart } from './start';
import { DeployStop } from './stop';
import { CliUpdate } from '../cli/update';
import { Setup, UPGRADE_GUIDE } from '../../deploy/Setup';
import { Docker } from '../../docker';
import * as fs from 'fs-extra';

export class DeployUpdate extends Command {
  static description = 'Update your local Conduit deployment';
  static flags = {
    config: Flags.boolean({
      description: 'Enable manual deployment configuration',
    }),
    target: Flags.string({
      description: 'Specify target tag, required for prereleases (e.g. v0.17.0-alpha.14)',
    }),
  };

  private targetConduitTag!: string;
  private wipeData: boolean = false;

  async run() {
    await CliUpdate.displayUpdateHint(this);
    const flags = (await this.parse(DeployUpdate)).flags;
    const userConfiguration = flags.config ?? false;
    const targetTag = flags.target;
    Docker.getInstance(); // init or fail early
    // Retrieve Target Deployment
    const currentConduitTag = getActiveDeploymentTag(this);
    // Get Available Conduit Releases
    const conduitTags = await getAvailableTags('Conduit');
    this.targetConduitTag = await selectConduitTag(
      conduitTags,
      userConfiguration,
      targetTag,
    );
    // Check For Updates
    const tagComparison = await this.availableUpdate(currentConduitTag);
    if (isV17OrLater(currentConduitTag) !== isV17OrLater(this.targetConduitTag)) {
      const latestV16 = conduitTags.find(tag => !isV17OrLater(tag));
      const updateV16 =
        latestV16 &&
        compareTags(currentConduitTag, latestV16) === TagComparison.SecondIsNewer;
      CliUx.ux.error(
        `Conduit ${this.targetConduitTag} cannot use the database of ${currentConduitTag}, so this update is not automatic. ` +
          `To keep the data, follow ${UPGRADE_GUIDE}. ` +
          `To discard it, run 'conduit deploy rm --wipe-data' and then 'conduit deploy setup'.` +
          (updateV16
            ? ` To stay on 0.16, run 'conduit deploy update --target ${latestV16}'.`
            : ''),
        { exit: -1 },
      );
    }
    // Compare Tags
    if (tagComparison === TagComparison.FirstIsNewer) {
      // Current tag is more recent => Redeploy, Wipe Data
      CliUx.ux.log(
        `You are about to downgrade your deployment from '${currentConduitTag}' to '${this.targetConduitTag}' 🤔`,
      );
      CliUx.ux.log('Continuing will replace existing deployment, wiping your data 🗑️');
      this.wipeData = true;
    } else if (tagComparison === TagComparison.SecondIsNewer) {
      // Current tag is older => Update, Persist Data
      CliUx.ux.log('Continuing will update existing deployment, preserving your data ✅');
    } else if (tagComparison === TagComparison.Equal) {
      // Same tag => Redeploy, Persist Data
      CliUx.ux.log(
        'Continuing will replace existing deployment, preserving your data ✅',
      );
    }
    const accept = await booleanPrompt(
      'Continue?',
      tagComparison === TagComparison.FirstIsNewer ? 'no' : 'yes',
    );
    if (!accept) {
      abortAsEnemies();
    }
    const { deploymentConfigPath } = getTargetDeploymentPaths(this);
    const { modules }: DeploymentConfiguration = fs.readJSONSync(deploymentConfigPath);
    // 0.16 keeps the data of PostgreSQL in an anonymous volume, which is lost with its container.
    // Compose moves the volume to the new container if the old one still exists.
    const keepContainers =
      !this.wipeData && !isV17OrLater(currentConduitTag) && modules.includes('postgres');
    if (keepContainers) {
      await DeployStop.run();
    } else {
      // Remove Existing Deployment
      const removeArgs = [...(this.wipeData ? ['--wipe-data'] : []), '--defaults'];
      await DeployRemove.run(removeArgs);
    }
    // Setup New Deployment
    const setup = new Setup(this, userConfiguration, this.targetConduitTag, modules);
    await setup.setupEnvironment();
    // Start New Deployment
    await DeployStart.startDeployment(
      this,
      this.targetConduitTag,
      setup.deploymentConfig,
    );
    // Update Deployment Configuration After Successful Start
    fs.removeSync(deploymentConfigPath);
    await setup.storeDeploymentConfig();
  }

  private async availableUpdate(currentConduitTag: string) {
    const uiTags = await getAvailableTags('Conduit-UI');
    const currentUiTag = getActiveDeploymentUiTag(this);
    const targetUiTag = await getMatchingUiTag(this.targetConduitTag, uiTags);
    const conduitTagComparison = compareTags(currentConduitTag, this.targetConduitTag);
    const conduitUpdate = conduitTagComparison === TagComparison.SecondIsNewer;
    const uiUpdate =
      compareTags(currentUiTag, targetUiTag) === TagComparison.SecondIsNewer;
    if (!conduitUpdate && !uiUpdate) {
      CliUx.ux.log('No Conduit updates available... 👍');
      CliUx.ux.exit(0);
    }
    if (conduitUpdate) {
      CliUx.ux.log(`Conduit Update:\t${currentConduitTag} -> ${this.targetConduitTag}`);
    }
    if (uiUpdate) {
      CliUx.ux.log(`Conduit-UI Update:\t${currentUiTag} -> ${targetUiTag}`);
    }
    return conduitTagComparison;
  }
}
