/**
 * Site theme picker: the five Underune launcher themes for the whole website.
 * The choice is saved in localStorage and applied before paint by /theme-init.js.
 * The interactive launcher preview follows the site theme.
 */
const THEMES = [
  ['purple', 'Purple', '#191426', '#8b5cf6', '#0b0912'],
  ['blossom', 'Cherry Blossom', '#fde7f0', '#f472b6', '#fff6f9'],
  ['night', 'Night Blossom', '#1b1318', '#ec4899', '#130d11'],
  ['white', 'Pure White', '#ffffff', '#ec4899', '#fbfafb'],
  ['crimson', 'Crimson', '#121212', '#dc2626', '#0a0a0a'],
];

const current = () => document.documentElement.getAttribute('data-site-theme') || 'purple';

function apply(theme) {
  const root = document.documentElement;
  if (theme === 'purple') root.removeAttribute('data-site-theme'); else root.setAttribute('data-site-theme', theme);
  try { localStorage.setItem('underune:theme', theme); } catch { /* not saved */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEMES.find((t) => t[0] === theme)[4]);
  document.querySelectorAll('[data-launcher]').forEach((h) => h.underune?.setTheme(theme));
  setFavicon(theme);
}

/** Browser-tab icon follows the theme too. */
function setFavicon(theme) {
  const file = theme === 'crimson' ? 'logo-crimson.svg' : theme === 'purple' ? null : 'logo-blossom.svg';
  const link = document.querySelector('link[rel="icon"][type="image/svg+xml"]');
  if (link) link.href = file ? '/images/' + file : '/favicon.svg';
}

export function initThemePicker() {
  const host = document.querySelector('[data-theme-picker]');
  if (!host) return;
  const btn = host.querySelector('button');
  const menu = document.createElement('div');
  menu.className = 'theme-picker__menu';
  menu.hidden = true;
  menu.setAttribute('role', 'radiogroup');
  menu.setAttribute('aria-label', 'Site theme');
  menu.innerHTML = `<p class="theme-picker__title">Theme</p>${THEMES.map(([id, name, a, b]) =>
    `<button type="button" class="theme-picker__opt" role="radio" data-theme-id="${id}"><span class="theme-picker__sw" style="--a:${a};--b:${b}"></span>${name}</button>`).join('')}`;
  host.append(menu);

  const sync = () => menu.querySelectorAll('[data-theme-id]').forEach((o) => o.setAttribute('aria-checked', String(o.dataset.themeId === current())));
  const open = (v) => { menu.hidden = !v; btn.setAttribute('aria-expanded', String(v)); if (v) { sync(); menu.querySelector('[aria-checked="true"]')?.focus(); } };

  btn.addEventListener('click', () => open(menu.hidden));
  menu.addEventListener('click', (e) => {
    const o = e.target.closest('[data-theme-id]');
    if (!o) return;
    apply(o.dataset.themeId);
    sync();
  });
  menu.addEventListener('keydown', (e) => {
    const opts = [...menu.querySelectorAll('[data-theme-id]')];
    const i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length].focus(); }
    if (e.key === 'Escape') { open(false); btn.focus(); }
  });
  document.addEventListener('click', (e) => { if (!host.contains(e.target)) open(false); });

  // Launcher previews start in the site's theme.
  if (current() !== 'purple') {
    const t = current();
    setFavicon(t);
    setTimeout(() => document.querySelectorAll('[data-launcher]').forEach((h) => h.underune?.setTheme(t)), 300);
  }
}
/* Made by Crumbs + 21kid */
