/**
 * One-off asset pipeline: turns the launcher's genuine PNG screenshots
 * (Underune/Documentation/Obsidian/Assets/screenshots) into small WebP files,
 * and renders the favicon / touch icons / Open Graph image.
 *
 * The output is committed in public/, so Netlify never needs to run this.
 * Only re-run it when the launcher screenshots change:
 *
 *   npm install --no-save sharp@0.34.5
 *   node scripts/optimize-images.mjs "<path to Underune>"
 *
 * Screenshots that show Steam library artwork (Home, Games → Undertale/Deltarune)
 * or third-party mod thumbnails (GameBanana/Game Jolt pages) are deliberately not used.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sharpLib = require(process.env.SHARP_PATH || 'sharp');
// libvips cannot open Windows paths over 260 characters, so all file IO goes through Node.
const sharp = (input, opts) => sharpLib(typeof input === 'string' ? fs.readFileSync(input) : input, opts);
const save = async (pipeline, out) => fs.writeFileSync(out, await pipeline.toBuffer());

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const launcher = process.argv[2];
if (!launcher) {
  console.error('Usage: node scripts/optimize-images.mjs "<path to the Underune project>"');
  process.exit(1);
}
const shots = path.join(launcher, 'Documentation', 'Obsidian', 'Assets', 'screenshots');
const outShots = path.join(root, 'public', 'screenshots');
const outImg = path.join(root, 'public', 'images');
fs.mkdirSync(outShots, { recursive: true });
fs.mkdirSync(outImg, { recursive: true });

/** Full-window screenshots (1480×920) used in galleries and the guide. */
const full = {
  'chapter-selector': '04-chapter-selector.png',
  'instances': '03-instances.png',
  'games-demo': '06-games-demo-locked.png',
  'settings-games': '32-settings-games.png',
  'settings-appearance': '34-settings-appearance.png',
  'settings-general': '31-settings-general.png',
  'settings-storage': '33-settings-storage.png',
  'downloads': '12-downloads.png',
  'my-mods': '11-my-mods.png',
  'mods-community': '29-mods-community-source.png',
  'modpacks': '30-modpacks.png',
  'publish-wizard': '23-publish-wizard-validation.png',
  'publish-listings': '22-publish-my-listings.png',
  'create-patch': '24-create-patch.png',
  'community': '25-community-hub.png',
  'creators': '26-creators.png',
};

/** The content area only (no sidebar/footer) - shown inside the interactive window mock. */
const crops = {
  'mods-community': '29-mods-community-source.png',
  'modpacks': '30-modpacks.png',
  'my-mods': '11-my-mods.png',
  'community': '25-community-hub.png',
  'publish-wizard': '23-publish-wizard-validation.png',
  'creators': '26-creators.png',
};
const CROP = { left: 259, top: 0, width: 1221, height: 890 };

for (const [name, file] of Object.entries(full)) {
  const src = path.join(shots, file);
  await save(sharp(src).webp({ quality: 82, effort: 6 }), path.join(outShots, `${name}.webp`));
  await save(sharp(src).resize({ width: 960 }).webp({ quality: 80, effort: 6 }), path.join(outShots, `${name}-960.webp`));
}
for (const [name, file] of Object.entries(crops)) {
  const src = path.join(shots, file);
  await save(sharp(src).extract(CROP).webp({ quality: 82, effort: 6 }), path.join(outShots, `${name}-content.webp`));
}

// Icons: the launcher's own original logo (src/renderer/src/assets/logo.svg).
const logoSvg = fs.readFileSync(path.join(launcher, 'src', 'renderer', 'src', 'assets', 'logo.svg'));
fs.writeFileSync(path.join(root, 'public', 'favicon.svg'), logoSvg);
fs.writeFileSync(path.join(outImg, 'logo.svg'), logoSvg);
fs.copyFileSync(path.join(launcher, 'build', 'icon.ico'), path.join(root, 'public', 'favicon.ico'));
const icon = (size, bg) =>
  sharp(logoSvg, { density: 384 }).resize(size - Math.round(size * 0.16)).extend({
    top: Math.round(size * 0.08), bottom: Math.round(size * 0.08), left: Math.round(size * 0.08), right: Math.round(size * 0.08),
    background: bg,
  });
await save(icon(180, '#100d19').flatten({ background: '#100d19' }).png(), path.join(root, 'public', 'apple-touch-icon.png'));
await save(icon(192, { r: 0, g: 0, b: 0, alpha: 0 }).png(), path.join(outImg, 'icon-192.png'));
await save(icon(512, { r: 0, g: 0, b: 0, alpha: 0 }).png(), path.join(outImg, 'icon-512.png'));

// Open Graph card 1200×630: brand background, logo, title, plus a real screenshot.
const W = 1200, H = 630;
const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <radialGradient id="g1" cx="0.85" cy="0.1" r="0.8"><stop offset="0" stop-color="#8b5cf6" stop-opacity="0.55"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></radialGradient>
    <radialGradient id="g2" cx="0.05" cy="1" r="0.7"><stop offset="0" stop-color="#5b21b6" stop-opacity="0.5"/><stop offset="1" stop-color="#5b21b6" stop-opacity="0"/></radialGradient>
    <linearGradient id="t" x1="0" x2="1"><stop offset="0" stop-color="#c4b5fd"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="#0c0a14"/>
  <rect width="100%" height="100%" fill="url(#g1)"/>
  <rect width="100%" height="100%" fill="url(#g2)"/>
  <text x="70" y="262" font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="84" fill="url(#t)">Underune</text>
  <text x="74" y="322" font-family="Segoe UI, Arial, sans-serif" font-size="30" fill="#ddd5f0">Launcher &amp; mod manager for</text>
  <text x="74" y="362" font-family="Segoe UI, Arial, sans-serif" font-size="30" fill="#ddd5f0">Undertale and Deltarune</text>
  <text x="74" y="560" font-family="Segoe UI, Arial, sans-serif" font-size="20" fill="#a89dbb" letter-spacing="2">WINDOWS 10/11 · VERSION 0.1.0</text>
</svg>`);
const shot = await sharp(path.join(shots, '04-chapter-selector.png'))
  .extract({ left: 312, top: 138, width: 856, height: 644 })
  .resize({ width: 560 })
  .toBuffer();
const shotMeta = await sharp(shot).metadata();
const rounded = Buffer.from(`<svg width="${shotMeta.width}" height="${shotMeta.height}"><rect width="100%" height="100%" rx="16" ry="16"/></svg>`);
const shotRounded = await sharp(shot).composite([{ input: rounded, blend: 'dest-in' }]).png().toBuffer();
const logoPng = await sharp(logoSvg, { density: 300 }).resize(96).png().toBuffer();
await save(sharp(bg)
  .composite([
    { input: logoPng, left: 66, top: 70 },
    { input: shotRounded, left: W - shotMeta.width - 60, top: Math.round((H - shotMeta.height) / 2) },
  ])
  .png({ compressionLevel: 9 })
  , path.join(outImg, 'og-image.png'));

console.log('Images written to public/screenshots and public/images');
/* Made by Crumbs + 21kid */
