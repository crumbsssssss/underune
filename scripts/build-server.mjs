// Bundles the community server into one file: server/dist/underune-server.mjs
// (7z-wasm stays external because it loads its .wasm file from its package folder.)
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
await build({
  entryPoints: [join(root, 'server/src/index.ts')],
  outfile: join(root, 'server/dist/underune-server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  alias: { '@shared': join(root, 'src/shared') },
  external: ['7z-wasm'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info'
});
/* Made by Crumbs + 21kid */
