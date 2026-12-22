// Renders the five theme logos (src/renderer/src/assets/logos/<theme>.svg) into icons:
//   build/icon.png            1024x1024, Purple (installer / macOS .icns / Linux, made by electron-builder)
//   build/icon.ico            16-256 px, Purple (Windows .exe and installer)
//   build/theme-icons/<theme>.png  256x256 per theme: the window, taskbar, Dock and tray
//                             icon switches to these at run time when the theme changes
//   Documentation/Obsidian/Assets/underune-logo.png and logos-preview.png
// Run with Electron so Chromium does the SVG rendering:
//   npx electron scripts/make-icons.cjs
const { app, BrowserWindow } = require('electron');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const THEMES = [
  { id: 'purple', label: 'Purple', bg: '#100D19', fg: '#C4B5FD' },
  { id: 'blossom', label: 'Cherry Blossom', bg: '#FFF6F9', fg: '#9D174D' },
  { id: 'dark', label: 'Night Blossom', bg: '#130D11', fg: '#F9A8D4' },
  { id: 'white', label: 'Pure White', bg: '#FBFAFB', fg: '#9D174D' },
  { id: 'crimson', label: 'Crimson', bg: '#0A0A0A', fg: '#FCA5A5' },
  { id: 'white-purple', label: 'White Purple', bg: '#FAF9FE', fg: '#5B21B6' },
  { id: 'ocean', label: 'Ocean', bg: '#07111F', fg: '#7DD3FC' },
  { id: 'emerald', label: 'Emerald', bg: '#06110D', fg: '#6EE7B7' },
  { id: 'sunset', label: 'Sunset', bg: '#140C08', fg: '#FDBA74' },
  { id: 'golden', label: 'Golden', bg: '#0E0C06', fg: '#FDE68A' },
  { id: 'sky', label: 'Sky', bg: '#F5FAFF', fg: '#075985' },
  { id: 'caramel', label: 'Caramel', bg: '#FFEEC5', fg: '#9A5214' }
];
// The Custom theme's icon is drawn by the app itself from the user's colours (Settings -> Appearance).
const svgUri = (id) => `data:image/svg+xml;base64,${readFileSync(join(root, 'src/renderer/src/assets/logos', `${id}.svg`)).toString('base64')}`;
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

async function shoot(win, html, width, height) {
  win.setContentSize(width, height);
  await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))');
  await new Promise((r) => setTimeout(r, 150));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
  return image.resize({ width, height, quality: 'best' }).toPNG();
}

const icon = (win, id, size) =>
  shoot(win, `<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">
    <img src="${svgUri(id)}" width="${size}" height="${size}" style="display:block"></body></html>`, size, size);

function preview(win) {
  const cards = THEMES.map((t) => `<div class="card" style="background:${t.bg};color:${t.fg}">
      <img src="${svgUri(t.id)}" width="170" height="170"><div class="row"><img src="${svgUri(t.id)}" width="48" height="48"><img src="${svgUri(t.id)}" width="24" height="24"><img src="${svgUri(t.id)}" width="16" height="16"></div>
      <b>${t.label}</b></div>`).join('');
  return shoot(win, `<!doctype html><html><head><style>
    body{margin:0;background:#1a1a1f;font:600 20px system-ui,Segoe UI,sans-serif;display:grid;grid-template-columns:repeat(6,230px);gap:18px;padding:24px}
    .card{width:230px;height:330px;border-radius:22px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px}
    .row{display:flex;gap:14px;align-items:center}</style></head><body>${cards}</body></html>`, 24 * 2 + 230 * 6 + 18 * 5, 24 * 2 + 330 * 2 + 18);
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
  const win = new BrowserWindow({ show: false, frame: false, transparent: true, useContentSize: true, enableLargerThanScreen: true, webPreferences: { offscreen: true } });
  const build = join(root, 'build');
  mkdirSync(join(build, 'theme-icons'), { recursive: true });
  const pngs = [];
  for (const size of ICO_SIZES) pngs.push({ size, data: await icon(win, 'purple', size) });
  writeFileSync(join(build, 'icon.ico'), buildIco(pngs));
  writeFileSync(join(build, 'icon.png'), await icon(win, 'purple', 1024));
  for (const t of THEMES) writeFileSync(join(build, 'theme-icons', `${t.id}.png`), await icon(win, t.id, 256));
  const docs = join(root, 'Documentation', 'Obsidian', 'Assets');
  mkdirSync(docs, { recursive: true });
  writeFileSync(join(docs, 'underune-logo.png'), await icon(win, 'purple', 512));
  writeFileSync(join(docs, 'logos-preview.png'), await preview(win));
  console.log('icons written: ico', ICO_SIZES.join('/'), '+ 1024 png + ' + THEMES.length + ' theme icons + preview');
  app.quit();
});
/* Made by Crumbs + 21kid */
