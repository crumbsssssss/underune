/**
 * Download manager: queue, progress, pause/resume, cancel, retry, verify.
 *
 * Lifecycle:  queued -> downloading -> verifying -> completed
 *                         |  ^            |
 *                  pause  v  | resume     +-> failed (checksum / network / size)
 *                       paused         cancel -> cancelled (partial file deleted)
 *
 * - Data is written to "<name>.part"; resuming sends an HTTP Range request
 *   and appends (a server that ignores Range simply restarts the file).
 * - A download is NEVER marked completed until its checksum (MD5 from
 *   GameBanana, SHA-256 from the Underune community) matches and the file
 *   has been renamed from .part to its final name.
 * - Every item is stored in SQLite; downloads interrupted by closing the app
 *   come back as "paused" and can be resumed.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { UnderuneError } from '@shared/errors';
import { LIMITS } from '@shared/fileRules';
import type { DownloadItem, ModSourceId } from '@shared/types';
import type { Database } from '../db/database';
import { fromJson, toJson } from '../db/database';
import type { EventBus } from '../core/events';
import type { Logger } from '../core/logger';
import { ensureDir, newId, nowIso, pathExists, renameWithRetry } from '../core/fsx';

export interface DownloadRequest {
  url: string;
  label: string;
  fileName: string;
  checksum?: { algorithm: 'md5' | 'sha256'; value: string } | null;
  source?: ModSourceId | 'other';
  expectedSize?: number | null;
  headers?: Record<string, string>;
}

interface Active {
  controller: AbortController;
  reason: 'pause' | 'cancel' | null;
}

interface Row {
  id: string;
  url: string;
  label: string;
  file_name: string;
  dest_path: string;
  state: DownloadItem['state'];
  total_bytes: number | null;
  received_bytes: number;
  checksum_json: string | null;
  verified: number;
  error: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  source: DownloadItem['source'];
}

const sanitizeName = (name: string): string =>
  (name.split(/[\\/]/).pop() ?? 'download').replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[ .]+$/, '').slice(0, 120) || 'download';

export class DownloadManager {
  private items = new Map<string, DownloadItem>();
  private active = new Map<string, Active>();
  private waiters = new Map<string, { resolve: (path: string) => void; reject: (err: Error) => void }[]>();
  private emitTimer: NodeJS.Timeout | null = null;
  private extraHeaders = new Map<string, Record<string, string>>();
  /** Retry back-off: a queued item is not started before this time. */
  private notBefore = new Map<string, number>();
  maxConcurrent = 2;
  retryAttempts = 3;
  /** First retry waits this long; later retries double it (max 30 s). */
  retryBaseMs = 1000;

  constructor(
    private readonly db: Database,
    private dir: string,
    private readonly events: EventBus,
    private readonly log: Logger,
    private readonly userAgent: string,
    private readonly fetchFn: typeof fetch = fetch
  ) {
    for (const r of this.db.all<Row>('SELECT * FROM downloads ORDER BY created_at')) {
      const item = this.toItem(r);
      // Anything that was running when the app closed can be resumed.
      if (item.state === 'downloading' || item.state === 'verifying' || item.state === 'queued') item.state = 'paused';
      this.items.set(item.id, item);
    }
  }

  setDirectory(dir: string): void {
    this.dir = dir;
  }

  private toItem(r: Row): DownloadItem {
    return {
      id: r.id,
      url: r.url,
      label: r.label,
      fileName: r.file_name,
      destPath: r.dest_path,
      state: r.state,
      totalBytes: r.total_bytes,
      receivedBytes: r.received_bytes,
      speedBps: 0,
      etaSeconds: null,
      checksum: fromJson(r.checksum_json, null),
      verified: r.verified === 1,
      error: r.error,
      attempts: r.attempts,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      completedAt: r.completed_at,
      source: r.source
    };
  }

  private persist(i: DownloadItem): void {
    i.updatedAt = nowIso();
    this.db.run(
      `INSERT INTO downloads (id, url, label, file_name, dest_path, state, total_bytes, received_bytes, checksum_json, verified, error, attempts, created_at, updated_at, completed_at, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET state=excluded.state, total_bytes=excluded.total_bytes, received_bytes=excluded.received_bytes,
         verified=excluded.verified, error=excluded.error, attempts=excluded.attempts, updated_at=excluded.updated_at,
         completed_at=excluded.completed_at, dest_path=excluded.dest_path`,
      i.id, i.url, i.label, i.fileName, i.destPath, i.state, i.totalBytes, i.receivedBytes, i.checksum ? toJson(i.checksum) : null,
      i.verified ? 1 : 0, i.error, i.attempts, i.createdAt, i.updatedAt, i.completedAt, i.source
    );
  }

  list(): DownloadItem[] {
    return [...this.items.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((i) => ({ ...i }));
  }

  get(id: string): DownloadItem {
    const i = this.items.get(id);
    if (!i) throw new UnderuneError('NOT_FOUND', 'That download no longer exists.');
    return i;
  }

  private emit(immediate = false): void {
    if (immediate) {
      if (this.emitTimer) clearTimeout(this.emitTimer);
      this.emitTimer = null;
      this.events.emit('downloads.changed', this.list());
      return;
    }
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.events.emit('downloads.changed', this.list());
    }, 250);
  }

  /** Adds a download to the queue and returns its id. */
  enqueue(req: DownloadRequest): DownloadItem {
    let url: URL;
    try {
      url = new URL(req.url);
    } catch {
      throw new UnderuneError('INVALID_INPUT', 'The download link is not valid.');
    }
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
      throw new UnderuneError('INVALID_INPUT', 'Only secure (https) downloads are allowed.');
    }
    // Re-use an identical, verified download that is still on disk.
    if (req.checksum) {
      const existing = [...this.items.values()].find(
        (i) => i.state === 'completed' && i.verified && i.checksum?.value.toLowerCase() === req.checksum!.value.toLowerCase()
      );
      if (existing) return existing;
    }
    const fileName = sanitizeName(req.fileName);
    const item: DownloadItem = {
      id: newId(),
      url: req.url,
      label: req.label.slice(0, 200),
      fileName,
      destPath: join(this.dir, `${Date.now().toString(36)}-${fileName}`),
      state: 'queued',
      totalBytes: req.expectedSize ?? null,
      receivedBytes: 0,
      speedBps: 0,
      etaSeconds: null,
      checksum: req.checksum ? { algorithm: req.checksum.algorithm, value: req.checksum.value.toLowerCase() } : null,
      verified: false,
      error: null,
      attempts: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      completedAt: null,
      source: req.source ?? 'other'
    };
    if (req.headers) this.extraHeaders.set(item.id, req.headers);
    this.items.set(item.id, item);
    this.persist(item);
    this.log.info('Download queued', { id: item.id, label: item.label, url: req.url });
    this.emit(true);
    this.pump();
    return { ...item };
  }

  /** Enqueues (or re-uses) a download and resolves with the verified file path. */
  async downloadAndWait(req: DownloadRequest): Promise<string> {
    const item = this.enqueue(req);
    if (item.state === 'completed' && (await pathExists(item.destPath))) return item.destPath;
    return this.wait(item.id);
  }

  wait(id: string): Promise<string> {
    const i = this.get(id);
    if (i.state === 'completed') return Promise.resolve(i.destPath);
    return new Promise((resolve, reject) => {
      this.waiters.set(id, [...(this.waiters.get(id) ?? []), { resolve, reject }]);
    });
  }

  private settle(id: string, result: { path?: string; error?: Error }): void {
    const ws = this.waiters.get(id) ?? [];
    this.waiters.delete(id);
    for (const w of ws) (result.path ? w.resolve(result.path) : w.reject(result.error!));
  }

  private pump(): void {
    const running = [...this.items.values()].filter((i) => i.state === 'downloading' || i.state === 'verifying').length;
    let slots = this.maxConcurrent - running;
    for (const i of [...this.items.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      if (slots <= 0) break;
      if (i.state !== 'queued') continue;
      if ((this.notBefore.get(i.id) ?? 0) > Date.now()) continue;
      slots--;
      void this.run(i);
    }
  }

  private async run(item: DownloadItem): Promise<void> {
    const controller = new AbortController();
    const act: Active = { controller, reason: null };
    this.active.set(item.id, act);
    item.state = 'downloading';
    item.error = null;
    item.attempts += 1;
    this.persist(item);
    this.emit(true);
    const part = `${item.destPath}.part`;
    try {
      await ensureDir(this.dir);
      let offset = (await pathExists(part)) ? (await stat(part)).size : 0;
      const headers: Record<string, string> = { 'User-Agent': this.userAgent, ...(this.extraHeaders.get(item.id) ?? {}) };
      if (offset > 0) headers.Range = `bytes=${offset}-`;
      const res = await this.fetchFn(item.url, { headers, signal: controller.signal, redirect: 'follow' });
      if (res.status === 416 && offset > 0) {
        // Range not satisfiable: the part file is already complete.
      } else if (!res.ok || !res.body) {
        throw new UnderuneError('DOWNLOAD_FAILED', `The server answered ${res.status} ${res.statusText}.`);
      } else {
        const append = offset > 0 && res.status === 206;
        if (!append) offset = 0;
        const len = Number(res.headers.get('content-length') ?? NaN);
        if (Number.isFinite(len)) item.totalBytes = offset + len;
        if ((item.totalBytes ?? 0) > LIMITS.maxArchiveBytes) throw new UnderuneError('DOWNLOAD_FAILED', 'The file is larger than Underune allows for a mod.');
        item.receivedBytes = offset;
        let lastTick = Date.now();
        let lastBytes = offset;
        const meter = new Transform({
          transform: (chunk: Buffer, _enc, cb) => {
            item.receivedBytes += chunk.length;
            if (item.receivedBytes > LIMITS.maxArchiveBytes) return cb(new UnderuneError('DOWNLOAD_FAILED', 'The file is larger than Underune allows for a mod.'));
            const now = Date.now();
            if (now - lastTick >= 500) {
              const inst = ((item.receivedBytes - lastBytes) * 1000) / (now - lastTick);
              item.speedBps = item.speedBps ? item.speedBps * 0.7 + inst * 0.3 : inst;
              item.etaSeconds = item.totalBytes && item.speedBps > 0 ? (item.totalBytes - item.receivedBytes) / item.speedBps : null;
              lastTick = now;
              lastBytes = item.receivedBytes;
              this.emit();
            }
            cb(null, chunk);
          }
        });
        await pipeline(Readable.fromWeb(res.body as never), meter, createWriteStream(part, { flags: append ? 'a' : 'w' }));
      }

      // ---- verify, then publish the file under its final name ----------------
      item.state = 'verifying';
      item.speedBps = 0;
      item.etaSeconds = null;
      this.persist(item);
      this.emit(true);
      const size = (await stat(part)).size;
      item.receivedBytes = size;
      if (item.totalBytes !== null && size !== item.totalBytes) {
        throw new UnderuneError('DOWNLOAD_FAILED', `The download is incomplete (${size} of ${item.totalBytes} bytes).`);
      }
      if (item.checksum) {
        const actual = await hashStream(part, item.checksum.algorithm);
        if (actual !== item.checksum.value) {
          await rm(part, { force: true });
          throw new UnderuneError('CHECKSUM_MISMATCH', `The downloaded file is corrupted or was changed (${item.checksum.algorithm.toUpperCase()} mismatch).`, {
            hint: 'Underune deleted it. Retry the download; if it keeps failing, the file on the server may have been replaced.'
          });
        }
        item.verified = true;
      }
      await renameWithRetry(part, item.destPath);
      item.totalBytes = size;
      item.state = 'completed';
      item.completedAt = nowIso();
      this.persist(item);
      this.log.info('Download completed', { id: item.id, label: item.label, bytes: size, verified: item.verified });
      this.settle(item.id, { path: item.destPath });
    } catch (err) {
      const reason = act.reason;
      if (reason === 'pause') {
        item.state = 'paused';
        item.speedBps = 0;
        this.persist(item);
      } else if (reason === 'cancel') {
        item.state = 'cancelled';
        item.speedBps = 0;
        await rm(part, { force: true });
        this.persist(item);
        this.settle(item.id, { error: new UnderuneError('CANCELLED', 'The download was cancelled.') });
      } else {
        const e = err instanceof UnderuneError ? err : new UnderuneError('NETWORK', `The download failed: ${(err as Error).message}`);
        const retryable = e.code === 'NETWORK' || (e.code === 'DOWNLOAD_FAILED' && /5\d\d|incomplete/.test(e.message));
        if (retryable && item.attempts <= this.retryAttempts) {
          item.state = 'queued';
          item.error = `${e.message} - retrying…`;
          this.persist(item);
          const delay = Math.min(30_000, this.retryBaseMs * 2 ** (item.attempts - 1));
          this.log.warn('Download failed, will retry', { id: item.id, attempt: item.attempts, delay, error: e.message });
          this.active.delete(item.id);
          this.notBefore.set(item.id, Date.now() + delay);
          setTimeout(() => {
            if (this.items.get(item.id)?.state === 'queued') this.pump();
          }, delay).unref?.();
          this.emit(true);
          return;
        }
        item.state = 'failed';
        item.error = e.message;
        item.speedBps = 0;
        this.persist(item);
        this.log.error('Download failed', { id: item.id, error: e.message });
        this.settle(item.id, { error: e });
      }
    } finally {
      this.active.delete(item.id);
      this.emit(true);
      this.pump();
    }
  }

  pause(id: string): void {
    const i = this.get(id);
    const a = this.active.get(id);
    if (a && i.state === 'downloading') {
      a.reason = 'pause';
      a.controller.abort();
    } else if (i.state === 'queued') {
      i.state = 'paused';
      this.persist(i);
      this.emit(true);
    } else {
      throw new UnderuneError('INVALID_INPUT', 'Only active or queued downloads can be paused.');
    }
  }

  resume(id: string): void {
    const i = this.get(id);
    if (i.state !== 'paused') throw new UnderuneError('INVALID_INPUT', 'This download is not paused.');
    i.state = 'queued';
    i.attempts = 0;
    this.persist(i);
    this.emit(true);
    this.pump();
  }

  async cancel(id: string): Promise<void> {
    const i = this.get(id);
    const a = this.active.get(id);
    if (a) {
      a.reason = 'cancel';
      a.controller.abort();
      return;
    }
    if (i.state === 'completed' || i.state === 'cancelled') return;
    i.state = 'cancelled';
    await rm(`${i.destPath}.part`, { force: true });
    this.persist(i);
    this.settle(id, { error: new UnderuneError('CANCELLED', 'The download was cancelled.') });
    this.emit(true);
  }

  retry(id: string): void {
    const i = this.get(id);
    if (i.state !== 'failed' && i.state !== 'cancelled') throw new UnderuneError('INVALID_INPUT', 'Only failed or cancelled downloads can be retried.');
    i.state = 'queued';
    i.attempts = 0;
    i.error = null;
    i.receivedBytes = 0;
    this.persist(i);
    this.emit(true);
    this.pump();
  }

  /** Removes finished entries from the history (files of completed downloads are kept). */
  clearHistory(): void {
    for (const i of [...this.items.values()]) {
      if (i.state === 'completed' || i.state === 'failed' || i.state === 'cancelled') {
        this.items.delete(i.id);
        this.db.run('DELETE FROM downloads WHERE id = ?', i.id);
      }
    }
    this.emit(true);
  }
}

async function hashStream(path: string, algorithm: 'md5' | 'sha256'): Promise<string> {
  const h = createHash(algorithm);
  await pipeline(createReadStream(path), async function* (source) {
    for await (const chunk of source) h.update(chunk as Buffer);
  });
  return h.digest('hex');
}
