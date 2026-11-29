/**
 * Underune community server - entry point.
 *
 *   node server/dist/underune-server.mjs
 *
 * Configuration (environment variables):
 *   UNDERUNE_PORT            port to listen on (default 4870)
 *   UNDERUNE_HOST            interface (default 127.0.0.1; use 0.0.0.0 behind a reverse proxy)
 *   UNDERUNE_DATA_DIR        where the database, uploads and images live (default ./underune-community-data)
 *   UNDERUNE_SERVER_NAME     name shown in the launcher (default "Underune Community")
 *   UNDERUNE_FIRST_USER_ADMIN  "1" (default) makes the first registered account an admin
 *   UNDERUNE_TRUST_PROXY     "1" when running behind a reverse proxy that sets X-Forwarded-For
 * Serve it over HTTPS (e.g. behind Caddy or nginx) for public use: the
 * launcher only accepts plain http for localhost addresses.
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createCommunityServer, DEFAULT_GUIDELINES } from './app';

const port = Number(process.env.UNDERUNE_PORT ?? 4870);
const host = process.env.UNDERUNE_HOST ?? '127.0.0.1';
const dataDir = resolve(process.env.UNDERUNE_DATA_DIR ?? 'underune-community-data');
mkdirSync(dataDir, { recursive: true });

const { server } = createCommunityServer({
  dataDir,
  name: process.env.UNDERUNE_SERVER_NAME ?? 'Underune Community',
  version: '0.1.0',
  firstUserIsAdmin: process.env.UNDERUNE_FIRST_USER_ADMIN !== '0',
  trustProxy: process.env.UNDERUNE_TRUST_PROXY === '1',
  guidelines: DEFAULT_GUIDELINES
});

server.listen(port, host, () => {
  console.log(`Underune community server listening on http://${host}:${port}`);
  console.log(`Data folder: ${dataDir}`);
});
/* Made by Crumbs + 21kid */
