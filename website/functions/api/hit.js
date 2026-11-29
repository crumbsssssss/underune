/**
 * POST /api/hit - counts one anonymous page view (and a "visit" for the first page of a browser session).
 * Stored per hour in the D1 database bound as STATS. No cookies, no IP addresses, no user agents are stored:
 * a row is just { hour, views, visits }.
 */
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless|lighthouse|pingdom|monitor|curl|wget|python|node-fetch/i;

export async function onRequestPost({ request, env }) {
  if (!env.STATS) return new Response(null, { status: 204 });

  // Only count real page loads from this site.
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  if ((origin && new URL(origin).host !== url.host) || (site && site !== 'same-origin')) return new Response(null, { status: 204 });
  if (BOT.test(request.headers.get('User-Agent') || '')) return new Response(null, { status: 204 });

  let visit = 0;
  try {
    const body = await request.json();
    visit = body && body.v === 1 ? 1 : 0;
  } catch { /* empty or invalid body: count the view only */ }

  const hour = Math.floor(Date.now() / 3_600_000);
  const writes = [
    env.STATS.prepare(
      'INSERT INTO hourly (hour, views, visits) VALUES (?1, 1, ?2) ON CONFLICT(hour) DO UPDATE SET views = views + 1, visits = visits + ?2',
    ).bind(hour, visit),
  ];
  // Keep the table tiny: occasionally drop anything older than 48 hours.
  if (Math.random() < 0.02) writes.push(env.STATS.prepare('DELETE FROM hourly WHERE hour < ?1').bind(hour - 48));
  await env.STATS.batch(writes);

  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
/* Made by Crumbs + 21kid */
