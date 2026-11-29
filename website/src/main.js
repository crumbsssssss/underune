import '@fontsource-variable/outfit';
import '@fontsource-variable/inter';
import '@fontsource/pixelify-sans/500.css';
import './styles/base.css';
import './styles/themes.css';
import './styles/components.css';
import './styles/pages.css';
import './styles/launcher.css';
import { icon } from './icons.js';
import { initVideos } from './video.js';
import { initCountdown } from './countdown.js';
import { recordVisit, initStats } from './stats.js';
import { initThemePicker } from './theme.js';

document.documentElement.classList.add('js');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------ ambient pixel starfield */
function starfield() {
  const host = document.createElement('div');
  host.className = 'backdrop';
  host.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  host.append(canvas);
  const grain = document.createElement('div');
  grain.className = 'grain';
  grain.setAttribute('aria-hidden', 'true');
  document.body.prepend(host, grain);

  const ctx = canvas.getContext('2d');
  let stars = [];
  let w = 0;
  let h = 0;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const resize = () => {
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round((w * h) / 9000);
    stars = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      s: Math.random() < 0.08 ? 3 : Math.random() < 0.4 ? 2 : 1,
      a: 0.15 + Math.random() * 0.6,
      p: Math.random() * Math.PI * 2,
      v: 0.4 + Math.random() * 1.4,
      d: 0.15 + Math.random() * 0.6, // parallax depth
      c: Math.random() < 0.12 ? '#f5b942' : Math.random() < 0.2 ? '#9ef0ff' : '#e9e1ff',
    }));
  };
  let scrollY = window.scrollY;
  window.addEventListener('scroll', () => { scrollY = window.scrollY; }, { passive: true });
  const draw = (t) => {
    ctx.clearRect(0, 0, w, h);
    for (const st of stars) {
      const tw = reduceMotion ? 1 : 0.55 + 0.45 * Math.sin(st.p + (t / 1000) * st.v);
      ctx.globalAlpha = st.a * tw;
      ctx.fillStyle = st.c;
      const y = (((st.y - scrollY * st.d * 0.25) % h) + h) % h;
      ctx.fillRect(Math.round(st.x), Math.round(y), st.s, st.s);
    }
    if (!reduceMotion) requestAnimationFrame(draw);
  };
  resize();
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(resize, 150); });
  requestAnimationFrame(draw);
  if (reduceMotion) window.addEventListener('scroll', () => requestAnimationFrame(draw), { passive: true });
}

/* ------------------------------------------------------------ header & mobile menu */
function header() {
  const el = document.querySelector('[data-header]');
  if (!el) return;
  const onScroll = () => el.classList.toggle('is-scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  const btn = el.querySelector('[data-menu-toggle]');
  const menu = el.querySelector('[data-mobile-menu]');
  const set = (open) => {
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    menu.hidden = !open;
    el.classList.toggle('is-open', open);
    document.body.style.overflow = open ? 'hidden' : '';
  };
  btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { set(false); btn.focus(); } });
  window.matchMedia('(min-width: 1081px)').addEventListener('change', (m) => { if (m.matches) set(false); });
}

