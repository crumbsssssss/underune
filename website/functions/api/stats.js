/**
 * GET /api/stats - visits and page views per hour for the last 24 hours (current hour included).
 * Hours are UTC epoch hours; the page converts them to each visitor's local time.
 */
export async function onRequestGet({ env }) {
  const now = Math.floor(Date.now() / 3_600_000);
  const first = now - 23;
  const rows = new Map();
  if (env.STATS) {
    const { results } = await env.STATS.prepare('SELECT hour, views, visits FROM hourly WHERE hour >= ?1 AND hour <= ?2')
      .bind(first, now)
      .all();
    for (const r of results || []) rows.set(r.hour, r);
  }
  const hours = [];
  for (let h = first; h <= now; h++) {
    const r = rows.get(h);
    hours.push({ start: new Date(h * 3_600_000).toISOString(), views: r ? r.views : 0, visits: r ? r.visits : 0 });
  }
  const sum = (k) => hours.reduce((n, h) => n + h[k], 0);
  return Response.json(
    { generatedAt: new Date().toISOString(), hours, totals: { views: sum('views'), visits: sum('visits') }, available: !!env.STATS },
    { headers: { 'Cache-Control': 'public, max-age=30' } },
  );
}
/* Made by Crumbs + 21kid */
