import * as http from 'http';
import * as https from 'https';

export interface Connection {
  url: string;
  token: string;
  /** The token would be sent unencrypted to another host. */
  insecure: boolean;
}

export type Query = { [key: string]: string | number };
export type Get = (route: string, query: Query) => Promise<any>;

const TIMEOUT_MS = 30000;

export function resolveConnection(
  urlFlag: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): Connection {
  const input = urlFlag || env.CONDUIT_URL;
  if (!input) {
    throw new Error('Set --url or CONDUIT_URL to the address of the admin API.');
  }
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    // not repeated, as it could contain a password
    throw new Error('The admin API address is not a valid URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('The admin API address has to start with http:// or https://.');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(
      'The admin API address cannot have credentials, a query or a fragment.',
    );
  }
  const token = env.CONDUIT_TOKEN?.trim();
  if (!token) {
    throw new Error('Set CONDUIT_TOKEN to an admin API token (it starts with cdt_).');
  }
  if (!/^cdt_[\x21-\x7e]+$/.test(token)) {
    throw new Error('CONDUIT_TOKEN is not an admin API token (it starts with cdt_).');
  }
  return {
    url: url.href.replace(/\/+$/, ''),
    token,
    insecure: url.protocol === 'http:' && !isLocalHost(url.hostname),
  };
}

function isLocalHost(host: string) {
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '[::1]' ||
    /^127\.\d+\.\d+\.\d+$/.test(host)
  );
}

/*
 * A client for GET requests only. It does not use axios: 0.24 follows redirects with the
 * token, and sends HTTPS requests unencrypted to a proxy from the environment.
 */
export function createClient({ url, token }: Connection): Get {
  return async (route, query) => {
    const target = new URL(url + route);
    for (const [key, value] of Object.entries(query)) {
      target.searchParams.set(key, String(value));
    }
    const { status, body } = await request(target, token).catch(error => {
      throw new Error(`Could not reach ${url}: ${error.message || error.code}`);
    });
    let data: any;
    try {
      data = JSON.parse(body);
    } catch {}
    if (status === 200 && data !== undefined) return data;

    const message = printable(String(data?.message ?? ''))
      .split(token)
      .join('***');
    const reason = `${status}${message && ` ${message}`}`;
    if (status === 401) {
      throw new Error(
        `The server did not accept the token (${reason}). ` +
          'Check that CONDUIT_TOKEN is an API token of this server and has not expired.',
      );
    }
    if (status === 403) {
      throw new Error(`The token is not allowed to read the state (${reason}).`);
    }
    if (status === 404 || status === 200) {
      throw new Error(
        `This server does not have the route GET ${route} (${reason}). ` +
          'Check that the address is the admin API of Conduit 0.17 or newer, ' +
          'and that the database module is running.',
      );
    }
    if (status >= 300 && status < 400) {
      throw new Error(
        `The server answered with a redirect (${status}). Use the address it leads to.`,
      );
    }
    throw new Error(`GET ${route} failed (${reason}).`);
  };
}

/** Text from the server, without what could control the terminal. */
export function printable(text: string) {
  return text.replace(/[\x00-\x1f\x7f-\x9f]/g, '?');
}

function request(url: URL, token: string) {
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    const req = transport.get(url, { headers, timeout: TIMEOUT_MS }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode ?? 0, body });
      });
    });
    req.on('timeout', () => req.destroy(new Error('the request timed out')));
    req.on('error', reject);
  });
}
