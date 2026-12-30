import { Command } from '@oclif/core';
import { CliUpdate } from '../cli/update';
import { connect } from '../../state/connect';
import { writeState } from '../../state/files';
import { redactTokens, stateFlags } from '../../state/flags';
import { fetchState } from '../../state/server';

export class StatePull extends Command {
  static description = `Write the CMS schemas, schema extensions and custom endpoints of a server to files
Reads the admin API token from CONDUIT_TOKEN. Nothing is changed on the server, and no file is deleted.`;

  static examples = [
    `$ CONDUIT_TOKEN=cdt_... conduit state pull --url https://admin.example.com
`,
  ];

  static flags = stateFlags;

  async run() {
    await CliUpdate.displayUpdateHint(this);
    const { flags } = await this.parse(StatePull).catch(e =>
      this.error(redactTokens(e.message), { exit: 2 }),
    );
    try {
      const state = await fetchState(connect(this, flags.url));
      const { written, unchanged, missing } = writeState(flags.dir, state);
      this.log(
        `Pulled into ${flags.dir}: schemas ${state.schemas.size}, extensions ` +
          `${state.extensions.size}, endpoints ${state.endpoints.size} ` +
          `(${written} files written, ${unchanged} unchanged).`,
      );
      if (missing.length > 0) {
        this.log('\nNot on the server (kept):');
        missing.forEach(file => this.log(`  ${file}`));
      }
    } catch (e) {
      this.error((e as Error).message, { exit: 2 });
    }
  }
}
