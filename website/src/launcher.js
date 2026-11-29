/**
 * Interactive preview of the Underune launcher.
 *
 * A faithful, scaled HTML recreation of the real app (layout, wording, states and themes are taken
 * from the launcher's source and screenshots). Pages that are not recreated show a genuine screenshot
 * of the real app instead. Game artwork is replaced by original abstract illustrations, because the real
 * launcher shows artwork from the user's own Steam cache, which must not be redistributed.
 *
 * Usage: <div data-launcher="hero|full"></div>; the element gets an API at el.underune.
 */
import { icon } from './icons.js';

const W = 1240;
const H = 780;

const NAV = [
  ['Main', [['home', 'Home', 'home'], ['games', 'Games', 'gamepad'], ['mods', 'Mods', 'puzzle'], ['modpacks', 'Modpacks', 'package'], ['mymods', 'My Mods', 'library'], ['instances', 'Instances', 'layers'], ['downloads', 'Downloads', 'download']]],
  ['Community', [['community', 'Community', 'users'], ['publish', 'Publish', 'upload'], ['creators', 'Creator Profiles', 'badge']]],
  ['Application', [['settings', 'Settings', 'settings'], ['about', 'About Underune', 'info']]],
];

const TITLES = {
  home: ['Home', 'Your launcher at a glance'],
  games: ['Games', 'Installations, chapters and verification'],
  instances: ['Instances', 'Independent game environments'],
  downloads: ['Downloads', 'Queue, progress and verification'],
  settings: ['Settings', 'Make Underune yours'],
  about: ['About Underune', 'Version, credits and principles'],
};

/** Pages shown as genuine screenshots of the real app (content area only). */
const SHOTS = {
  mods: ['mods-community-content.webp', 'Mods: browse GameBanana, Game Jolt, the Underune community or install from a file'],
  modpacks: ['modpacks-content.webp', 'Modpacks: install many mods at once, all or nothing'],
  mymods: ['my-mods-content.webp', 'My Mods: enable, disable, reorder, update and restore'],
  community: ['community-content.webp', 'Community: announcements, creators and guidelines'],
  publish: ['publish-wizard-content.webp', 'Publish: guided wizard with instant file checks'],
  creators: ['creators-content.webp', 'Creator Profiles'],
};

/** Deltarune chapter titles as read from the game's own data by the real launcher (v1.52). */
const CHAPTERS = [
  { n: 1, title: 'The Beginning' },
  { n: 2, title: "A Cyber's World" },
  { n: 3, title: 'Late Night' },
  { n: 4, title: 'Prophecy' },
  { n: 5, title: null },
];

const THEMES = [
  ['purple', 'Purple'],
  ['blossom', 'Cherry Blossom'],
  ['night', 'Night Blossom'],
  ['white', 'Pure White'],
  ['crimson', 'Crimson'],
];

const SCENARIOS = {
  both: { ut: true, dr: true, demo: false, label: 'Both games installed' },
  demo: { ut: true, dr: false, demo: true, label: 'Deltarune Demo only' },
  none: { ut: false, dr: false, demo: false, label: 'No games found' },
};

