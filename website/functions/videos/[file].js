/**
 * Cloudflare Pages Function: adds HTTP range support (206 Partial Content) to the videos.
 * Pages serves static files whole (200) and ignores "Range", which makes <video> unseekable:
 * chapters and the timeline wouldn't work. This streams just the requested bytes of the same
 * static file. It only runs for the paths listed in public/_routes.json.
 */
import sizes from '../_lib/video-sizes.json';

export async function onRequestGet({ request, next }) {
  const res = await next(); // the static file
  const range = request.headers.get('Range');
  // The static response has no Content-Length here, so the build records each video's size.
  const size = Number(res.headers.get('Content-Length')) || sizes[new URL(request.url).pathname] || 0;

  if (res.status !== 200 || !res.body || !size) return withRanges(res);
  if (!range) return withRanges(res);

  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) return withRanges(res);
  let start;
  let end;
  if (m[1] === '') { // suffix: last N bytes
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) {
    res.body.cancel();
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes' } });
  }

  const length = end - start + 1;
  const { readable, writable } = new FixedLengthStream(length);
  sliceInto(res.body, writable, start, end);

  const headers = new Headers(res.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(length));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(readable, { status: 206, headers });
}

export async function onRequestHead({ next }) {
  return withRanges(await next());
}

function withRanges(res) {
  const r = new Response(res.body, res);
  r.headers.set('Accept-Ranges', 'bytes');
  return r;
}

/** Copies bytes [start, end] of the source stream into the destination, then stops reading. */
async function sliceInto(source, destination, start, end) {
  const reader = source.getReader();
  const writer = destination.getWriter();
  let offset = 0;
  try {
    while (offset <= end) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunkEnd = offset + value.byteLength - 1;
      if (chunkEnd >= start) {
        const from = Math.max(0, start - offset);
        const to = Math.min(value.byteLength, end - offset + 1);
        await writer.write(value.subarray(from, to));
      }
      offset += value.byteLength;
    }
    await writer.close();
  } catch (err) {
    await writer.abort(err).catch(() => {});
  } finally {
    reader.cancel().catch(() => {});
  }
}
/* Made by Crumbs + 21kid */
