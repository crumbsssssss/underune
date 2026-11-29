import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { icon } from './src/icons.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const release = JSON.parse(fs.readFileSync(path.join(root, 'release.json'), 'utf8'));

/** Every page of the site. Keys are the public paths (pretty URLs with a trailing slash). */
const pages = {
  '/': 'index.html',
  '/features/': 'features/index.html',
  '/preview/': 'preview/index.html',
  '/videos/': 'videos/index.html',
  '/download/': 'download/index.html',
  '/guide/': 'guide/index.html',
  '/changelog/': 'changelog/index.html',
  '/faq/': 'faq/index.html',
  '/about/': 'about/index.html',
};

/**
 * Site URL used for canonical links, Open Graph tags, sitemap.xml and robots.txt.
 * SITE_URL wins (e.g. a custom domain). Otherwise Netlify builds use Netlify's URL variable and every other
 * build (Cloudflare Pages, local) uses the production address https://underune.pages.dev.
 */
const siteUrl = (
  process.env.SITE_URL ||
  (process.env.NETLIFY ? process.env.URL : '') ||
  'https://underune.pages.dev'
).replace(/\/+$/, '');

/**
 * Where the Download buttons point. Resolution order:
 *  1. UNDERUNE_DOWNLOAD_URL environment variable (override)
 *  2. "downloadUrl" in release.json (the GitHub Release asset)
 *  3. public/downloads/<fileName> if the installer was copied there (local testing)
 *  4. nothing configured -> buttons lead to /download/ which explains that the file is not published yet
 */
function resolveDownload() {
  const fromEnv = (process.env.UNDERUNE_DOWNLOAD_URL || '').trim();
  if (fromEnv) return { url: fromEnv, state: 'ready', source: 'UNDERUNE_DOWNLOAD_URL' };
  if (release.downloadUrl) return { url: release.downloadUrl, state: 'ready', source: 'release.json' };
  if (fs.existsSync(path.join(root, 'public', 'downloads', release.fileName))) {
    return { url: `/downloads/${release.fileName}`, state: 'ready', source: 'public/downloads' };
  }
  return { url: '/download/#availability', state: 'unavailable', source: 'none' };
}

const sizeMB = (release.sizeBytes / 1024 / 1024).toFixed(1);
const dateLong = new Date(`${release.releaseDate}T12:00:00Z`).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});

function includes() {
  let download = resolveDownload();
  const tokens = () => ({
    VERSION: release.version,
    RELEASE_DATE: release.releaseDate,
    RELEASE_DATE_LONG: dateLong,
    FILE_NAME: release.fileName,
    SIZE_MB: sizeMB,
    SIZE_BYTES: release.sizeBytes.toLocaleString('en-US'),
    SHA256: release.sha256,
    PLATFORM: release.platform,
    INSTALLED_MB: String(release.installedSizeMB),
    DOWNLOAD_URL: download.url,
    DOWNLOAD_STATE: download.state,
    SITE_URL: siteUrl,
    YEAR: String(new Date().getFullYear()),
    RELEASE_AT: release.releaseAt || '',
  });
  const partial = (name) => fs.readFileSync(path.join(root, 'partials', `${name}.html`), 'utf8');

  return {
    name: 'underune-includes',
    configResolved(config) {
      download = resolveDownload();
      if (config.command === 'build') {
        console.log(`\n  Underune ${release.version} | site ${siteUrl} | download: ${download.state} (${download.source})\n`);
      }
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const route = ctx.path.replace(/index\.html$/, '');
        // <!-- @include header --> pulls in partials/header.html (one level of nesting is enough here)
        let out = html.replace(/<!--\s*@include\s+([\w-]+)\s*-->/g, (_, name) => partial(name));
        out = out.replace(/<!--\s*@include\s+([\w-]+)\s*-->/g, (_, name) => partial(name));
        // Mark the current page in the navigation for styling and screen readers.
        out = out.replace(/<a([^>]*?)data-nav="([^"]+)"([^>]*)>/g, (m, a, href, b) =>
          href === route ? `<a${a}data-nav="${href}" aria-current="page"${b}>` : m,
        );
        // <i data-icon="name" data-size="18"></i> -> inline SVG (no runtime icon loading, no layout shift)
        out = out.replace(/<i data-icon="([\w]+)"(?: data-size="(\d+)")?><\/i>/g, (_, name, size) =>
          icon(name, { size: size ? Number(size) : 20 }),
        );
        out = out.replace(/%%(\w+)%%/g, (m, key) => {
          if (key === 'PATH') return route;
          const t = tokens();
          if (!(key in t)) throw new Error(`Unknown token ${m} in ${ctx.path}`);
          return t[key];
        });
        return out;
      },
    },
    generateBundle() {
      const today = new Date().toISOString().slice(0, 10);
      const urls = Object.keys(pages)
        .map((p) => `  <url><loc>${siteUrl}${p}</loc><lastmod>${today}</lastmod><changefreq>${p === '/' ? 'weekly' : 'monthly'}</changefreq><priority>${p === '/' ? '1.0' : p === '/download/' ? '0.9' : '0.7'}</priority></url>`)
        .join('\n');
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      });
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
      });
      // Exact video sizes for the Cloudflare range Function (functions/videos/[file].js).
      const vdir = path.join(root, 'public', 'videos');
      if (fs.existsSync(vdir)) {
        const sizes = Object.fromEntries(
          fs.readdirSync(vdir).filter((f) => /\.(mp4|webm)$/i.test(f)).map((f) => [`/videos/${f}`, fs.statSync(path.join(vdir, f)).size]),
        );
        fs.mkdirSync(path.join(root, 'functions', '_lib'), { recursive: true });
        fs.writeFileSync(path.join(root, 'functions', '_lib', 'video-sizes.json'), JSON.stringify(sizes, null, 2) + '\n');
      }
      this.emitFile({
        type: 'asset',
        fileName: 'release.json',
        source: JSON.stringify({ ...release, downloadUrl: download.state === 'ready' ? download.url : null }, null, 2),
      });
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  plugins: [includes()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 2048,
    rollupOptions: {
      input: Object.fromEntries(
        [...Object.values(pages), '404.html'].map((file) => [file.replace(/\/index\.html$|\.html$/, '') || 'home', path.join(root, file)]),
      ),
    },
  },
  server: { port: 5173, strictPort: false },
  preview: { port: 4173 },
});
/* Made by Crumbs + 21kid */