const GAME_INFO = {
  ut: { name: 'UNDERTALE', short: 'UNDERTALE', version: '1.08', build: '4279148', path: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Undertale', lib: 'C:\\Program Files (x86)\\Steam', exe: 'UNDERTALE.exe', appid: 391540 },
  dr: { name: 'DELTARUNE', short: 'DELTARUNE', version: '1.52', build: '24484059', path: 'D:\\SteamLibrary\\steamapps\\common\\DELTARUNE', lib: 'D:\\SteamLibrary', exe: 'DELTARUNE.exe', appid: 1671210 },
  demo: { name: 'DELTARUNE Demo', short: 'DELTARUNE Demo', version: 'read from game data', build: '-', path: 'D:\\SteamLibrary\\steamapps\\common\\DELTARUNEdemo', lib: 'D:\\SteamLibrary', exe: 'DELTARUNE.exe', appid: 1690940 },
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const i = (name, size = 16) => icon(name, { size });

/* ---------------------------------------------------------------- original artwork */
function rng(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function stars(seed, n, w, h, color, maxY = h) {
  const r = rng(seed);
  let out = '';
  for (let k = 0; k < n; k++) {
    const s = r() < 0.15 ? 4 : r() < 0.5 ? 3 : 2;
    const x = Math.round(r() * w);
    const y = Math.round(r() * maxY);
    const o = (0.25 + r() * 0.7).toFixed(2);
    const tw = r() < 0.3 ? ` class="tw" style="animation-delay:${(r() * 4).toFixed(2)}s"` : '';
    out += `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${color}" opacity="${o}"${tw}/>`;
  }
  return out;
}
const spark = (x, y, r, fill) =>
  `<path d="M${x} ${y - r} L${x + r * 0.22} ${y - r * 0.22} L${x + r} ${y} L${x + r * 0.22} ${y + r * 0.22} L${x} ${y + r} L${x - r * 0.22} ${y + r * 0.22} L${x - r} ${y} L${x - r * 0.22} ${y - r * 0.22}Z" fill="${fill}"/>`;

/** Warm "underground" night: pixel stars, stepped ruins silhouette, a glowing star. Original artwork. */
function artUT(id) {
  let cols = '';
  const r = rng(7);
  for (let x = 0; x < 640; x += 40) {
    const h = 30 + Math.round(r() * 3) * 16;
    cols += `<rect x="${x}" y="${300 - h}" width="${24 + Math.round(r()) * 8}" height="${h}" fill="#0e0816"/>`;
    if (r() > 0.55) cols += `<rect x="${x + 4}" y="${300 - h - 8}" width="16" height="8" fill="#0e0816"/>`;
  }
  return `<svg class="lw-art" viewBox="0 0 600 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#120a1e"/><stop offset=".62" stop-color="#26123a"/><stop offset="1" stop-color="#3b1a2a"/></linearGradient>
      <radialGradient id="${id}g" cx=".78" cy=".55" r=".5"><stop offset="0" stop-color="#f5b942" stop-opacity=".45"/><stop offset="1" stop-color="#f5b942" stop-opacity="0"/></radialGradient>
      <filter id="${id}b"><feGaussianBlur stdDeviation="6"/></filter>
    </defs>
    <rect width="600" height="300" fill="url(#${id}s)"/>
    <rect width="600" height="300" fill="url(#${id}g)"/>
    ${stars(11, 90, 600, 300, '#f4e7ff', 230)}
    <g class="lw-art__float">${spark(468, 128, 26, '#f5b942')}<g filter="url(#${id}b)" opacity=".8">${spark(468, 128, 30, '#ffcf6b')}</g>${spark(468, 128, 12, '#fff6dc')}</g>
    <path d="M0 262 h40 v-12 h40 v12 h60 v-20 h30 v20 h80 v-8 h50 v8 h70 v-16 h40 v16 h80 v-10 h50 v10 h60 V300 H0Z" fill="#160d22"/>
    ${cols}
  </svg>`;
}

/** Cool "dark world" night: diamond lattice, rising square particles, angular cliffs. Original artwork. */
function artDR(id, demo = false) {
  const r = rng(demo ? 23 : 5);
  let particles = '';
  for (let k = 0; k < 26; k++) {
    const x = Math.round(r() * 600);
    const s = 3 + Math.round(r() * 3);
    particles += `<rect class="rise" x="${x}" y="${220 + Math.round(r() * 60)}" width="${s}" height="${s}" fill="#9ef0ff" opacity="${(0.3 + r() * 0.6).toFixed(2)}" style="animation-delay:${(r() * 6).toFixed(2)}s;animation-duration:${(5 + r() * 5).toFixed(1)}s"/>`;
  }
  const top = demo ? ['#170b26', '#2a1450', '#5b21b6'] : ['#071229', '#0b2f55', '#127089'];
  return `<svg class="lw-art" viewBox="0 0 600 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="${id}s" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="${top[0]}"/><stop offset=".55" stop-color="${top[1]}"/><stop offset="1" stop-color="${top[2]}"/></linearGradient>
      <pattern id="${id}p" width="36" height="36" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="36" height="36" fill="none" stroke="#bff6ff" stroke-opacity=".07" stroke-width="1.5"/></pattern>
      <radialGradient id="${id}g" cx=".82" cy=".18" r=".45"><stop offset="0" stop-color="#7ef0ff" stop-opacity=".55"/><stop offset="1" stop-color="#7ef0ff" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="600" height="300" fill="url(#${id}s)"/>
    <rect width="600" height="300" fill="url(#${id}p)"/>
    <rect width="600" height="300" fill="url(#${id}g)"/>
    ${stars(3, 40, 600, 300, '#dff9ff', 160)}
    <g class="lw-art__float"><rect x="470" y="40" width="44" height="44" transform="rotate(45 492 62)" fill="none" stroke="#c9fbff" stroke-opacity=".7" stroke-width="3"/><rect x="482" y="52" width="20" height="20" transform="rotate(45 492 62)" fill="#c9fbff" fill-opacity=".85"/></g>
    ${particles}
    <path d="M0 230 L60 196 L110 222 L170 170 L230 214 L290 184 L350 226 L420 178 L480 210 L540 172 L600 204 V300 H0Z" fill="#0a1a33" opacity=".85"/>
    <path d="M0 262 L80 236 L150 258 L230 228 L320 262 L400 236 L480 260 L560 234 L600 248 V300 H0Z" fill="#050c1c"/>
  </svg>`;
}

/* ---------------------------------------------------------------- the component */
export function mountLauncher(host) {
  const mode = host.dataset.launcher || 'full';
  const uid = Math.random().toString(36).slice(2, 7);
  const state = {
    screen: host.dataset.screen || 'home',
    scenario: 'both',
    theme: 'purple',
    accent: null,
    animations: true,
    glow: true,
    settingsTab: 'games',
    gamesTab: 'ut',
    instFilter: 'all',
    demoShow: true,
    demoFallback: true,
    scanOnStart: true,
    viaSteam: false,
    instances: [
      { id: 'i1', name: 'Chapter 2 Speedrun', game: 'dr', saves: 'Separate saves', mods: 0, size: '848.6 MB', played: 'never', chapter: 2, def: true },
      { id: 'i2', name: 'Modded Run', game: 'ut', saves: 'Separate saves', mods: 1, size: '155.5 MB', played: 'never', def: true },
    ],
    target: { ut: 'i2', dr: 'i1', demo: 'vanilla' },
    chapterOf: { vanilla: 'menu', i1: 2, demo: 'menu' },
    running: {},
    recent: [],
    activity: [{ id: 'a0', title: 'Installing ruins-menu-theme', sub: 'Done · 1 file(s) installed' }],
    downloads: [
      { id: 'd1', name: 'ruins-menu-theme-1.1.0.zip', from: 'Underune Community · SHA-256 provided', total: 6.1, done: 2.4, speed: 1.3, state: 'active' },
      { id: 'd2', name: 'chapter-2-font-patch.xdelta', from: 'From a file · checked locally', total: 0.8, done: 0, speed: 0, state: 'queued' },
    ],
    completed: [{ name: 'ruins-menu-theme-1.0.0.zip', from: 'Underune Community', size: '5.9 MB', note: 'SHA-256 verified' }],
    menu: null,
    modal: null,
  };

  host.classList.add('lw-stage');
  host.setAttribute('role', 'region');
  host.setAttribute('aria-label', 'Interactive preview of the Underune launcher');
  host.innerHTML = `<div class="lw" data-theme="purple" style="width:${W}px;height:${H}px">
      <div class="lw-titlebar"><span class="lw-titlebar__name"><img src="/images/logo.svg" alt="" width="14" height="14"/>Underune</span>
        <span class="lw-caption" aria-hidden="true"><span>${i('minus', 14)}</span><span>${i('square', 12)}</span><span class="is-close">${i('x', 14)}</span></span></div>
      <div class="lw-body">
        <aside class="lw-side" data-side></aside>
        <section class="lw-main" data-main></section>
      </div>
      <div class="lw-credit"><span>&#9829;</span> Made By Crumbs And 21kid <span>&#9829;</span></div>
      <div class="lw-overlay" data-overlay></div>
      <div class="lw-toasts" data-toasts aria-live="polite"></div>
    </div>`;
  const lw = host.querySelector('.lw');
  const side = host.querySelector('[data-side]');
  const main = host.querySelector('[data-main]');
  const overlay = host.querySelector('[data-overlay]');
  const toasts = host.querySelector('[data-toasts]');

  /* scale the fixed-size window to the available width */
  const fit = () => {
    const s = host.clientWidth / W;
    lw.style.transform = `scale(${s})`;
    host.style.height = `${H * s}px`;
    host.style.setProperty('--lw-scale', s);
  };
  new ResizeObserver(fit).observe(host);
  fit();

  const sc = () => SCENARIOS[state.scenario];
  /** The Deltarune slot shows the demo (clearly labelled) when only the demo is installed. */
  const drKey = () => (sc().dr ? 'dr' : sc().demo && state.demoFallback ? 'demo' : 'dr');
  const installed = (g) => (g === 'ut' ? sc().ut : g === 'dr' ? sc().dr : sc().demo);
  const chaptersFor = (g) => (g === 'demo' ? CHAPTERS.slice(0, 2) : CHAPTERS);
  const instById = (id) => state.instances.find((x) => x.id === id);
  const targetName = (g) => (state.target[g] === 'vanilla' ? 'Vanilla' : instById(state.target[g])?.name || 'Vanilla');
  const chapterKey = (g) => (g === 'demo' ? 'demo' : state.target[g]);
  const chapterLabel = (g) => {
    const c = state.chapterOf[chapterKey(g)] ?? 'menu';
    if (c === 'menu') return 'In-game menu';
    const ch = CHAPTERS.find((x) => x.n === c);
    return `Chapter ${c}${ch?.title ? ' · ' + ch.title : ''}`;
  };
  const greeting = () => {
    const h = new Date().getHours();
    return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  };

  /* ---------------------------------------------------------------- toasts & activity */
  function toast(title, sub = '', kind = 'ok') {
    const el = document.createElement('div');
    el.className = `lw-toast lw-toast--${kind}`;
    el.innerHTML = `${i(kind === 'ok' ? 'check' : 'info', 16)}<div><strong>${esc(title)}</strong>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
    toasts.prepend(el);
    while (toasts.children.length > 3) toasts.lastChild.remove();
    setTimeout(() => { el.classList.add('is-out'); setTimeout(() => el.remove(), 300); }, 3600);
  }
  function pushActivity(title, sub) {
    const id = 'a' + Math.random().toString(36).slice(2, 6);
    state.activity.unshift({ id, title, sub });
    state.activity = state.activity.slice(0, 3);
    renderSide();
    return id;
  }

  /* ---------------------------------------------------------------- sidebar */
  function renderSide() {
    const runningList = Object.entries(state.running);
    const act = runningList.length
      ? runningList.map(([k, v]) => `<div class="lw-act lw-act--run"><strong>${esc(v.label)}</strong><span><i class="lw-dot"></i>Running · ${esc(v.target)}</span><button class="lw-mini" data-act="stop" data-key="${k}">Stop</button></div>`).join('')
      : state.activity.length
        ? state.activity.map((a) => `<div class="lw-act"><strong>${esc(a.title)}</strong><span>${esc(a.sub)}</span></div>`).join('')
        : '<p class="lw-act__empty">Nothing running right now.</p>';
    side.innerHTML = `
      <div class="lw-brand"><img src="/images/logo.svg" alt="" width="38" height="38"/><div><b>Underune</b><small>UNDERTALE · DELTARUNE</small></div><span class="lw-brand__collapse">${i('panel', 16)}</span></div>
      <nav class="lw-nav" aria-label="Launcher sections">
        ${NAV.map(([g, items]) => `<p class="lw-nav__group">${g}</p>${items.map(([id, label, ic]) => `<button type="button" class="lw-nav__item${state.screen === id ? ' is-active' : ''}" data-act="go" data-to="${id}" ${state.screen === id ? 'aria-current="page"' : ''}>${i(ic, 17)}<span>${label}</span></button>`).join('')}`).join('')}
      </nav>
      <div class="lw-activity"><p class="lw-activity__h">${i('activity', 12)} Activity</p>${act}</div>
      <div class="lw-profile"><span class="lw-avatar">P</span><div><b>Player</b><small>Local profile</small></div></div>`;
  }

  /* ---------------------------------------------------------------- shared bits */
  const topbar = (key) => {
    const [t, s] = TITLES[key];
    return `<header class="lw-top">${key !== 'home' ? `<button class="lw-icon-btn" data-act="go" data-to="home" aria-label="Back to Home">${i('arrowRight', 18)}</button>` : ''}
      <div class="lw-top__title"><h3>${t}</h3><p>${s}</p></div>
      <div class="lw-search">${i('search', 15)}<span>Search mods...</span></div>
      <button class="lw-icon-btn lw-bell" data-act="toast" data-msg="No new notifications" aria-label="Notifications">${i('bell', 18)}</button></header>`;
  };
  const statusPill = (g) => (installed(g) ? '<span class="lw-pill lw-pill--ok">Installed</span>' : '<span class="lw-pill">Not installed</span>');
  const toggle = (on, act, label) => `<button type="button" class="lw-toggle${on ? ' is-on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-act="${act}"><span></span></button>`;
  const select = (menuId, value, extra = '') => `<div class="lw-select-wrap"><button type="button" class="lw-select" data-act="menu" data-menu="${menuId}" aria-haspopup="listbox" aria-expanded="${state.menu === menuId}" ${extra}><span class="lw-select__v">${esc(value)}</span>${i('chevronDown', 15)}</button>${state.menu === menuId ? menuFor(menuId) : ''}</div>`;

  function menuFor(menuId) {
    const [kind, g] = menuId.split(':');
    if (kind === 'target') {
      const opts = [['vanilla', 'Vanilla']].concat(state.instances.filter((x) => x.game === g && !x.busy).map((x) => [x.id, x.name + (x.def ? ' ★' : '')]));
      return `<div class="lw-menu" role="listbox">${opts.map(([v, l]) => `<button type="button" role="option" aria-selected="${state.target[g] === v}" class="${state.target[g] === v ? 'is-on' : ''}" data-act="pick-target" data-game="${g}" data-value="${v}">${esc(l)}${state.target[g] === v ? i('check', 14) : ''}</button>`).join('')}</div>`;
    }
    return '';
  }

  /* ---------------------------------------------------------------- game cards (Home) */
  function gameCard(g) {
    const info = GAME_INFO[g];
    const ok = installed(g);
    const isDr = g !== 'ut';
    const run = state.running[`${g}:${state.target[g]}`];
    const art = g === 'ut' ? artUT(`ut${uid}`) : artDR(`dr${uid}`, g === 'demo');
    const meta = ok
      ? `<div class="lw-gc__meta"><div><small>Instance</small><b>${esc(targetName(g))}</b></div>${isDr ? `<div><small>Chapter</small><b>${esc(chapterLabel(g))}</b></div>` : `<div><small>Mods</small><b>${state.target[g] === 'vanilla' ? 'Vanilla · untouched' : '1 in this instance · 1 total'}</b></div>`}</div>`
      : '';
    let actions;
    if (ok) {
      actions = `<div class="lw-gc__actions">
        ${run ? `<button class="lw-btn lw-btn--stop" data-act="stop" data-key="${g}:${state.target[g]}">${i('square', 14)} Stop</button>` : `<button class="lw-btn lw-btn--primary" data-act="launch" data-game="${g}">${i('play', 15)} Launch</button>`}
        ${select(`target:${g}`, targetName(g) + (state.target[g] !== 'vanilla' && instById(state.target[g])?.def ? ' ★' : ''))}
        ${isDr ? `<button class="lw-btn lw-btn--ghost" data-act="chapter" data-game="${g}">${i('book', 15)} Select Chapter</button>` : ''}
      </div>`;
    } else if (g === 'ut') {
      actions = `<div class="lw-locked">${i('lock', 18)}<div><b>Undertale installation not detected.</b><span>Install the game through Steam or manually select its location.</span></div></div>
        <div class="lw-gc__actions"><button class="lw-btn lw-btn--primary" disabled>${i('play', 15)} Launch</button><button class="lw-btn lw-btn--ghost" data-act="scan">${i('refresh', 15)} Rescan Steam</button></div>`;
    } else {
      actions = `<div class="lw-locked">${i('lock', 18)}<div><b>Deltarune installation not detected.</b><span>Install it through Steam, select its folder, or play the official free demo.</span></div></div>
        <div class="lw-gc__actions"><button class="lw-btn lw-btn--primary" data-act="toast" data-msg="Steam opens the Deltarune Demo install page" data-sub="Underune detects the demo after the download - press Rescan Steam.">${i('gift', 15)} Get the free demo</button><button class="lw-btn lw-btn--ghost" data-act="go" data-to="settings" data-tab="games">Locate...</button></div>`;
    }
    return `<article class="lw-gc lw-gc--${g === 'ut' ? 'ut' : 'dr'}${ok ? '' : ' is-locked'}${run ? ' is-running' : ''}">
      ${art}<div class="lw-gc__shade"></div>
      <div class="lw-gc__top">${statusPill(g)}${g === 'demo' ? '<span class="lw-pill lw-pill--accent">DEMO</span>' : ''}${ok && g !== 'demo' ? `<span class="lw-pill lw-pill--dark">v${info.version}</span><span class="lw-pill lw-pill--dark">Build ${info.build}</span>` : ''}${run ? '<span class="lw-pill lw-pill--run"><i class="lw-dot"></i>Running</span>' : ''}
        <button class="lw-icon-btn lw-gc__cog" data-act="go" data-to="games" data-tab="${g}" aria-label="${info.name} settings">${i('sliders', 16)}</button></div>
      <div class="lw-gc__body"><h4 class="lw-wordmark lw-wordmark--${g === 'ut' ? 'ut' : 'dr'}">${g === 'ut' ? 'UNDERTALE' : 'DELTARUNE'}${g === 'demo' ? '<em>Demo</em>' : ''}</h4>${meta}${actions}</div>
    </article>`;
  }

  /* ---------------------------------------------------------------- screens */
  const screens = {
    home() {
      const ready = ['ut', 'dr', 'demo'].filter((g) => installed(g) && (g !== 'demo' || !sc().dr)).length;
      const recent = state.recent.length
        ? `<ul class="lw-list">${state.recent.slice(0, 3).map((r) => `<li><span class="lw-li-ico lw-li-ico--${r.g === 'ut' ? 'ut' : 'dr'}">${i('play', 13)}</span><div><b>${esc(r.name)}</b><small>${esc(r.target)} · just now</small></div></li>`).join('')}</ul>`
        : `<div class="lw-empty">${i('monitorPlay', 22)}<b>Nothing played yet</b><span>Launch a game from the cards above and it will show up here.</span></div>`;
      const dl = state.downloads.find((d) => d.state === 'active' || d.state === 'paused');
      return `${topbar('home')}<div class="lw-view">
        <section class="lw-banner"><div><span class="lw-pill lw-pill--accent">${i('sparkles', 12)} Underune v0.1.0</span><h2>${greeting()}, <em>Player</em></h2><p>Pick a game, choose your instance and chapter, and jump right in.</p></div>
          <div class="lw-stats"><div><b>${ready}</b><small>Games ready</small></div><div><b>${state.instances.length}</b><small>Instances</small></div><div><b>1</b><small>Mods installed</small></div></div></section>
        <div class="lw-cards">${gameCard('ut')}${gameCard(drKey())}</div>
        <h5 class="lw-h">Your activity</h5>
        <div class="lw-panels">
          <div class="lw-panel"><p class="lw-panel__h">${i('clock', 16)} Recently played</p>${recent}</div>
          <div class="lw-panel"><p class="lw-panel__h">${i('download', 16)} Downloads <button class="lw-link" data-act="go" data-to="downloads">See all</button></p>${dl ? `<div class="lw-dl-mini"><b>${esc(dl.name)}</b><div class="lw-bar"><span data-dl-bar="${dl.id}" style="width:${(dl.done / dl.total) * 100}%"></span></div><small data-dl-text="${dl.id}">${dl.done.toFixed(1)} of ${dl.total} MB</small></div>` : `<div class="lw-empty">${i('check', 20)}<b>All downloads finished</b><span>Every file was verified before it was marked complete.</span></div>`}</div>
          <div class="lw-panel"><p class="lw-panel__h">${i('package', 16)} Recently installed</p><ul class="lw-list"><li><span class="lw-li-ico">${i('package', 13)}</span><div><b>ruins-menu-theme</b><small>Modded Run · today</small></div></li></ul></div>
        </div></div>`;
    },

    games() {
      const tabs = [['ut', 'UNDERTALE'], ['dr', 'DELTARUNE'], ['demo', 'DELTARUNE Demo']];
      const g = state.gamesTab;
      const info = GAME_INFO[g];
      const ok = installed(g);
      const rows = [
        ['Status', ok ? '<span class="lw-pill lw-pill--ok">Installed</span>' : '<span class="lw-pill">Not installed</span>'],
        ['Game version', ok ? (g === 'demo' ? 'Read from the demo\'s data' : info.version) : 'Not detectable'],
        ['Steam build', ok && g !== 'demo' ? info.build : '-'],
        ['Location', ok ? `<code>${esc(info.path)}</code>` : '-'],
        ['Steam library', ok ? `<code>${esc(info.lib)}</code>` : '-'],
        ['Verified', ok ? 'Just now · executable and data.win checked' : 'Never'],
      ];
      let right;
      if (g === 'ut') {
        right = `<div class="lw-panel"><p class="lw-panel__h">${i('refresh', 16)} How Underune uses this game</p><ul class="lw-bullets">
          <li><b>Vanilla</b> starts your original installation untouched, with your normal saves.</li>
          <li><b>Instances</b> are private copies, so mods never change the original game.</li>
          <li>Undertale instances need <b>Steam running</b>; with separate saves they run one at a time.</li></ul></div>`;
      } else if (ok) {
        right = `<div class="lw-panel"><p class="lw-panel__h">${i('book', 16)} Chapters on this PC</p><ul class="lw-chlist">${chaptersFor(g).map((c) => `<li><span>${c.n}</span><b>${c.title ? esc(c.title) : '<em>Title not named in game data</em>'}</b><i class="lw-pill lw-pill--ok">Available</i></li>`).join('')}</ul>
          <button class="lw-btn lw-btn--primary lw-btn--sm" data-act="chapter" data-game="${g}">${i('book', 14)} Select Chapter</button></div>`;
      } else if (g === 'demo') {
        right = `<div class="lw-panel"><p class="lw-panel__h">${i('lock', 16)} Get the official demo</p><p class="lw-p">The official Deltarune Demo is not installed. You can install it for free through Steam.</p>
          <div class="lw-row-btns"><button class="lw-btn lw-btn--primary lw-btn--sm" data-act="toast" data-msg="Steam opens the free Deltarune Demo" data-sub="Rescan Steam after the install finishes.">${i('gift', 14)} Install free demo via Steam</button><button class="lw-btn lw-btn--ghost lw-btn--sm" data-act="toast" data-msg="Opens the demo's Steam store page">Steam store page</button></div></div>`;
      } else {
        right = `<div class="lw-panel"><p class="lw-panel__h">${i('lock', 16)} Deltarune not detected</p><p class="lw-p">Chapter selection unlocks once a verified Deltarune installation is found. ${sc().demo ? 'The Deltarune Demo is installed and kept separate - see its tab.' : 'You can also use the official free demo.'}</p></div>`;
      }
      return `${topbar('games')}<div class="lw-view">
        <div class="lw-toolbar"><div class="lw-seg">${tabs.map(([k, l]) => `<button class="${g === k ? 'is-on' : ''}" data-act="games-tab" data-tab="${k}">${!installed(k) ? i('lock', 13) : ''}${l}</button>`).join('')}</div>
          <button class="lw-btn lw-btn--primary lw-btn--sm" data-act="scan">${i('scan', 15)} Rescan Steam</button></div>
        <section class="lw-hero lw-hero--${g === 'ut' ? 'ut' : 'dr'}">${g === 'ut' ? artUT(`gu${uid}`) : artDR(`gd${uid}`, g === 'demo')}<div class="lw-gc__shade"></div>
          <div class="lw-hero__in"><div class="lw-hero__pills">${statusPill(g)}${g === 'demo' ? '<span class="lw-pill lw-pill--accent">DEMO</span>' : ''}<span class="lw-pill lw-pill--dark">Steam app ${info.appid}</span></div>
          <h2 class="lw-wordmark lw-wordmark--${g === 'ut' ? 'ut' : 'dr'}">${g === 'ut' ? 'UNDERTALE' : 'DELTARUNE'}${g === 'demo' ? '<em>Demo</em>' : ''}</h2>
          <p>${ok ? (g === 'ut' ? 'Verified installation. Launch Vanilla or any Undertale instance.' : g === 'dr' ? `Verified installation with ${CHAPTERS.length} chapters found on disk.` : 'The official demo, kept separate from the full game with its own instances and mods.') : g === 'demo' ? 'The official Deltarune Demo is not installed. You can install it for free through Steam.' : `${info.name === 'UNDERTALE' ? 'Undertale' : 'Deltarune'} installation not detected. Install the game through Steam or manually select its location.`}</p></div></section>
        ${g === 'demo' && sc().dr ? `<div class="lw-note">${i('check', 16)}<div><b>The full game is installed</b><span>Deltarune (full game) is detected, so all chapters are available under the Deltarune tab. The demo stays separate with its own instances and mods.</span></div></div>` : ''}
        <div class="lw-split">
          <div class="lw-panel"><p class="lw-panel__h">${i('drive', 16)} Installation</p><dl class="lw-dl">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
            <div class="lw-row-btns"><button class="lw-btn lw-btn--ghost lw-btn--sm" ${ok ? 'data-act="verify"' : 'disabled'} data-game="${g}">${i('shield', 14)} Verify installation</button><button class="lw-btn lw-btn--ghost lw-btn--sm" ${ok ? 'data-act="toast" data-msg="Opens the game folder in Explorer"' : 'disabled'}>${i('folder', 14)} Open game folder</button><button class="lw-btn lw-btn--ghost lw-btn--sm" data-act="toast" data-msg="Pick the game folder" data-sub="Underune verifies the files before saving the location.">${i('patch', 14)} Change location...</button></div></div>
          ${right}
        </div></div>`;
    },

    instances() {
      const f = state.instFilter;
      const list = state.instances.filter((x) => f === 'all' || x.game === f);
      const chips = [['all', 'All games'], ['ut', 'UNDERTALE'], ['dr', 'DELTARUNE'], ['demo', 'DELTARUNE Demo']];
      const card = (x) => {
        const isDr = x.game !== 'ut';
        return `<article class="lw-inst${x.busy ? ' is-busy' : ''}" data-inst="${x.id}">
          <header><span class="lw-inst__badge lw-inst__badge--${isDr ? 'dr' : 'ut'}">${isDr ? 'D' : 'U'}</span><div><b>${esc(x.name)}${x.def ? ` <span class="lw-star">${i('star', 13)}</span>` : ''}</b><span class="lw-inst__tags"><i class="lw-pill lw-pill--soft">${GAME_INFO[x.game].short}</i><i class="lw-pill lw-pill--info">${i('save', 11)} ${x.saves}</i></span></div><button class="lw-icon-btn" data-act="toast" data-msg="Rename, duplicate, set as default, verify or delete" aria-label="More actions">${i('more', 16)}</button></header>
          ${x.busy ? `<div class="lw-copy"><small>Copying game files...</small><div class="lw-bar"><span data-copy-bar="${x.id}" style="width:${x.progress || 0}%"></span></div></div>` : `<div class="lw-inst__stats"><div><small>Mods</small><b>${x.mods}/${x.mods}</b></div><div><small>Size</small><b>${x.size}</b></div><div><small>Played</small><b>${x.played}</b></div></div>
          ${isDr ? `<div class="lw-inst__ch">${i('book', 13)} ${esc(x.chapter ? `Chapter ${x.chapter} · ${CHAPTERS[x.chapter - 1]?.title || 'untitled'}` : 'In-game menu')}<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="chapter" data-game="${x.game}" data-inst="${x.id}">Change</button></div>` : ''}
          <div class="lw-row-btns"><button class="lw-btn lw-btn--primary lw-btn--sm" data-act="launch" data-game="${x.game}" data-inst="${x.id}" ${installed(x.game) ? '' : 'disabled'}>${i('play', 13)} Launch</button><button class="lw-btn lw-btn--ghost lw-btn--sm" data-act="go" data-to="mods">Add mods</button></div>`}
        </article>`;
      };
      return `${topbar('instances')}<div class="lw-view">
        <div class="lw-toolbar"><div class="lw-chips">${chips.map(([k, l]) => `<button class="${f === k ? 'is-on' : ''}" data-act="inst-filter" data-f="${k}">${l}</button>`).join('')}</div>
          <button class="lw-btn lw-btn--primary lw-btn--sm" data-act="new-instance">${i('plus', 15)} Create Instance</button></div>
        ${list.length ? `<div class="lw-inst-grid">${list.map(card).join('')}</div>` : `<div class="lw-empty lw-empty--big">${i('layers', 26)}<b>No instances for this game yet</b><span>Create one to get a private copy with its own mods and saves.</span></div>`}
        <p class="lw-foot-note">${i('info', 14)} Deltarune instances can run at the same time. Undertale instances with separate saves run one at a time, because Underune swaps the save folder safely while the game runs.</p>
      </div>`;
    },

    downloads() {
      const row = (d) => `<div class="lw-dlrow" data-dl="${d.id}"><span class="lw-li-ico">${i('archive', 15)}</span><div class="lw-dlrow__main"><b>${esc(d.name)}</b><small>${esc(d.from)}</small>
          <div class="lw-bar${d.state === 'paused' ? ' is-paused' : ''}${d.state === 'verifying' ? ' is-verify' : ''}"><span data-dl-bar="${d.id}" style="width:${(d.done / d.total) * 100}%"></span></div>
          <small data-dl-text="${d.id}">${dlText(d)}</small></div>
          <div class="lw-row-btns">${d.state === 'active' ? `<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="dl-pause" data-id="${d.id}">${i('pause', 12)} Pause</button>` : d.state === 'paused' || d.state === 'queued' ? `<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="dl-resume" data-id="${d.id}">${i('play', 11)} ${d.state === 'queued' ? 'Start' : 'Resume'}</button>` : ''}<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="dl-cancel" data-id="${d.id}">${i('x', 12)} Cancel</button></div></div>`;
      return `${topbar('downloads')}<div class="lw-view">
        <div class="lw-panel"><p class="lw-panel__h">${i('download', 16)} Active &amp; queued <span class="lw-muted">2 at a time · resumable</span></p>${state.downloads.length ? state.downloads.map(row).join('') : '<div class="lw-empty">' + i('check', 20) + '<b>Nothing downloading</b></div>'}</div>
        <div class="lw-panel"><p class="lw-panel__h">${i('check', 16)} Completed <button class="lw-link" data-act="clear-completed">Clear history</button></p>${state.completed.length ? state.completed.map((c) => `<div class="lw-dlrow"><span class="lw-li-ico lw-li-ico--ok">${i('shield', 15)}</span><div class="lw-dlrow__main"><b>${esc(c.name)}</b><small>${esc(c.from)} · ${c.size}</small></div><span class="lw-pill lw-pill--ok">${c.note}</span></div>`).join('') : '<p class="lw-p lw-muted">History cleared.</p>'}</div>
        <p class="lw-foot-note">${i('shield', 14)} A download is only marked complete after its checksum is verified (MD5 from GameBanana, SHA-256 from the community). Game Jolt provides no checksums, which Underune states openly.</p>
      </div>`;
    },

    settings() {
      const tabs = [['general', 'General', 'sliders'], ['games', 'Games', 'gamepad'], ['downloads', 'Downloads', 'download'], ['storage', 'Storage', 'drive'], ['mods', 'Mods & backups', 'puzzle'], ['appearance', 'Appearance', 'brush'], ['community', 'Community', 'globe'], ['advanced', 'Advanced', 'terminal']];
      const t = state.settingsTab;
      const row = (title, desc, ctrl) => `<div class="lw-srow"><div><b>${title}</b>${desc ? `<span>${desc}</span>` : ''}</div>${ctrl}</div>`;
      const loc = (g) => {
        const ok = installed(g);
        return `<div class="lw-srow"><div><b>${GAME_INFO[g].name}</b><code>${ok ? esc(GAME_INFO[g].path) : 'Not found'}</code></div><div class="lw-row-btns">${ok ? '<span class="lw-pill lw-pill--ok">Installed</span><span class="lw-pill">Steam</span>' : '<span class="lw-pill">Not installed</span>'}<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="toast" data-msg="Pick the ${GAME_INFO[g].name} folder" data-sub="The folder is verified before it is saved.">Change...</button><button class="lw-btn lw-btn--text lw-btn--xs" ${ok ? `data-act="verify" data-game="${g}"` : 'disabled'}>Verify</button></div></div>`;
      };
      let body = '';
      if (t === 'games') {
        body = `<div class="lw-panel"><p class="lw-panel__h lw-panel__h--split">Game locations <button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="scan">${i('refresh', 13)} Rescan Steam</button></p>${loc('ut')}${loc('dr')}${loc('demo')}${row('Scan Steam when Underune starts', '', toggle(state.scanOnStart, 'set-scan', 'Scan Steam when Underune starts'))}</div>
          <div class="lw-panel"><p class="lw-panel__h">Deltarune Demo</p>
            ${row('Show the Deltarune Demo', 'The official free demo is kept separate from the full game: its own instances, mods and settings.', toggle(state.demoShow, 'set-demo-show', 'Show the Deltarune Demo'))}
            ${row('Use the demo when the full game is missing', 'Home shows the demo in the Deltarune slot (clearly labelled) until the full game is installed.', toggle(state.demoFallback, 'set-demo-fallback', 'Use the demo when the full game is missing'))}
            ${row('Get the demo', '', `<div class="lw-row-btns"><button class="lw-btn lw-btn--primary lw-btn--xs" data-act="toast" data-msg="Steam opens the free Deltarune Demo">Install via Steam</button><button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="toast" data-msg="Pick the demo folder" data-sub="It is verified like the full game.">Locate demo...</button></div>`)}</div>
          <div class="lw-panel"><p class="lw-panel__h">Launching</p>${row('Start Vanilla through Steam', 'Steam then tracks playtime and shows its overlay. Chapter selection needs a direct start, so with this on, Vanilla Deltarune opens the in-game chapter select.', toggle(state.viaSteam, 'set-steam', 'Start Vanilla through Steam'))}${row('Warn about shared saves', '', toggle(true, 'noop', 'Warn about shared saves'))}</div>`;
      } else if (t === 'appearance') {
        const accents = ['#8b5cf6', '#ec4899', '#f472b6', '#dc2626', '#6366f1', '#14b8a6'];
        body = `<div class="lw-panel"><p class="lw-panel__h">Theme</p><div class="lw-themes">${THEMES.map(([k, l]) => `<button class="lw-theme lw-theme--${k}${state.theme === k ? ' is-on' : ''}" data-act="theme" data-theme="${k}" aria-pressed="${state.theme === k}"><span class="lw-theme__sw"><i></i><i></i><i></i></span>${l}</button>`).join('')}</div></div>
          <div class="lw-panel"><p class="lw-panel__h">Accent &amp; effects</p>
            ${row('Accent color', 'Theme colour uses each theme\'s own accent.', `<div class="lw-accents"><button class="lw-accent lw-accent--theme${!state.accent ? ' is-on' : ''}" data-act="accent" data-c="" aria-label="Theme colour"></button>${accents.map((c) => `<button class="lw-accent${state.accent === c ? ' is-on' : ''}" style="--c:${c}" data-act="accent" data-c="${c}" aria-label="Accent ${c}"></button>`).join('')}</div>`)}
            ${row('Animations', 'Smooth transitions and hover effects.', toggle(state.animations, 'set-anim', 'Animations'))}
            ${row('Background glow', '', toggle(state.glow, 'set-glow', 'Background glow'))}</div>
          <div class="lw-panel"><p class="lw-panel__h">Game artwork</p><p class="lw-p lw-muted">By default Underune shows artwork from your own Steam client's cache (never bundled or downloaded). You can pick your own images instead.</p>${['UNDERTALE', 'DELTARUNE', 'DELTARUNE Demo'].map((n, k) => row(n, k < 2 ? 'From your Steam cache' : 'Generated artwork', '<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="toast" data-msg="Choose an image file">Choose image...</button>')).join('')}</div>`;
      } else {
        const sets = {
          general: ['General', [['Profile name', 'Shown on Home and in the sidebar.', '<span class="lw-input">Player</span>'], ['Language', 'Underune is English only today.', '<span class="lw-input">English</span>'], ['Start Underune when I sign in to Windows', '', toggle(false, 'noop', 'Start with Windows')], ['Desktop notifications', '', toggle(true, 'noop', 'Desktop notifications')], ['Minimize to the system tray', '', toggle(false, 'noop', 'Minimize to tray')], ['When I close the window', '', '<span class="lw-input">Quit Underune</span>']]],
          downloads: ['Downloads', [['Download folder', '', '<code>%APPDATA%\\Underune\\downloads</code>'], ['Downloads at the same time', '', '<span class="lw-input">2</span>'], ['Automatic retries', 'With growing waits between attempts.', '<span class="lw-input">3</span>'], ['Keep downloaded archives', 'Re-used instead of downloading again.', toggle(true, 'noop', 'Keep archives')], ['Download cache & temporary files', '', '<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="toast" data-msg="Cache cleared">Clear</button>']]],
          storage: ['Storage', [['Instances', 'Private game copies', '<b class="lw-num">1.0 GB</b>'], ['Mods', 'Installed mod files', '<b class="lw-num">6 MB</b>'], ['Downloads', 'Verified archives', '<b class="lw-num">6 MB</b>'], ['Backups', 'Original files and restore points', '<b class="lw-num">2 MB</b>']]],
          mods: ['Mod management', [['Default mod source', '', '<span class="lw-input">GameBanana</span>'], ['Check installed mods for updates', '', toggle(true, 'noop', 'Check for updates')], ['Always review before installing', '', toggle(true, 'noop', 'Review first')], ['Never install or run programs from mods', 'Executables and scripts in archives are always blocked.', toggle(true, 'noop', 'Block programs')], ['Restore points kept per instance', '', '<span class="lw-input">20</span>'], ['xdelta3 for special patches (optional)', 'Only needed for patches with secondary compression.', '<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="toast" data-msg="Choose xdelta3.exe">Choose...</button>']]],
          community: ['Community server', [['Server address', 'Underune only accepts https:// (or http://localhost).', '<span class="lw-input lw-input--wide">https://</span>'], ['Account', 'Register or sign in once a server is set.', '<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="toast" data-msg="Enter a server address first" data-kind="info">Sign in</button>']]],
          advanced: ['Logs & diagnostics', [['Logs', 'Copy or export for troubleshooting. Passwords and tokens are never logged.', '<div class="lw-row-btns"><button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="toast" data-msg="Logs copied">Copy</button><button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="toast" data-msg="Diagnostics exported">Export diagnostics</button></div>'], ['Developer mode', '', toggle(false, 'noop', 'Developer mode')], ['Data folder', '', '<code>%APPDATA%\\Underune</code>'], ['Settings file', 'Export, import or reset all preferences.', '<button class="lw-btn lw-btn--ghost lw-btn--xs" data-act="toast" data-msg="Settings exported">Export</button>']]],
        };
        const [h, rows] = sets[t];
        body = `<div class="lw-panel"><p class="lw-panel__h">${h}</p>${rows.map((r) => row(...r)).join('')}</div>`;
      }
      return `${topbar('settings')}<div class="lw-view lw-view--settings"><nav class="lw-subnav" aria-label="Settings sections">${tabs.map(([k, l, ic]) => `<button class="${t === k ? 'is-on' : ''}" data-act="settings-tab" data-tab="${k}">${i(ic, 15)} ${l}</button>`).join('')}</nav><div class="lw-settings-body">${body}</div></div>`;
    },

    about() {
      return `${topbar('about')}<div class="lw-view"><section class="lw-about"><img src="/images/logo.svg" alt="" width="96" height="96"/><h2>Underune</h2><p class="lw-muted">Launcher, mod manager, modpack installer and community hub for Undertale and Deltarune.</p>
        <div class="lw-row-btns lw-row-btns--center"><span class="lw-pill lw-pill--accent">Version 0.1.0</span><span class="lw-pill">Electron 45</span><span class="lw-pill">Windows x64</span></div>
        <div class="lw-about__grid">
          <div class="lw-panel"><p class="lw-panel__h">${i('shield', 16)} Promises</p><ul class="lw-bullets"><li>Your Steam installation is never modified.</li><li>No game files are distributed.</li><li>Nothing from a mod archive is ever run.</li><li>No invented download counts or badges.</li></ul></div>
          <div class="lw-panel"><p class="lw-panel__h">${i('users', 16)} Credits</p><p class="lw-p">Made by <b>Crumbs</b> and <b>21kid</b>.</p><p class="lw-p lw-muted">Undertale and Deltarune are trademarks of their respective owners. Underune is an unofficial tool.</p></div>
        </div></section></div>`;
    },
  };

  function dlText(d) {
    if (d.state === 'verifying') return 'Verifying checksum...';
    if (d.state === 'queued') return `Queued · ${d.total} MB`;
    if (d.state === 'paused') return `Paused · ${d.done.toFixed(1)} of ${d.total} MB`;
    const left = Math.max(0, (d.total - d.done) / d.speed);
    return `${d.done.toFixed(1)} of ${d.total} MB · ${d.speed.toFixed(1)} MB/s · ${Math.ceil(left)} s left`;
  }

  /* ---------------------------------------------------------------- modals */
  const emit = () => host.dispatchEvent(new CustomEvent('launcher:change', { detail: { screen: state.screen, scenario: state.scenario, theme: state.theme, modal: state.modal?.type || null }, bubbles: true }));
  function renderModal() {
    const m = state.modal;
    emit();
    if (!m) { overlay.innerHTML = ''; overlay.classList.remove('is-open'); return; }
    overlay.classList.add('is-open');
    let inner = '';
    if (m.type === 'chapter') {
      const g = m.game;
      const tName = m.inst ? instById(m.inst)?.name : g === 'demo' ? 'Vanilla' : targetName(g);
      const cards = [`<button class="lw-ch lw-ch--menu${m.pick === 'menu' ? ' is-on' : ''}" data-act="pick-chapter" data-v="menu">${m.pick === 'menu' ? `<span class="lw-ch__tick">${i('check', 12)}</span>` : ''}${i('monitorPlay', 24)}<small>In-game menu</small><b>Chapter select screen</b><i class="lw-pill lw-pill--accent">Opens the game's own menu</i></button>`]
        .concat(chaptersFor(g).map((c) => `<button class="lw-ch${m.pick === c.n ? ' is-on' : ''}" data-act="pick-chapter" data-v="${c.n}">${m.pick === c.n ? `<span class="lw-ch__tick">${i('check', 12)}</span>` : ''}<small>Chapter</small><strong>${c.n}</strong><b>${c.title ? esc(c.title) : 'Title not named in game data'}</b><i class="lw-pill lw-pill--ok">Available</i></button>`));
      inner = `<div class="lw-modal lw-modal--chapter" role="dialog" aria-modal="true" aria-label="Choose a chapter"><header><div><h3>Choose a chapter · ${g === 'demo' ? 'DELTARUNE Demo' : 'DELTARUNE'}</h3><p>For "${esc(tName)}". Chapters come from your installed ${g === 'demo' ? 'demo' : 'game (version 1.52)'}.</p></div><button class="lw-icon-btn" data-act="close" aria-label="Close">${i('x', 18)}</button></header>
        <div class="lw-ch-grid">${cards.join('')}</div>
        <div class="lw-note">${i('info', 16)}<div><b>How chapter launching works</b><span>Underune starts the chapter exactly the way Deltarune's own chapter select does (the chapter's data with the game's "launcher" flag), so music, saves and returning to the chapter select all behave normally.${g === 'demo' ? ' Only chapters contained in the installed demo are shown.' : ''}</span></div></div>
        <footer><button class="lw-btn lw-btn--ghost lw-btn--sm" data-act="close">Cancel</button><button class="lw-btn lw-btn--primary lw-btn--sm" data-act="apply-chapter">Use this chapter</button></footer></div>`;
    } else if (m.type === 'scan') {
      inner = `<div class="lw-modal lw-modal--scan" role="dialog" aria-modal="true" aria-label="Scanning Steam"><header><div><h3>${m.done ? 'Scan complete' : 'Scanning Steam...'}</h3><p>Every Steam library on every drive is checked. Nothing is changed.</p></div>${m.done ? `<button class="lw-icon-btn" data-act="close" aria-label="Close">${i('x', 18)}</button>` : ''}</header>
        <ol class="lw-scan">${m.steps.map((s, k) => `<li class="${k < m.at ? 'is-done' : k === m.at && !m.done ? 'is-run' : ''}"><span class="lw-scan__dot">${k < m.at ? i('check', 12) : ''}</span><div><b>${s[0]}</b><small>${k < m.at ? s[1] : k === m.at && !m.done ? 'Working...' : 'Waiting'}</small></div></li>`).join('')}</ol>
        ${m.done ? `<div class="lw-scan__result">${m.result}</div><footer><button class="lw-btn lw-btn--primary lw-btn--sm" data-act="close">Done</button></footer>` : ''}</div>`;
    } else if (m.type === 'new-instance') {
      const games = [['ut', 'UNDERTALE'], ['dr', 'DELTARUNE'], ['demo', 'DELTARUNE Demo']];
      inner = `<div class="lw-modal lw-modal--form" role="dialog" aria-modal="true" aria-label="Create instance"><header><div><h3>Create Instance</h3><p>A private copy of the game with its own mods and settings.</p></div><button class="lw-icon-btn" data-act="close" aria-label="Close">${i('x', 18)}</button></header>
        <label class="lw-field"><span>Name</span><input data-field="name" value="${esc(m.name)}" maxlength="40" /></label>
        <div class="lw-field"><span>Game</span><div class="lw-seg lw-seg--full">${games.map(([k, l]) => `<button class="${m.game === k ? 'is-on' : ''}" ${installed(k) ? `data-act="ni-game" data-g="${k}"` : 'disabled title="Not installed"'}>${!installed(k) ? i('lock', 12) : ''}${l}</button>`).join('')}</div></div>
        <div class="lw-field"><span>Saves</span><div class="lw-seg lw-seg--full"><button class="${m.saves === 'Separate saves' ? 'is-on' : ''}" data-act="ni-saves" data-v="Separate saves">Separate saves (recommended)</button><button class="${m.saves === 'Shared saves' ? 'is-on' : ''}" data-act="ni-saves" data-v="Shared saves">Shared with the original</button></div></div>
        ${m.game === 'ut' && m.saves === 'Separate saves' ? '<p class="lw-hint">Undertale instances need Steam running, and with separate saves only one runs at a time.</p>' : ''}
        <footer><button class="lw-btn lw-btn--ghost lw-btn--sm" data-act="close">Cancel</button><button class="lw-btn lw-btn--primary lw-btn--sm" data-act="create-instance" ${m.game && installed(m.game) ? '' : 'disabled'}>${i('plus', 14)} Create</button></footer></div>`;
    }
    overlay.innerHTML = inner;
    const first = overlay.querySelector('input, [data-act="apply-chapter"], [data-act="close"]');
    first?.focus({ preventScroll: true });
  }

  function startScan() {
    const s = sc();
    const apps = [s.ut && 'appmanifest_391540.acf (Undertale)', s.dr && 'appmanifest_1671210.acf (Deltarune)', s.demo && 'appmanifest_1690940.acf (Deltarune Demo)'].filter(Boolean);
    const steps = [
      ['Locate the Steam client', 'Found through the Windows registry: C:\\Program Files (x86)\\Steam'],
      ['Read library folders', 'libraryfolders.vdf lists 2 libraries: C:\\ and D:\\SteamLibrary'],
      ['Read app manifests', apps.length ? apps.join(' · ') : 'No Undertale or Deltarune manifests found'],
      ['Verify game files', apps.length ? 'Executables present, data.win headers match each game' : 'Nothing to verify'],
      ['Read versions from game data', [s.ut && 'Undertale 1.08', s.dr && 'Deltarune 1.52', s.demo && 'Deltarune Demo'].filter(Boolean).join(' · ') || '-'],
      ['Detect Deltarune chapters', s.dr ? '5 chapter folders with valid data' : s.demo ? '2 chapters in the demo' : 'Deltarune not installed'],
    ];
    const n = (s.ut ? 1 : 0) + (s.dr ? 1 : 0) + (s.demo ? 1 : 0);
    const result = n
      ? `${i('check', 16)}<span><b>${n} game${n > 1 ? 's' : ''} ready.</b> ${[s.ut ? 'UNDERTALE' : null, s.dr ? 'DELTARUNE' : null, s.demo ? 'DELTARUNE Demo' : null].filter(Boolean).join(', ')} verified${!s.dr && s.demo ? ' - full-game features stay locked until Deltarune is installed' : ''}.</span>`
      : `${i('info', 16)}<span><b>No games found.</b> Install Undertale or Deltarune through Steam, choose a folder manually, or get the free Deltarune Demo.</span>`;
    state.modal = { type: 'scan', steps, at: 0, done: false, result };
    renderModal();
    const tick = () => {
      if (!state.modal || state.modal.type !== 'scan') return;
      state.modal.at++;
      if (state.modal.at >= steps.length) state.modal.done = true;
      renderModal();
      if (!state.modal.done) setTimeout(tick, 420);
    };
    setTimeout(tick, 480);
  }

  /* ---------------------------------------------------------------- render */
  function render() {
    lw.dataset.theme = state.theme;
    lw.classList.toggle('no-anim', !state.animations);
    lw.classList.toggle('no-glow', !state.glow);
    if (state.accent) lw.style.setProperty('--l-primary', state.accent); else lw.style.removeProperty('--l-primary');
    renderSide();
    const shot = SHOTS[state.screen];
    main.classList.toggle('is-shot', !!shot);
    if (shot) {
      main.innerHTML = `<figure class="lw-shot"><img src="/screenshots/${shot[0]}" alt="${esc(shot[1])} (screenshot of the real Underune app)" loading="lazy" decoding="async" width="1221" height="890"/><figcaption>${i('check', 12)} Real screenshot</figcaption></figure>`;
    } else {
      const scrollTop = main.querySelector('.lw-view')?.scrollTop || 0;
      main.innerHTML = screens[state.screen]();
      const v = main.querySelector('.lw-view');
      if (v && state._keepScroll) v.scrollTop = scrollTop;
    }
    state._keepScroll = false;
    renderModal();
  }

  /* ---------------------------------------------------------------- downloads ticker */
  let ticker = null;
  let visible = false;
  new IntersectionObserver((en) => { visible = en[0].isIntersecting; }, { threshold: 0.25 }).observe(host);
  function ensureTicker() {
    if (ticker) return;
    ticker = setInterval(() => {
      // Only progress while someone can see it (Home or Downloads, window on screen).
      if (!visible || (state.screen !== 'downloads' && state.screen !== 'home')) return;
      const d = state.downloads.find((x) => x.state === 'active');
      if (!d) {
        const q = state.downloads.find((x) => x.state === 'queued' && x.auto);
        if (!q) return;
        q.state = 'active';
        q.speed = 0.9;
        if (state.screen === 'downloads') { state._keepScroll = true; render(); }
        return;
      }
      if (state.screen === 'home' && Math.random() < 0.88) return; // much slower on Home
      d.speed = Math.max(0.6, Math.min(2.4, d.speed + (Math.random() - 0.5) * 0.4));
      d.done = Math.min(d.total, d.done + d.speed * 0.25);
      if (d.done >= d.total) {
        d.state = 'verifying';
        setTimeout(() => {
          state.downloads = state.downloads.filter((x) => x !== d);
          state.completed.unshift({ name: d.name, from: d.from.split(' · ')[0], size: `${d.total} MB`, note: d.name.endsWith('.xdelta') ? 'Checked' : 'SHA-256 verified' });
          const next = state.downloads.find((x) => x.state === 'queued');
          if (next) next.auto = true;
          if (state.screen === 'downloads' || state.screen === 'home') { state._keepScroll = true; render(); }
          if (state.screen === 'downloads') toast(`${d.name} downloaded`, 'Checksum verified before completing.');
        }, 900);
      }
      host.querySelectorAll(`[data-dl-bar="${d.id}"]`).forEach((b) => (b.style.width = `${(d.done / d.total) * 100}%`));
      host.querySelectorAll(`[data-dl-text="${d.id}"]`).forEach((t) => (t.textContent = dlText(d)));
      if (d.state === 'verifying') host.querySelectorAll(`[data-dl="${d.id}"] .lw-bar`).forEach((b) => b.classList.add('is-verify'));
    }, 250);
  }

  /* ---------------------------------------------------------------- actions */
  const act = {
    go(el) {
      state.screen = el.dataset.to;
      if (el.dataset.tab && el.dataset.to === 'settings') state.settingsTab = el.dataset.tab;
      if (el.dataset.tab && el.dataset.to === 'games') state.gamesTab = el.dataset.tab;
      state.menu = null;
      render();
    },
    toast(el) { toast(el.dataset.msg, el.dataset.sub || '', el.dataset.kind || 'ok'); },
    noop(el) {
      const on = el.getAttribute('aria-checked') !== 'true';
      el.setAttribute('aria-checked', String(on));
      el.classList.toggle('is-on', on);
    },
    menu(el) {
      state.menu = state.menu === el.dataset.menu ? null : el.dataset.menu;
      state._keepScroll = true;
      render();
    },
    'pick-target'(el) {
      state.target[el.dataset.game] = el.dataset.value;
      state.menu = null;
      state._keepScroll = true;
      render();
    },
    launch(el) {
      const g = el.dataset.game;
      const target = el.dataset.inst || state.target[g];
      const key = `${g}:${target}`;
      const tName = target === 'vanilla' ? 'Vanilla' : instById(target)?.name;
      if (g === 'ut' && target !== 'vanilla' && Object.keys(state.running).some((k) => k.startsWith('ut:') && k !== 'ut:vanilla')) {
        toast('Another Undertale instance is running', 'Undertale instances with separate saves run one at a time.', 'info');
        return;
      }
      el.disabled = true;
      el.innerHTML = `<span class="lw-spin"></span> Starting...`;
      setTimeout(() => {
        const ch = g !== 'ut' ? chapterLabel(g) : '';
        state.running[key] = { label: GAME_INFO[g].name, target: tName + (ch && !el.dataset.inst ? ` · ${ch}` : '') };
        state.recent.unshift({ g, name: GAME_INFO[g].name, target: tName });
        const inst = instById(target);
        if (inst) inst.played = 'just now';
        state._keepScroll = true;
        render();
        toast(`${GAME_INFO[g].name} started`, g === 'ut' && target !== 'vanilla' ? `${tName} · Steam must be running for Undertale instances.` : `${tName}${ch ? ' · ' + ch : ''}`);
      }, 800);
    },
    stop(el) {
      const r = state.running[el.dataset.key];
      delete state.running[el.dataset.key];
      if (r) pushActivity(`${r.label} closed`, `${r.target} · stopped from Underune`);
      state._keepScroll = true;
      render();
    },
    chapter(el) {
      const g = el.dataset.game;
      const key = el.dataset.inst || chapterKey(g);
      state.modal = { type: 'chapter', game: g, inst: el.dataset.inst, key, pick: state.chapterOf[key] ?? (el.dataset.inst ? instById(el.dataset.inst)?.chapter || 'menu' : 'menu') };
      renderModal();
    },
    'pick-chapter'(el) {
      state.modal.pick = el.dataset.v === 'menu' ? 'menu' : Number(el.dataset.v);
      renderModal();
    },
    'apply-chapter'() {
      const m = state.modal;
      state.chapterOf[m.key] = m.pick;
      const inst = instById(m.key);
      if (inst) inst.chapter = m.pick === 'menu' ? null : m.pick;
      state.modal = null;
      state._keepScroll = true;
      render();
      const c = CHAPTERS.find((x) => x.n === m.pick);
      toast('Chapter saved', m.pick === 'menu' ? 'Launch opens the in-game chapter select.' : `Launch starts Chapter ${m.pick}${c?.title ? ' · ' + c.title : ''} directly.`);
    },
    close() { state.modal = null; renderModal(); },
    scan() { startScan(); },
    verify(el) {
      const g = el.dataset.game;
      el.disabled = true;
      el.innerHTML = '<span class="lw-spin"></span> Verifying...';
      setTimeout(() => { state._keepScroll = true; render(); toast(`${GAME_INFO[g].name} verified`, 'Executable, data.win and version checked.'); }, 900);
    },
    'games-tab'(el) { state.gamesTab = el.dataset.tab; render(); },
    'settings-tab'(el) { state.settingsTab = el.dataset.tab; render(); },
    'inst-filter'(el) { state.instFilter = el.dataset.f; render(); },
    'new-instance'() {
      const g = ['dr', 'ut', 'demo'].find((x) => installed(x));
      state.modal = { type: 'new-instance', name: `My ${g === 'ut' ? 'Undertale' : 'Deltarune'} Instance`, game: g, saves: 'Separate saves' };
      renderModal();
    },
    'ni-game'(el) { state.modal.game = el.dataset.g; state.modal.name = overlay.querySelector('[data-field="name"]').value; renderModal(); },
    'ni-saves'(el) { state.modal.saves = el.dataset.v; state.modal.name = overlay.querySelector('[data-field="name"]').value; renderModal(); },
    'create-instance'() {
      const m = state.modal;
      const name = (overlay.querySelector('[data-field="name"]').value || '').trim() || 'New Instance';
      const inst = { id: 'n' + Date.now(), name, game: m.game, saves: m.saves, mods: 0, size: m.game === 'ut' ? '155.5 MB' : m.game === 'dr' ? '848.6 MB' : '310.2 MB', played: 'never', chapter: null, busy: true, progress: 0 };
      state.instances.push(inst);
      state.modal = null;
      state.instFilter = 'all';
      state.screen = 'instances';
      render();
      const actId = pushActivity(`Creating instance "${name}"`, 'Copying game files...');
      const files = m.game === 'ut' ? 219 : 485;
      const iv = setInterval(() => {
        inst.progress = Math.min(100, inst.progress + 7 + Math.random() * 9);
        host.querySelectorAll(`[data-copy-bar="${inst.id}"]`).forEach((b) => (b.style.width = `${inst.progress}%`));
        if (inst.progress >= 100) {
          clearInterval(iv);
          inst.busy = false;
          const a = state.activity.find((x) => x.id === actId);
          if (a) a.sub = `Done · ${files} files copied`;
          state._keepScroll = true;
          render();
          toast(`Instance "${name}" created`, 'The original game was not changed.');
        }
      }, 160);
    },
    theme(el) { state.theme = el.dataset.theme; state._keepScroll = true; render(); },
    accent(el) { state.accent = el.dataset.c || null; state._keepScroll = true; render(); },
    'set-anim'() { state.animations = !state.animations; state._keepScroll = true; render(); },
    'set-glow'() { state.glow = !state.glow; state._keepScroll = true; render(); },
    'set-scan'() { state.scanOnStart = !state.scanOnStart; state._keepScroll = true; render(); },
    'set-steam'() { state.viaSteam = !state.viaSteam; state._keepScroll = true; render(); },
    'set-demo-show'() { state.demoShow = !state.demoShow; state._keepScroll = true; render(); },
    'set-demo-fallback'() { state.demoFallback = !state.demoFallback; state._keepScroll = true; render(); },
    'dl-pause'(el) { const d = state.downloads.find((x) => x.id === el.dataset.id); d.state = 'paused'; state._keepScroll = true; render(); },
    'dl-resume'(el) {
      state.downloads.forEach((x) => { if (x.state === 'active' && x.id !== el.dataset.id) x.state = 'paused'; });
      const d = state.downloads.find((x) => x.id === el.dataset.id);
      d.state = 'active';
      d.speed = d.speed || 1;
      state._keepScroll = true;
      render();
      ensureTicker();
    },
    'dl-cancel'(el) {
      state.downloads = state.downloads.filter((x) => x.id !== el.dataset.id);
      state._keepScroll = true;
      render();
      toast('Download cancelled', 'The partial file was deleted.', 'info');
    },
    'clear-completed'() { state.completed = []; state._keepScroll = true; render(); },
  };

  lw.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || !lw.contains(el)) {
      if (state.menu && !e.target.closest('.lw-menu')) { state.menu = null; state._keepScroll = true; render(); }
      if (e.target === overlay && state.modal && (state.modal.type !== 'scan' || state.modal.done)) { state.modal = null; renderModal(); }
      return;
    }
    if (state.menu && el.dataset.act !== 'menu' && el.dataset.act !== 'pick-target') state.menu = null;
    act[el.dataset.act]?.(el);
  });
  lw.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.modal && (state.modal.type !== 'scan' || state.modal.done)) { state.modal = null; renderModal(); }
      else if (state.menu) { state.menu = null; render(); }
    }
  });

  render();
  ensureTicker();

  const api = {
    go(screen) { if (screens[screen] || SHOTS[screen]) { state.screen = screen; state.modal = null; state.menu = null; render(); } },
    setScenario(s) {
      if (!SCENARIOS[s]) return;
      state.scenario = s;
      state.running = {};
      state.gamesTab = s === 'demo' ? 'demo' : 'ut';
      render();
    },
    setTheme(t) { state.theme = t; render(); },
    openChapter() { state.screen = 'home'; render(); act.chapter({ dataset: { game: drKey() } }); },
    openScan() { state.screen = 'games'; render(); startScan(); },
    openSettings(tab) { state.screen = 'settings'; state.settingsTab = tab; render(); },
    state,
  };
  host.underune = api;
  return api;
}
/* Made by Crumbs + 21kid */
