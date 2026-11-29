// Renders src/renderer/src/assets/logo.svg into the app icons:
//   build/icon.png (512x512), build/icon.ico (16-256 px), and a large
//   preview for the documentation.
// Run with Electron so Chromium does the SVG rendering:
//   npx electron scripts/make-icons.cjs
const { app, BrowserWindow } = require('electron');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const svg = readFileSync(join(root, 'src/renderer/src/assets/logo.svg'), 'utf8');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

async function render(win, size) {
  const html = `<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">
    <img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`;
  win.setContentSize(size, size);
  await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`);
  await new Promise((r) => setTimeout(r, 120));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  return image.resize({ width: size, height: size, quality: 'best' }).toPNG();
}

/** ICO container with PNG-compressed images (supported since Windows Vista). */
function buildIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  mkdirSync(join(root, 'build'), { recursive: true });
  const pngs = [];
  for (const size of SIZES) pngs.push({ size, data: await render(win, size) });
  writeFileSync(join(root, 'build', 'icon.ico'), buildIco(pngs));
  writeFileSync(join(root, 'build', 'icon.png'), await render(win, 512));
  const docs = join(root, 'Documentation', 'Obsidian', 'Assets');
  mkdirSync(docs, { recursive: true });
  writeFileSync(join(docs, 'underune-logo.png'), await render(win, 512));
  console.log('icons written:', SIZES.join(', '), '+ 512 png');
  app.quit();
});
/* Made by Crumbs + 21kid */
