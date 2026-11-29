/**
 * Cached image proxy for mod thumbnails and screenshots.
 *
 * The UI's Content-Security-Policy does not allow loading images from the
 * internet directly. Instead the UI asks for underune-art://remote/<url>,
 * and this class:
 *   - only fetches from allow-listed hosts (GameBanana, Game Jolt CDN and
 *     the configured Underune community server),
 *   - checks that the response really is an image (magic bytes) and below
 *     8 MB,
 *   - caches it on disk, so artwork loads instantly the next time.
 */
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { LIMITS, sniffImageType } from '@shared/fileRules';
import { ensureDir, pathExists, writeFileAtomic } from '../core/fsx';
import type { Logger } from '../core/logger';

const STATIC_HOSTS = [/(^|\.)gamebanana\.com$/i, /(^|\.)gjcdn\.net$/i];

export class ImageProxy {
  private inflight = new Map<string, Promise<string | null>>();
  extraHosts: () => string[] = () => [];

  constructor(private readonly cacheDir: string, private readonly userAgent: string, private readonly log: Logger, private readonly fetchFn: typeof fetch = fetch) {}

  isAllowed(url: string): boolean {
    try {
      const u = new URL(url);
      const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return false;
      return STATIC_HOSTS.some((re) => re.test(u.hostname)) || this.extraHosts().includes(u.host.toLowerCase());
    } catch {
      return false;
    }
  }

  /** Returns a cached file path for the image, downloading it if needed. */
  async resolve(url: string): Promise<string | null> {
    if (!this.isAllowed(url)) return null;
    const key = createHash('sha256').update(url).digest('hex');
    const file = join(this.cacheDir, 'images', key.slice(0, 2), key);
    if (await pathExists(file)) return file;
    let p = this.inflight.get(key);
    if (!p) {
      p = this.download(url, file).finally(() => this.inflight.delete(key));
      this.inflight.set(key, p);
    }
    return p;
  }

  private async download(url: string, file: string): Promise<string | null> {
    try {
      const res = await this.fetchFn(url, { headers: { 'User-Agent': this.userAgent }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return null;
      const len = Number(res.headers.get('content-length') ?? 0);
      if (len > LIMITS.maxImageBytes) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > LIMITS.maxImageBytes || !sniffImageType(buf.subarray(0, 16))) return null;
      await ensureDir(join(file, '..'));
      await writeFileAtomic(file, buf);
      return file;
    } catch (err) {
      this.log.debug('Image could not be loaded', { url, error: String(err) });
      return null;
    }
  }

  /** Content type for a cached file (used when serving it). */
  static async contentType(file: string): Promise<string> {
    const head = (await readFile(file)).subarray(0, 16);
    const t = sniffImageType(head);
    return t === 'png' ? 'image/png' : t === 'webp' ? 'image/webp' : 'image/jpeg';
  }

  static async size(file: string): Promise<number> {
    return (await stat(file)).size;
  }
}
/* Made by Crumbs + 21kid */
