import { Command } from '@oclif/core';
import { createClient, resolveConnection } from './client';

export function connect(command: Command, url: string | undefined) {
  const connection = resolveConnection(url);
  if (connection.insecure) {
    command.warn(
      `The token is sent unencrypted to ${connection.url}. Use https for hosts other than this machine.`,
    );
  }
  return createClient(connection);
}
