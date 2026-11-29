/**
 * Official release countdown.
 * Before the release moment (release.json -> "releaseAt", one fixed time for every visitor):
 *  - countdown tiles ([data-countdown]) and the site-wide bar ([data-launch-bar]) are shown,
 *  - every Download button ([data-download-link]) is locked and leads to the countdown instead.
 * At zero the site asks /api/release-status whether the GitHub download is live yet (the GitHub release
 * is published by a scheduled workflow that can run a few minutes late) and unlocks as soon as it is.
 * The clock is corrected with the server's Date header so a wrong PC clock doesn't change anything.
 */
const pad = (n) => String(n).padStart(2, '0');

async function githubReady() {
  try {
    const r = await fetch('/api/release-status', { cache: 'no-store' });
    if (!r.ok) return true; // no status endpoint (local build): don't block
    return !!(await r.json()).ready;
  } catch {
    return true;
  }
}

export function initCountdown() {
  const meta = document.querySelector('meta[name="underune:release-at"]');
  const releaseAt = Date.parse(meta?.content || '');
  if (!releaseAt) return;

  let offset = 0; // server time - local time
  const now = () => Date.now() + offset;

  const root = document.documentElement;
  const links = [...document.querySelectorAll('[data-download-link]')];
  const original = links.map((a) => ({ href: a.getAttribute('href'), sub: a.querySelector('.btn__sub')?.textContent, title: a.getAttribute('title') }));
  const boxes = [...document.querySelectorAll('[data-countdown]')];
  const bar = document.querySelector('[data-launch-bar]');
  const barText = bar?.querySelector('[data-launch-text]');
  const inline = [...document.querySelectorAll('[data-cd-inline]')];
  const countdownHref = document.getElementById('countdown') ? '#countdown' : '/download/#countdown';
  const whenText = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(releaseAt);
  document.querySelectorAll('[data-cd-when]').forEach((t) => (t.textContent = whenText));

  const setSubs = (text) => links.forEach((a) => { const s = a.querySelector('.btn__sub'); if (s) s.textContent = text; });

  const lock = () => {
    root.classList.add('prelaunch');
    boxes.forEach((b) => (b.hidden = false));
    if (bar) bar.hidden = false;
    links.forEach((a) => {
      a.setAttribute('href', countdownHref);
      a.setAttribute('aria-disabled', 'true');
      a.setAttribute('title', `Downloads open ${whenText}`);
      a.classList.add('is-locked');
      a.removeAttribute('download');
    });
  };

  const unlock = () => {
    root.classList.remove('prelaunch', 'finishing');
    boxes.forEach((b) => (b.hidden = true));
    links.forEach((a, k) => {
      a.setAttribute('href', original[k].href);
      a.removeAttribute('aria-disabled');
      if (original[k].title) a.setAttribute('title', original[k].title); else a.removeAttribute('title');
      a.classList.remove('is-locked');
      const sub = a.querySelector('.btn__sub');
      if (sub && original[k].sub != null) sub.textContent = original[k].sub;
    });
    if (bar && !bar.hidden) {
      bar.classList.add('is-live');
      bar.querySelector('a')?.setAttribute('href', '/download/');
      if (barText) barText.textContent = 'Underune is out now — free download for Windows';
    }
  };

  // Countdown reached zero: wait for the GitHub download to be live, then unlock.
  let waiting = false;
  const finishing = async () => {
    if (waiting) return;
    waiting = true;
    root.classList.add('finishing');
    inline.forEach((e) => (e.textContent = '00:00:00'));
    document.querySelectorAll('[data-cd]').forEach((e) => (e.textContent = '00'));
    if (barText) barText.textContent = 'Release going live — downloads open in a moment';
    setSubs('Opening any second…');
    while (!(await githubReady())) await new Promise((r) => setTimeout(r, 15000));
    unlock();
  };

  // Already past the release time when the page opened.
  if (now() >= releaseAt) {
    githubReady().then((ready) => { if (!ready) { lock(); finishing(); } });
    return;
  }

  lock();
  let timer;
  const tick = () => {
    const left = releaseAt - now();
    if (left <= 0) { clearInterval(timer); finishing(); return; }
    const s = Math.floor(left / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const hms = `${pad(h)}:${pad(m)}:${pad(sec)}`;
    document.querySelectorAll('[data-cd="h"]').forEach((e) => (e.textContent = pad(h)));
    document.querySelectorAll('[data-cd="m"]').forEach((e) => (e.textContent = pad(m)));
    document.querySelectorAll('[data-cd="s"]').forEach((e) => (e.textContent = pad(sec)));
    inline.forEach((e) => (e.textContent = hms));
    setSubs(`Releases in ${hms}`);
  };
  tick();
  timer = setInterval(tick, 250);

  // Correct for a wrong local clock using the server's time (one small HEAD request).
  fetch('/favicon.svg', { method: 'HEAD', cache: 'no-store' })
    .then((r) => {
      const server = Date.parse(r.headers.get('Date') || '');
      if (server) { offset = server - Date.now(); tick(); }
    })
    .catch(() => {});

  // Clicking a locked button scrolls to the countdown instead of silently jumping.
  links.forEach((a) => a.addEventListener('click', (e) => {
    if (!a.classList.contains('is-locked')) return;
    const target = document.getElementById('countdown');
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.remove('is-pinged');
      void target.offsetWidth;
      target.classList.add('is-pinged');
    }
  }));
}
/* Made by Crumbs + 21kid */
