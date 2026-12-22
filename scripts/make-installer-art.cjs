// Renders the artwork of the Windows installer (setup.exe) from the Underune
// logo and brand colours:
//   build/installerSidebar.bmp  164x314  welcome / finish pages (and uninstaller)
//   build/installerHeader.bmp   150x57   header of the other installer pages
// NSIS needs uncompressed 24-bit BMP files, which are written by hand below.
// Optional PNG previews go to the folder given as the first argument.
// Run with Electron so Chromium does the rendering:
//   npx electron scripts/make-installer-art.cjs [previewDir]
const { app, BrowserWindow } = require('electron');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const root = join(__dirname, '..');
const previewDir = process.argv.slice(2).find((a) => !a.startsWith('-') && !a.endsWith('.cjs'));
const logo = `data:image/svg+xml;base64,${readFileSync(join(root, 'src/renderer/src/assets/logos/purple.svg')).toString('base64')}`;
const font = readFileSync(join(root, 'node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2')).toString('base64');
const fontFace = `@font-face { font-family: 'Outfit'; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }`;

const SIDEBAR = `<!doctype html><html><head><style>
${fontFace}
html, body { margin: 0; width: 164px; height: 314px; overflow: hidden; }
body {
  position: relative; color: #fff; font-family: 'Outfit', 'Segoe UI', sans-serif;
  background:
    radial-gradient(90px 90px at 82px 92px, rgba(167, 139, 250, 0.55), transparent 70%),
    radial-gradient(140% 60% at 50% 0%, #5b21b6 0%, #2c1462 45%, transparent 75%),
    linear-gradient(180deg, #241045 0%, #160f27 60%, #100d19 100%);
}
.logo { position: absolute; top: 50px; left: 41px; width: 82px; height: 82px; filter: drop-shadow(0 6px 14px rgba(76, 29, 149, 0.8)); }
.name { position: absolute; top: 146px; width: 100%; text-align: center; font-weight: 700; font-size: 26px; letter-spacing: 0.2px;
  background: linear-gradient(90deg, #ffffff 0%, #ede9fe 60%, #c4b5fd 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.tag { position: absolute; top: 181px; width: 100%; text-align: center; font-size: 8.5px; font-weight: 600; letter-spacing: 2px; color: #c4b5fd; }
.rule { position: absolute; top: 205px; left: 34px; right: 34px; height: 1px; background: linear-gradient(90deg, transparent, rgba(196, 181, 253, 0.7), transparent); }
.blurb { position: absolute; top: 216px; left: 14px; right: 14px; text-align: center; font-size: 9.5px; line-height: 1.45; color: #a89dbb; }
.star { position: absolute; width: 3px; height: 3px; border-radius: 50%; background: #fff; box-shadow: 0 0 6px 2px rgba(196, 181, 253, 0.8); }
.credit { position: absolute; left: 0; right: 0; bottom: 0; height: 24px; display: flex; align-items: center; justify-content: center; gap: 4px;
  font-size: 9px; font-weight: 600; color: #1a0b3a; background: linear-gradient(90deg, #5b21b6 0%, #8b5cf6 30%, #c4b5fd 66%, #ffffff 100%); opacity: 0.75; }
</style></head><body>
<span class="star" style="top:24px;left:22px"></span><span class="star" style="top:38px;left:136px;opacity:.7"></span>
<span class="star" style="top:118px;left:14px;opacity:.5"></span><span class="star" style="top:132px;left:146px;opacity:.6"></span>
<img class="logo" src="${logo}">
<div class="name">Underune</div>
<div class="tag">UNDERTALE · DELTARUNE</div>
<div class="rule"></div>
<div class="blurb">Launcher, mods, modpacks and instances for your own Steam games.</div>
<div class="credit">♥ Made By Crumbs And 21kid ♥</div>
</body></html>`;

const HEADER = `<!doctype html><html><head><style>
${fontFace}
html, body { margin: 0; width: 150px; height: 57px; overflow: hidden; background: #ffffff; }
body { display: flex; align-items: center; gap: 7px; padding-left: 10px; font-family: 'Outfit', 'Segoe UI', sans-serif; }
img { width: 38px; height: 38px; }
.name { font-weight: 700; font-size: 21px; background: linear-gradient(90deg, #5b21b6, #8b5cf6); -webkit-background-clip: text; background-clip: text; color: transparent; }
</style></head><body><img src="${logo}"><div class="name">Underune</div></body></html>`;

async function render(win, html, width, height) {
  win.setContentSize(width, height);
  await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(html, 'utf8').toString('base64')}`);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  await new Promise((r) => setTimeout(r, 150));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
  return image.resize({ width, height, quality: 'best' });
}

/** Uncompressed, bottom-up, 24-bit BMP (BITMAPINFOHEADER) - the format NSIS expects. */
function toBmp24(image) {
  const { width, height } = image.getSize();
  const bgra = image.toBitmap(); // BGRA, top-down
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const out = Buffer.alloc(54 + pixelBytes);
  out.write('BM', 0, 'ascii');
  out.writeUInt32LE(54 + pixelBytes, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(pixelBytes, 34);
  out.writeInt32LE(2835, 38);
  out.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4;
    const dst = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      out[dst + x * 3] = bgra[src + x * 4];
      out[dst + x * 3 + 1] = bgra[src + x * 4 + 1];
      out[dst + x * 3 + 2] = bgra[src + x * 4 + 2];
    }
  }
  return out;
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  win.webContents.setZoomFactor(1);
  const build = join(root, 'build');
  mkdirSync(build, { recursive: true });
  const sidebar = await render(win, SIDEBAR, 164, 314);
  const header = await render(win, HEADER, 150, 57);
  writeFileSync(join(build, 'installerSidebar.bmp'), toBmp24(sidebar));
  writeFileSync(join(build, 'installerHeader.bmp'), toBmp24(header));
  if (previewDir) {
    const dir = resolve(previewDir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'installer-sidebar.png'), sidebar.toPNG());
    writeFileSync(join(dir, 'installer-header.png'), header.toPNG());
  }
  console.log('installer artwork written: installerSidebar.bmp (164x314), installerHeader.bmp (150x57)');
  app.quit();
});
/* Made by Crumbs + 21kid */
