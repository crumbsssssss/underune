/**
 * Live stats: records one anonymous page view per page load (POST /api/hit) and draws the
 * "visits in the last 24 hours" bar chart from GET /api/stats. Hours are shown in the visitor's local time.
 * No cookies: a sessionStorage flag only marks the first page of a browser session as a "visit".
 */
const SVG = 'http://www.w3.org/2000/svg';
const fmtHour = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const fmtNum = new Intl.NumberFormat();

export function recordVisit() {
  if (location.hostname !== 'underune.pages.dev') return; // only the real site counts (not local builds or preview deploys)
  let first = 0;
  try {
    if (!sessionStorage.getItem('underune:visit')) { sessionStorage.setItem('underune:visit', '1'); first = 1; }
  } catch { /* storage blocked: count the view only */ }
  const body = JSON.stringify({ v: first });
  try {
    if (navigator.sendBeacon) navigator.sendBeacon('/api/hit', new Blob([body], { type: 'application/json' }));
    else fetch('/api/hit', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } });
  } catch { /* counting must never break the page */ }
}

export function initStats() {
  const host = document.querySelector('[data-stats]');
  if (!host) return;
  const chart = host.querySelector('[data-stats-chart]');
  const tip = host.querySelector('[data-stats-tip]');
  const tableBody = host.querySelector('[data-stats-table] tbody');
  const status = host.querySelector('[data-stats-status]');
  const nums = {
    visits: host.querySelector('[data-stat="visits"]'),
    views: host.querySelector('[data-stat="views"]'),
    hour: host.querySelector('[data-stat="hour"]'),
    peak: host.querySelector('[data-stat="peak"]'),
  };
  let data = null;

  const draw = () => {
    if (!data) return;
    const hours = data.hours;
    const W = Math.max(280, chart.clientWidth);
    const H = W < 520 ? 180 : 230;
    const pad = { t: 14, r: 8, b: 26, l: 34 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const max = Math.max(...hours.map((h) => h.visits));
    const top = niceMax(max);
    const slot = pw / hours.length;
    const bw = Math.max(3, Math.min(22, slot - 2)); // thin marks, >= 2px gap between bars
    const y = (v) => pad.t + ph - (v / top) * ph;

    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('aria-hidden', 'true');

    // recessive grid + y labels (3 lines)
    for (let k = 0; k <= 3; k++) {
      const v = (top / 3) * k;
      const gy = y(v);
      line(svg, pad.l, gy, W - pad.r, gy, k === 0 ? 'stats__base' : 'stats__grid');
      text(svg, pad.l - 8, gy + 4, fmtNum.format(Math.round(v)), 'stats__ylab', 'end');
    }

    hours.forEach((h, i) => {
      const cx = pad.l + slot * i + slot / 2;
      const isNow = i === hours.length - 1;
      if (h.visits > 0) {
        const bh = Math.max(2, (h.visits / top) * ph);
        const x = cx - bw / 2;
        const yb = pad.t + ph;
        const r = Math.min(4, bw / 2, bh);
        const p = document.createElementNS(SVG, 'path');
        p.setAttribute('d', `M${x},${yb} V${yb - bh + r} Q${x},${yb - bh} ${x + r},${yb - bh} H${x + bw - r} Q${x + bw},${yb - bh} ${x + bw},${yb - bh + r} V${yb} Z`);
        p.setAttribute('class', isNow ? 'stats__bar stats__bar--now' : 'stats__bar');
        p.dataset.i = i;
        svg.append(p);
      }
      // x labels every 4 hours + "now"
      if (isNow) text(svg, cx, H - 6, 'now', 'stats__xlab stats__xlab--now', 'middle');
      else if ((hours.length - 1 - i) % 4 === 0 && i > 1) text(svg, cx, H - 6, fmtHour.format(new Date(h.start)), 'stats__xlab', 'middle');
      // hit target: the whole column, wider than the mark
      const hit = document.createElementNS(SVG, 'rect');
      hit.setAttribute('x', pad.l + slot * i);
      hit.setAttribute('y', pad.t);
      hit.setAttribute('width', slot);
      hit.setAttribute('height', ph);
      hit.setAttribute('class', 'stats__hit');
      hit.dataset.i = i;
      svg.append(hit);
    });

    chart.replaceChildren(svg);
    chart.classList.toggle('is-empty', max === 0);

    svg.addEventListener('pointermove', (e) => {
      const t = e.target.closest('[data-i]');
      if (!t) return hide();
      const i = Number(t.dataset.i);
      const h = hours[i];
      const start = new Date(h.start);
      const end = new Date(start.getTime() + 3_600_000);
      tip.innerHTML = `<b>${fmtHour.format(start)}–${fmtHour.format(end)}${i === hours.length - 1 ? ' · now' : ''}</b><span><i class="stats__swatch"></i>${fmtNum.format(h.visits)} visit${h.visits === 1 ? '' : 's'}</span><span>${fmtNum.format(h.views)} page view${h.views === 1 ? '' : 's'}</span>`;
      tip.hidden = false;
      const cr = chart.getBoundingClientRect();
      const cx = pad.l + slot * i + slot / 2;
      const left = Math.min(Math.max(cx, 70), cr.width - 70);
      tip.style.left = `${left}px`;
      tip.style.top = `${Math.max(0, y(h.visits) - 8)}px`;
      svg.querySelectorAll('.stats__hit').forEach((r) => r.classList.toggle('is-hover', r === t || r.dataset.i === t.dataset.i));
    });
    svg.addEventListener('pointerleave', hide);
  };
  const hide = () => { tip.hidden = true; chart.querySelectorAll('.is-hover').forEach((r) => r.classList.remove('is-hover')); };

  const render = () => {
    const hours = data.hours;
    const last = hours[hours.length - 1];
    const peak = hours.reduce((a, b) => (b.visits > a.visits ? b : a), hours[0]);
    nums.visits.textContent = fmtNum.format(data.totals.visits);
    nums.views.textContent = fmtNum.format(data.totals.views);
    nums.hour.textContent = fmtNum.format(last.visits);
    nums.peak.textContent = peak.visits ? fmtHour.format(new Date(peak.start)) : '—';
    tableBody.replaceChildren(...hours.map((h) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${fmtHour.format(new Date(h.start))}</td><td>${fmtNum.format(h.visits)}</td><td>${fmtNum.format(h.views)}</td>`;
      return tr;
    }));
    status.textContent = `Updated ${fmtHour.format(new Date(data.generatedAt))}`;
    draw();
  };

  const load = async () => {
    try {
      const r = await fetch('/api/stats', { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      data = await r.json();
      host.classList.remove('is-offline');
      render();
    } catch {
      host.classList.add('is-offline');
      status.textContent = 'Live stats are only available on the published site.';
    }
  };

  host.querySelector('[data-stats-toggle]')?.addEventListener('click', (e) => {
    const table = host.querySelector('[data-stats-table]');
    table.hidden = !table.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!table.hidden));
    e.currentTarget.textContent = table.hidden ? 'Show as table' : 'Hide table';
  });

  let rt;
  new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(draw, 80); }).observe(chart);
  load();
  setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60_000);
}

function niceMax(v) {
  if (v <= 3) return 3;
  const step = 10 ** Math.floor(Math.log10(v / 3));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step * 3 >= v) return m * step * 3;
  return v;
}
function line(svg, x1, y1, x2, y2, cls) {
  const l = document.createElementNS(SVG, 'line');
  Object.entries({ x1, y1, x2, y2 }).forEach(([k, v]) => l.setAttribute(k, v));
  l.setAttribute('class', cls);
  svg.append(l);
}
function text(svg, x, y, s, cls, anchor) {
  const t = document.createElementNS(SVG, 'text');
  t.setAttribute('x', x);
  t.setAttribute('y', y);
  t.setAttribute('text-anchor', anchor);
  t.setAttribute('class', cls);
  t.textContent = s;
  svg.append(t);
}
/* Made by Crumbs + 21kid */
