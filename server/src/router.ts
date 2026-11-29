/**
 * A deliberately small HTTP toolkit on top of node:http, so the whole
 * server can be read and understood without learning a framework.
 *
 *  - route('GET', '/api/mods/:id', handler) with path parameters
 *  - JSON bodies (max 256 KB) and streamed raw uploads (size-limited)
 *  - consistent JSON errors: { error: { code, message } }
 *  - security headers on every response and a simple per-IP rate limiter
 */
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
  ip: string;
}

type Handler = (ctx: Ctx) => Promise<unknown> | unknown;
interface Route {
  method: string;
  parts: string[];
  handler: Handler;
}

export class Router {
  private routes: Route[] = [];

  route(method: string, path: string, handler: Handler): void {
    this.routes.push({ method, parts: path.split('/').filter(Boolean), handler });
  }

  /**
   * Finds the route for a request. When several patterns fit, the one with
   * the most fixed segments wins, so "/api/moderation/reports/:id/resolve"
   * beats "/api/moderation/:kind/:id/:action" regardless of order.
   */
  match(method: string, pathname: string): { handler: Handler; params: Record<string, string> } | 'method' | null {
    const parts = pathname.split('/').filter(Boolean);
    let pathMatched = false;
    let best: { handler: Handler; params: Record<string, string>; score: number } | null = null;
    for (const r of this.routes) {
      if (r.parts.length !== parts.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      let score = 0;
      for (let i = 0; i < parts.length; i++) {
        if (r.parts[i].startsWith(':')) params[r.parts[i].slice(1)] = decodeURIComponent(parts[i]);
        else if (r.parts[i] !== parts[i]) {
          ok = false;
          break;
        } else score++;
      }
      if (!ok) continue;
      pathMatched = true;
      if (r.method === method && (!best || score > best.score)) best = { handler: r.handler, params, score };
    }
    if (best) return { handler: best.handler, params: best.params };
    return pathMatched ? 'method' : null;
  }
}

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cache-Control': 'no-store'
};

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': data.length });
  res.end(data);
}

export async function readJson<T = Record<string, unknown>>(req: IncomingMessage, maxBytes = 256 * 1024): Promise<T> {
  const type = req.headers['content-type'] ?? '';
  if (!type.includes('application/json')) throw new HttpError(415, 'INVALID_INPUT', 'Expected a JSON body.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, 'INVALID_INPUT', 'The request body is too large.');
    chunks.push(chunk as Buffer);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed as T;
  } catch {
    throw new HttpError(400, 'INVALID_INPUT', 'The request body is not valid JSON.');
  }
}

/** Streams a raw upload to `target`, enforcing a size limit; returns size + sha256. */
export async function receiveUpload(req: IncomingMessage, target: string, maxBytes: number): Promise<{ size: number; sha256: string }> {
  const declared = Number(req.headers['content-length'] ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, 'INVALID_INPUT', `The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  const hash = createHash('sha256');
  let size = 0;
  const out = createWriteStream(target);
  try {
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > maxBytes) throw new HttpError(413, 'INVALID_INPUT', `The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
      hash.update(chunk as Buffer);
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    }
    await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
  } catch (err) {
    out.destroy();
    await rm(target, { force: true });
    throw err;
  }
  if (size === 0) {
    await rm(target, { force: true });
    throw new HttpError(400, 'INVALID_INPUT', 'The uploaded file is empty.');
  }
  return { size, sha256: hash.digest('hex') };
}

/** Fixed-window rate limiter keyed by bucket + IP. */
export class RateLimiter {
  private hits = new Map<string, { count: number; reset: number }>();
  constructor(private readonly limits: Record<string, { max: number; windowMs: number }>) {}
  check(bucket: string, ip: string): void {
    const limit = this.limits[bucket];
    if (!limit) return;
    const key = `${bucket}:${ip}`;
    const now = Date.now();
    const h = this.hits.get(key);
    if (!h || h.reset < now) {
      this.hits.set(key, { count: 1, reset: now + limit.windowMs });
      return;
    }
    h.count++;
    if (h.count > limit.max) throw new HttpError(429, 'RATE_LIMITED', 'Too many requests. Please wait a moment and try again.');
    if (this.hits.size > 50_000) this.hits.clear();
  }
}

export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket.remoteAddress ?? 'unknown';
}
/* Made by Crumbs + 21kid */
