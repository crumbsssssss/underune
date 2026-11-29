import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

/**
 * Content-Security-Policy for the packaged UI: only our own scripts run,
 * images come from the app itself or the underune-art:// protocol (which the
 * main process restricts to known files and an allow-listed image cache).
 * The dev server needs inline scripts for hot reload, so CSP is only
 * injected into production builds.
 */
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: underune-art:; " +
  "font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'";
const cspPlugin = (): Plugin => ({
  name: 'underune-csp',
  transformIndexHtml(html, ctx) {
    return html.replace('<!--UNDERUNE_CSP-->', ctx.server ? '' : `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
  }
});

// electron-vite builds three bundles:
//   main     -> out/main/index.js      (Node.js / Electron main process)
//   preload  -> out/preload/index.js   (bridge between main and the UI, sandboxed)
//   renderer -> out/renderer/*         (the React user interface)
const shared = resolve(import.meta.dirname, 'src/shared');

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared } },
    build: { externalizeDeps: true, sourcemap: true }
  },
  preload: {
    resolve: { alias: { '@shared': shared } },
    build: { externalizeDeps: true, sourcemap: true }
  },
  renderer: {
    root: resolve(import.meta.dirname, 'src/renderer'),
    resolve: {
      alias: {
        '@shared': shared,
        '@renderer': resolve(import.meta.dirname, 'src/renderer/src')
      }
    },
    plugins: [react(), cspPlugin()],
    build: { sourcemap: true }
  }
});
/* Made by Crumbs + 21kid */
