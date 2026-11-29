/**
 * Video players: a big play overlay on top of a native <video>, plus chapter and transcript buttons
 * (data-seek="seconds") that jump to a moment. Without JavaScript the native controls still work.
 */
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function initVideos() {
  const players = [...document.querySelectorAll('[data-video]')];
  if (!players.length) return;

  players.forEach((wrap) => {
    const video = wrap.querySelector('video');
    const overlay = wrap.querySelector('[data-video-play]');
    video.controls = false; // the overlay takes over until the first play
    wrap.classList.add('is-ready');

    const start = () => {
      video.controls = true;
      wrap.classList.add('is-playing');
      const p = video.play();
      if (p && p.catch) p.catch(() => { wrap.classList.remove('is-playing'); });
    };
    overlay.addEventListener('click', start);
    video.addEventListener('play', () => { wrap.classList.add('is-playing'); video.controls = true; });
    video.addEventListener('ended', () => {
      wrap.classList.remove('is-playing');
      video.controls = false;
      overlay.querySelector('small').textContent = 'Watch again · 1:26';
    });
    wrap.__seek = (t) => {
      if (video.readyState >= 1) video.currentTime = t;
      else video.addEventListener('loadedmetadata', () => { video.currentTime = t; }, { once: true });
      start();
    };
  });

  // Chapter/transcript buttons control the first player on the page.
  const main = players[0];
  const video = main.querySelector('video');
  const seekers = [...document.querySelectorAll('[data-seek]')];
  seekers.forEach((b) => {
    const t = Number(b.dataset.seek);
    const title = b.querySelector('b')?.textContent.trim() || b.closest('li')?.textContent.replace(/^\s*\d+:\d+\s*/, '').trim() || '';
    b.setAttribute('aria-label', `Play from ${fmt(t)}${title ? ': ' + title : ''}`);
    b.addEventListener('click', () => {
      main.__seek(t);
      main.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    });
  });

  // Highlight the chapter that is playing.
  const chapters = [...document.querySelectorAll('[data-video-chapters] [data-seek]')];
  if (chapters.length) {
    video.addEventListener('timeupdate', () => {
      let current = chapters[0];
      for (const c of chapters) if (video.currentTime + 0.2 >= Number(c.dataset.seek)) current = c;
      chapters.forEach((c) => {
        const on = c === current && !video.paused;
        c.classList.toggle('is-current', on);
        if (on) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
      });
    });
  }

  // Only one video plays at a time.
  document.addEventListener('play', (e) => {
    document.querySelectorAll('video').forEach((v) => { if (v !== e.target) v.pause(); });
  }, true);
}
/* Made by Crumbs + 21kid */
