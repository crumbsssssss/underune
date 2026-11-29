/**
 * GET /api/release-status - is the installer download on GitHub live yet?
 * The browser can't check github.com itself (cross-site), so this asks GitHub from the server.
 * The countdown only unlocks the Download buttons once this says "ready", so nobody gets a broken link
 * if GitHub's scheduled publish runs a few minutes late.
 */
const URL_ = 'https://github.com/crumbsssssss/underune/releases/download/v0.1.0/Underune-Setup-0.1.0.exe';

export async function onRequestGet() {
  let ready = false;
  let code = 0;
  try {
    const r = await fetch(URL_, { method: 'HEAD', redirect: 'manual', cf: { cacheTtl: 0 } });
    code = r.status;
    ready = r.status === 302 || r.status === 301 || r.status === 200;
  } catch { /* treat as not ready */ }
  return Response.json({ ready, code }, { headers: { 'Cache-Control': 'public, max-age=15' } });
}
/* Made by Crumbs + 21kid */
