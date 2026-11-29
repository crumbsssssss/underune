/**
 * Official release countdown.
 * Before the release moment (release.json -> "releaseAt", one fixed time for every visitor):
 *  - countdown tiles ([data-countdown]) and the site-wide bar ([data-launch-bar]) are shown,
 *  - every Download button ([data-download-link]) is locked and leads to the countdown instead.
 * At zero everything unlocks by itself - no redeploy needed. The clock is corrected with the
 * server's Date header so a wrong PC clock doesn't open (or delay) the release.
 */
const pad = (n) => String(n).padStart(2, '0');

export function initCountdown() {
  const meta = document.querySelector('meta[name="underune:release-at"]');
  const releaseAt = Date.parse(meta?.content || '');
  if (!releaseAt) return;

  let offset = 0; // server time - local time
  const now = () => Date.now() + offset;
  if (now() >= releaseAt) return; // already released: page stays as built

  const root = document.documentElement;
  const links = [...document.querySelectorAll('[data-download-link]')];
  const original = links.map((a) => ({ href: a.getAttribute('href'), sub: a.querySelector('.btn__sub')?.textContent, title: a.getAttribute('title') }));
  const boxes = [...document.querySelectorAll('[data-countdown]')];
  const bar = document.querySelector('[data-launch-bar]');
  const inline = [...document.querySelectorAll('[data-cd-inline]')];
  const countdownHref = document.getElementById('countdown') ? '#countdown' : '/download/#countdown';

  // Local date/time of the release in the visitor's own time zone.
  const whenText = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(releaseAt);
  document.querySelectorAll('[data-cd-when]').forEach((t) => (t.textContent = whenText));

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

  const unlock = () => {
    root.classList.remove('prelaunch');
    boxes.forEach((b) => (b.hidden = true));
    links.forEach((a, k) => {
      a.setAttribute('href', original[k].href);
      a.removeAttribute('aria-disabled');
      if (original[k].title) a.setAttribute('title', original[k].title); else a.removeAttribute('title');
      a.classList.remove('is-locked');
      const sub = a.querySelector('.btn__sub');
      if (sub && original[k].sub != null) sub.textContent = original[k].sub;
    });
    if (bar) {
      bar.classList.add('is-live');
      bar.querySelector('a')?.setAttribute('href', '/download/');
      const text = bar.querySelector('[data-launch-text]');
      if (text) text.textContent = 'Underune is out now — free download for Windows';
    }
  };

  let timer;
  const tick = () => {
    const left = releaseAt - now();
    if (left <= 0) { clearInterval(timer); unlock(); return; }
    const s = Math.floor(left / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const hms = `${pad(h)}:${pad(m)}:${pad(sec)}`;
    document.querySelectorAll('[data-cd="h"]').forEach((e) => (e.textContent = pad(h)));
    document.querySelectorAll('[data-cd="m"]').forEach((e) => (e.textContent = pad(m)));
    document.querySelectorAll('[data-cd="s"]').forEach((e) => (e.textContent = pad(sec)));
    inline.forEach((e) => (e.textContent = hms));
    links.forEach((a) => {
      const sub = a.querySelector('.btn__sub');
      if (sub) sub.textContent = `Releases in ${hms}`;
    });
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

  // Clicking a locked button explains instead of silently jumping.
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
