/**
 * Post-build check: every internal link, image, script, stylesheet and #anchor in dist/ must resolve
 * to a real file (or element id). Also flags unreplaced %%TOKENS%% and pages missing SEO basics.
 *
 *   npm run build && npm run check
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (!fs.existsSync(root)) {
  console.error('dist/ not found - run "npm run build" first.');
  process.exit(1);
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
const files = walk(root);
const htmlFiles = files.filter((f) => f.endsWith('.html'));
const idsByFile = new Map(htmlFiles.map((f) => [f, new Set([...fs.readFileSync(f, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]));

/** Map a URL path like /features/ or /download/#x to a file in dist (what Netlify would serve). */
function resolve(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, p);
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  if (fs.existsSync(file + '.html')) return file + '.html';
  if (fs.existsSync(path.join(file, 'index.html'))) return path.join(file, 'index.html');
  return null;
}

const problems = [];
let checked = 0;
for (const file of htmlFiles) {
  const rel = '/' + path.relative(root, file).replace(/\\/g, '/');
  const html = fs.readFileSync(file, 'utf8');
  if (/%%\w+%%/.test(html)) problems.push(`${rel}: unreplaced token ${html.match(/%%\w+%%/)[0]}`);
  if (!/<title>[^<]{5,}<\/title>/.test(html)) problems.push(`${rel}: missing <title>`);
  if (!/<meta name="description" content="[^"]{30,}"/.test(html)) problems.push(`${rel}: missing meta description`);
  if (!/<meta property="og:image"/.test(html)) problems.push(`${rel}: missing og:image`);
  if ((html.match(/<h1[\s>]/g) || []).length !== 1) problems.push(`${rel}: expected exactly one <h1>`);
  if (/<img(?![^>]*\balt=)[^>]*>/.test(html)) problems.push(`${rel}: <img> without alt`);

  const refs = [
    ...[...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/\ssrcset="([^"]+)"/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+/)[0])),
    ...[...html.matchAll(/\sdata-zoom="([^"]+)"/g)].map((m) => m[1]),
  ];
  for (const ref of refs) {
    if (/^(https?:|mailto:|data:|javascript:)/.test(ref)) continue;
    checked++;
    const [p, hash] = ref.split('#');
    const target = p === '' ? file : resolve(p.startsWith('/') ? p : path.posix.join(path.posix.dirname(rel), p));
    if (!target) { problems.push(`${rel}: broken link ${ref}`); continue; }
    if (hash && target.endsWith('.html') && !idsByFile.get(target)?.has(hash)) problems.push(`${rel}: missing anchor ${ref}`);
  }
}

for (const f of ['sitemap.xml', 'robots.txt', '404.html', 'favicon.svg', 'favicon.ico', 'site.webmanifest', 'images/og-image.png']) {
  if (!fs.existsSync(path.join(root, f))) problems.push(`missing ${f}`);
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n  - ${problems.join('\n  - ')}\n`);
  process.exit(1);
}
console.log(`OK: ${htmlFiles.length} pages, ${checked} internal references, all resolve.`);
/* Made by Crumbs + 21kid */