/* ------------------------------------------------------------ reveal on scroll */
function reveal() {
  const items = document.querySelectorAll('[data-reveal]');
  // No observer, reduced motion, or a page opened in a background tab (where observers don't run
  // until it is shown): show everything immediately instead of risking invisible content.
  if (!('IntersectionObserver' in window) || reduceMotion || document.visibilityState === 'hidden') {
    items.forEach((n) => n.classList.add('is-in'));
    return;
  }
  // Whatever is on screen at load animates in right away, without waiting for the observer.
  const vh = window.innerHeight;
  items.forEach((n) => { if (n.getBoundingClientRect().top < vh) setTimeout(() => n.classList.add('is-in'), 30); });
  let alive = false;
  // Safety net: if the observer never reports (some embedded/headless browsers), show everything.
  setTimeout(() => { if (!alive) items.forEach((n) => n.classList.add('is-in')); }, 2500);
  const io = new IntersectionObserver((entries) => {
    alive = true;
    for (const e of entries) {
      if (e.isIntersecting) {
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  items.forEach((n) => io.observe(n));
  // stagger children of [data-stagger]
  document.querySelectorAll('[data-stagger]').forEach((group) => {
    [...group.children].forEach((c, k) => c.style.setProperty('--delay', `${k * 0.07}s`));
  });
}

/* ------------------------------------------------------------ cursor-following card glow */
function cardGlow() {
  if (window.matchMedia('(hover: none)').matches) return;
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.('.card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });
}

/* ------------------------------------------------------------ toast */
let toastHost;
export function toast(msg) {
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.className = 'toast-host';
    toastHost.setAttribute('role', 'status');
    toastHost.setAttribute('aria-live', 'polite');
    document.body.append(toastHost);
  }
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `${icon('check', { size: 16 })}<span></span>`;
  t.querySelector('span').textContent = msg;
  toastHost.append(t);
  setTimeout(() => { t.classList.add('is-out'); setTimeout(() => t.remove(), 300); }, 2400);
}

/* ------------------------------------------------------------ copy buttons */
function copyButtons() {
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy]');
    if (!btn) return;
    const text = btn.dataset.copy || btn.closest('.codeblock')?.querySelector('code')?.textContent || '';
    try {
      await navigator.clipboard.writeText(text.trim());
    } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text.trim() });
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    btn.classList.add('is-copied');
    const label = btn.querySelector('span');
    const before = label?.textContent;
    if (label) label.textContent = 'Copied';
    toast('Copied to clipboard');
    setTimeout(() => { btn.classList.remove('is-copied'); if (label) label.textContent = before; }, 1800);
  });
}

/* ------------------------------------------------------------ screenshot lightbox */
function lightbox() {
  document.addEventListener('click', (e) => {
    const fig = e.target.closest('[data-zoom]');
    if (!fig) return;
    e.preventDefault();
    const img = fig.querySelector('img');
    const src = fig.dataset.zoom || img.currentSrc || img.src;
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', img.alt);
    box.innerHTML = `<button class="lightbox__close" type="button" aria-label="Close">${icon('x', { size: 20 })}</button><img alt=""><p class="lightbox__cap"></p>`;
    box.querySelector('img').src = src;
    box.querySelector('img').alt = img.alt;
    box.querySelector('.lightbox__cap').textContent = fig.querySelector('figcaption')?.textContent || img.alt;
    const prevFocus = document.activeElement;
    const close = () => {
      box.classList.remove('is-open');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => box.remove(), 300);
      document.body.style.overflow = '';
      prevFocus?.focus?.();
    };
    const onKey = (ev) => { if (ev.key === 'Escape') close(); };
    box.addEventListener('click', (ev) => { if (ev.target === box || ev.target.closest('.lightbox__close')) close(); });
    document.addEventListener('keydown', onKey);
    document.body.append(box);
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => box.classList.add('is-open'));
    box.querySelector('.lightbox__close').focus();
  });
  document.addEventListener('keydown', (e) => {
    const fig = e.target.closest?.('[data-zoom]');
    if (fig && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fig.click(); }
  });
}

