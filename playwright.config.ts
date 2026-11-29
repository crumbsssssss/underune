import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests: they start the real Underune app (Electron) against a fake
 * Steam library in a temporary folder, so they never read or change the real
 * games, saves or Underune data.
 *
 *   npm run build && npm run test:e2e                     (the development build in out/)
 *   UNDERUNE_E2E_EXE=release/win-unpacked/Underune.exe    (the packaged app instead)
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  outputDir: 'test-results/e2e'
});
/* Made by Crumbs + 21kid */
