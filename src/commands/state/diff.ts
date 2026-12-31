import { Command, Flags } from '@oclif/core';
import { CliUpdate } from '../cli/update';
import { connect } from '../../state/connect';
import {
  Differences,
  diffStates,
  formatDifferences,
  hasDifferences,
} from '../../state/diff';
import { readState } from '../../state/files';
import { redactTokens, stateFlags } from '../../state/flags';
import { fetchState } from '../../state/server';

export class StateDiff extends Command {
  static description = `Compare the state files with a server
Reads the admin API token from CONDUIT_TOKEN. Nothing is changed on the server or in the files.
With --exit-code, exits with 1 if there are differences. Errors exit with 2.`;

  static examples = [
    `$ conduit state diff --url https://admin.example.com --exit-code
`,
  ];

  static flags = {
    ...stateFlags,
    json: Flags.boolean({ description: 'Print the differences as JSON' }),
    'exit-code': Flags.boolean({ description: 'Exit with 1 if there are differences' }),
  };

  async run() {
    const { flags } = await this.parse(StateDiff).catch(e =>
      this.error(redactTokens(e.message), { exit: 2 }),
    );
    // the hint would break the JSON output
    if (!flags.json) await CliUpdate.displayUpdateHint(this);
    let differences: Differences;
    try {
      const local = readState(flags.dir);
      differences = diffStates(local, await fetchState(connect(this, flags.url)));
    } catch (e) {
      this.error((e as Error).message, { exit: 2 });
    }
    this.log(
      flags.json ? JSON.stringify(differences, null, 2) : formatDifferences(differences),
    );
    if (flags['exit-code'] && hasDifferences(differences)) this.exit(1);
  }
}