/* ------------------------------------------------------------ animated <details> */
function accordions() {
  document.querySelectorAll('.faq details').forEach((d) => {
    const summary = d.querySelector('summary');
    const body = d.querySelector('.faq__body');
    summary.addEventListener('click', (e) => {
      if (reduceMotion) return;
      e.preventDefault();
      if (d.open) {
        const h = body.offsetHeight;
        body.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' }).onfinish = () => { d.open = false; };
      } else {
        d.open = true;
        const h = body.offsetHeight;
        body.animate([{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.22,1,.36,1)' });
      }
    });
  });
  // Open a question linked by hash (e.g. /faq/#smartscreen)
  if (location.hash) {
    const target = document.querySelector(location.hash);
    if (target?.tagName === 'DETAILS') target.open = true;
  }
}

/* ------------------------------------------------------------ pixel text box typewriter */
function typewriters() {
  document.querySelectorAll('[data-typewriter]').forEach((box) => {
    const lines = [...box.querySelectorAll('.textbox__line')];
    const texts = lines.map((l) => l.textContent);
    if (reduceMotion) return;
    lines.forEach((l) => { l.dataset.full = l.textContent; l.textContent = ''; });
    const caret = document.createElement('span');
    caret.className = 'textbox__caret';
    const run = () => {
      let li = 0;
      let ci = 0;
      const step = () => {
        if (li >= lines.length) { lines[lines.length - 1].append(caret); return; }
        const line = lines[li];
        line.textContent = texts[li].slice(0, ++ci);
        line.append(caret);
        if (ci >= texts[li].length) { li++; ci = 0; setTimeout(step, 380); } else setTimeout(step, /[,.]/.test(texts[li][ci - 1]) ? 160 : 28);
      };
      step();
    };
    let alive = false;
    const io = new IntersectionObserver((en) => { alive = true; if (en[0].isIntersecting) { io.disconnect(); run(); } }, { threshold: 0.6 });
    io.observe(box);
    setTimeout(() => { if (!alive) { io.disconnect(); lines.forEach((l, k) => (l.textContent = texts[k])); } }, 2500);
  });
}

/* ------------------------------------------------------------ hero window tilt */
function heroTilt() {
  const wrap = document.querySelector('[data-tilt]');
  if (!wrap || reduceMotion) return;
  const update = () => {
    const r = wrap.getBoundingClientRect();
    const vh = window.innerHeight;
    const p = Math.min(1, Math.max(0, 1 - (r.top - vh * 0.12) / (vh * 0.7)));
    wrap.style.setProperty('--tilt', `${(1 - p) * 14}deg`);
    wrap.style.setProperty('--lift', `${(1 - p) * 30}px`);
    wrap.style.setProperty('--sc', `${0.94 + p * 0.06}`);
  };
  update();
  window.addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
  window.addEventListener('resize', update);
}

/* ------------------------------------------------------------ launcher previews */
async function launchers() {
  const hosts = document.querySelectorAll('[data-launcher]');
  if (!hosts.length) return;
  const { mountLauncher } = await import('./launcher.js');
  hosts.forEach((h) => mountLauncher(h));

  // Preview page controls
  const main = document.querySelector('[data-launcher="full"]');
  if (!main) return;
  const api = main.underune;
  const tabs = document.querySelectorAll('[data-go]');
  const scen = document.querySelectorAll('[data-scenario]');
  tabs.forEach((b) => b.addEventListener('click', () => {
    const go = b.dataset.go;
    if (go === 'chapter') api.openChapter();
    else if (go === 'scan') api.openScan();
    else if (go === 'themes') api.openSettings('appearance');
    else if (go === 'settings') api.openSettings('games');
    else api.go(go);
    if (window.innerWidth < 900) main.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
  }));
  scen.forEach((b) => b.addEventListener('click', () => api.setScenario(b.dataset.scenario)));
  main.addEventListener('launcher:change', (e) => {
    const { screen, scenario, modal } = e.detail;
    tabs.forEach((b) => {
      const g = b.dataset.go;
      const on = (modal === 'chapter' && g === 'chapter') || (modal === 'scan' && g === 'scan') || (!modal || modal === 'new-instance') && (g === screen || (g === 'themes' && screen === 'settings' && api.state.settingsTab === 'appearance') || (g === 'settings' && screen === 'settings' && api.state.settingsTab !== 'appearance'));
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    scen.forEach((b) => {
      const on = b.dataset.scenario === scenario;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  });
  api.go(api.state.screen); // emit initial state
  const params = new URLSearchParams(location.search);
  if (params.get('screen')) api.go(params.get('screen'));
}

/* ------------------------------------------------------------ download links */
function downloads() {
  if (document.documentElement.dataset.download !== 'ready') return;
  document.querySelectorAll('[data-download-link]').forEach((a) => {
    a.addEventListener('click', () => {
      if (a.classList.contains('is-locked')) return; // release countdown still running
      // Same-origin files download directly; tell the user where to go next.
      setTimeout(() => toast('Download started - see the installation guide for the next steps'), 400);
    });
  });
}

starfield();
header();
reveal();
cardGlow();
copyButtons();
lightbox();
accordions();
typewriters();
heroTilt();
recordVisit();
initThemePicker();
initCountdown();
initStats();
downloads();
initVideos();
launchers();
/* Made by Crumbs + 21kid */
