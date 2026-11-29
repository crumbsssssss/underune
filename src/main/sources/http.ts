/**
 * HTTP helper for talking to mod sources (GameBanana, Game Jolt, the
 * Underune community server). Adds a user agent, timeouts, response-size
 * caps, a short in-memory cache and friendly error messages.
 */
import { UnderuneError } from '@shared/errors';
import type { Logger } from '../core/logger';

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  rawBody?: Uint8Array;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  /** Cache GET responses for this many ms (0 = no cache). */
  cacheMs?: number;
  /** Human name of the service, used in error messages. */
  service: string;
}

export class HttpClient {
  private cache = new Map<string, { expires: number; value: unknown }>();

  constructor(private readonly userAgent: string, private readonly log: Logger, private readonly fetchFn: typeof fetch = fetch) {}

  async json<T>(url: string, opts: RequestOptions): Promise<T> {
    const method = opts.method ?? 'GET';
    const cacheKey = method === 'GET' && opts.cacheMs ? url : null;
    if (cacheKey) {
      const hit = this.cache.get(cacheKey);
      if (hit && hit.expires > Date.now()) return hit.value as T;
    }
    const headers: Record<string, string> = { 'User-Agent': this.userAgent, Accept: 'application/json', ...(opts.headers ?? {}) };
    let body: BodyInit | undefined;
    if (opts.rawBody) {
      body = opts.rawBody as unknown as BodyInit;
    } else if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    let res: Response;
    try {
      res = await this.fetchFn(url, { method, headers, body, signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000), redirect: 'follow' });
    } catch (err) {
      const timeout = (err as Error).name === 'TimeoutError';
      this.log.warn(`${opts.service} request failed`, { url: redact(url), error: String(err) });
      throw new UnderuneError('NETWORK', timeout ? `${opts.service} did not answer in time.` : `Could not reach ${opts.service}.`, {
        hint: 'Check your internet connection and try again.'
      });
    }
    const text = await readLimited(res, opts.maxBytes ?? 12 * 1024 * 1024);
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      if (res.ok) throw new UnderuneError('SOURCE_UNAVAILABLE', `${opts.service} sent an unexpected response.`);
    }
    if (!res.ok) {
      const serverMessage = (parsed as { error?: { message?: string } } | null)?.error?.message;
      const code = (parsed as { error?: { code?: string } } | null)?.error?.code;
      this.log.warn(`${opts.service} returned ${res.status}`, { url: redact(url) });
      if (res.status === 401) throw new UnderuneError('AUTH_REQUIRED', serverMessage ?? 'Please sign in again.');
      if (res.status === 403) throw new UnderuneError('FORBIDDEN', serverMessage ?? 'You are not allowed to do that.');
      if (res.status === 404) throw new UnderuneError('NOT_FOUND', serverMessage ?? `${opts.service} could not find that item.`);
      if (res.status === 409) throw new UnderuneError('CONFLICT', serverMessage ?? 'That conflicts with existing data.');
      if (res.status === 400 || res.status === 413 || res.status === 422) {
        throw new UnderuneError(code === 'UNSAFE_ARCHIVE' ? 'UNSAFE_ARCHIVE' : 'INVALID_INPUT', serverMessage ?? `${opts.service} rejected the request.`);
      }
      if (res.status === 429) throw new UnderuneError('SOURCE_UNAVAILABLE', `${opts.service} is rate-limiting requests. Wait a minute and try again.`);
      throw new UnderuneError('SOURCE_UNAVAILABLE', serverMessage ?? `${opts.service} is having problems right now (HTTP ${res.status}).`);
    }
    if (cacheKey) {
      this.cache.set(cacheKey, { expires: Date.now() + opts.cacheMs!, value: parsed });
      if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value!);
    }
    return parsed as T;
  }

  clearCache(): void {
    this.cache.clear();
  }
}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new UnderuneError('SOURCE_UNAVAILABLE', 'The response was unexpectedly large and was ignored.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const redact = (url: string): string => url.replace(/([?&](?:token|key|password)=)[^&]+/gi, '$1[redacted]');

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };

/**
 * Turns third-party HTML into plain text. Underune never renders remote HTML
 * (no scripts, trackers or styles can reach the UI); structure such as
 * paragraphs, line breaks and list bullets is kept as text.
 */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  let s = String(html).slice(0, 200_000);
  s = s.replace(/<(script|style|iframe|object|embed|svg)[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<li[^>]*>/gi, '\n• ');
  s = s.replace(/<\/(p|div|li|h[1-6]|blockquote|pre|tr|ul|ol)>/gi, '\n');
  s = s.replace(/<(p|div|h[1-6]|blockquote|pre|tr|ul|ol)[^>]*>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
  return s
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
/* Made by Crumbs + 21kid */
