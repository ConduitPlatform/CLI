import { Flags } from '@oclif/core';

export const stateFlags = {
  url: Flags.string({
    description: 'Address of the admin API, instead of CONDUIT_URL',
  }),
  dir: Flags.string({
    description: 'Directory of the state files',
    default: 'conduit',
  }),
};

/** Errors of oclif and its flag parser repeat the arguments, which could contain a token. */
export function redactTokens(message: string) {
  return message.replace(/cdt_[^\s,]+/g, 'cdt_***');
}
