import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

// Unit + integration tests run in plain Node.js (no Electron needed).
// They use deterministic fixtures created in temporary folders and never
// touch the real Steam installation or the user's game files.
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, 'src/shared'),
      electron: resolve(import.meta.dirname, 'tests/helpers/electron-stub.ts')
    }
  },
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: 'forks',
    reporters: ['default']
  }
});
/* Made by Crumbs + 21kid */
