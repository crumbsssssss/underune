import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from '../../src/main/db/database';
import { EventBus } from '../../src/main/core/events';
import { silentLogger } from '../../src/main/core/logger';
import { DownloadManager } from '../../src/main/downloads/downloadManager';
import { makeTempDir } from '../helpers/fixtures';
import { startServer, type TestServer } from '../helpers/server';

let tmp: ReturnType<typeof makeTempDir>;
let server: TestServer;
let db: Database;
let dm: DownloadManager;
const data = Buffer.from(Array.from({ length: 600_000 }, (_, i) => (i * 7) % 251));
const sha = createHash('sha256').update(data).digest('hex');
const md5 = createHash('md5').update(data).digest('hex');

const waitFor = async (cond: () => boolean, ms = 10_000) => {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

beforeEach(async () => {
  tmp = makeTempDir();
  server = await startServer();
  db = new Database(join(tmp.dir, 'dl.db'), silentLogger);
  dm = new DownloadManager(db, join(tmp.dir, 'downloads'), new EventBus(), silentLogger, 'Underune-test');
  dm.retryBaseMs = 10;
});
afterEach(async () => {
  db.close();
  await server.close();
  tmp.cleanup();
});

describe('DownloadManager', () => {
  it('downloads, verifies SHA-256 and only then marks the file complete', async () => {
    server.files.set('/mod.zip', { data });
    const path = await dm.downloadAndWait({ url: `${server.url}/mod.zip`, label: 'Mod', fileName: 'mod.zip', checksum: { algorithm: 'sha256', value: sha } });
    expect(readFileSync(path).equals(data)).toBe(true);
    const item = dm.list()[0];
    expect(item).toMatchObject({ state: 'completed', verified: true, receivedBytes: data.length });
    expect(existsSync(`${path}.part`)).toBe(false);
  });

  it('verifies MD5 checksums (GameBanana) and rejects corrupted downloads', async () => {
    server.files.set('/ok.zip', { data });
    await dm.downloadAndWait({ url: `${server.url}/ok.zip`, label: 'ok', fileName: 'ok.zip', checksum: { algorithm: 'md5', value: md5 } });
    // The source promises the MD5 of the real file, but the server sends something else.
    const promised = createHash('md5').update('the real mod file').digest('hex');
    server.files.set('/bad.zip', { data: Buffer.from('tampered content') });
    await expect(dm.downloadAndWait({ url: `${server.url}/bad.zip`, label: 'bad', fileName: 'bad.zip', checksum: { algorithm: 'md5', value: promised } })).rejects.toMatchObject({
      code: 'CHECKSUM_MISMATCH'
    });
    const bad = dm.list().find((i) => i.label === 'bad')!;
    expect(bad.state).toBe('failed');
    expect(existsSync(bad.destPath)).toBe(false);
    expect(existsSync(`${bad.destPath}.part`)).toBe(false);
  });

  it('pauses and resumes with an HTTP Range request', async () => {
    server.files.set('/slow.zip', { data, ranges: true, throttle: 8192 });
    const item = dm.enqueue({ url: `${server.url}/slow.zip`, label: 'slow', fileName: 'slow.zip', checksum: { algorithm: 'sha256', value: sha } });
    await waitFor(() => dm.get(item.id).receivedBytes > 60_000);
    dm.pause(item.id);
    await waitFor(() => dm.get(item.id).state === 'paused');
    const partial = dm.get(item.id).receivedBytes;
    expect(partial).toBeLessThan(data.length);
    server.files.set('/slow.zip', { data, ranges: true });
    dm.resume(item.id);
    const path = await dm.wait(item.id);
    expect(readFileSync(path).equals(data)).toBe(true);
    expect(server.hits.some((h) => h.range && Number(h.range.match(/\d+/)![0]) > 0)).toBe(true);
  });

  it('restarts cleanly when the server ignores Range', async () => {
    server.files.set('/norange.zip', { data, ranges: false, throttle: 8192 });
    const item = dm.enqueue({ url: `${server.url}/norange.zip`, label: 'nr', fileName: 'nr.zip', checksum: { algorithm: 'sha256', value: sha } });
    await waitFor(() => dm.get(item.id).receivedBytes > 40_000);
    dm.pause(item.id);
    await waitFor(() => dm.get(item.id).state === 'paused');
    server.files.set('/norange.zip', { data });
    dm.resume(item.id);
    expect(readFileSync(await dm.wait(item.id)).equals(data)).toBe(true);
  });

  it('cancels and deletes the partial file', async () => {
    server.files.set('/c.zip', { data, ranges: true, throttle: 4096 });
    const item = dm.enqueue({ url: `${server.url}/c.zip`, label: 'c', fileName: 'c.zip' });
    const waiting = dm.wait(item.id).catch((e) => e);
    await waitFor(() => dm.get(item.id).receivedBytes > 10_000);
    await dm.cancel(item.id);
    expect((await waiting).code).toBe('CANCELLED');
    expect(dm.get(item.id).state).toBe('cancelled');
    expect(existsSync(`${item.destPath}.part`)).toBe(false);
  });

  it('retries server errors and fails after the retry budget', async () => {
    server.files.set('/flaky.zip', { data, failTimes: 2, status: 503 });
    const path = await dm.downloadAndWait({ url: `${server.url}/flaky.zip`, label: 'flaky', fileName: 'f.zip' });
    expect(readFileSync(path).equals(data)).toBe(true);
    dm.retryAttempts = 1;
    server.files.set('/dead.zip', { data, failTimes: 10, status: 500 });
    await expect(dm.downloadAndWait({ url: `${server.url}/dead.zip`, label: 'dead', fileName: 'd.zip' })).rejects.toMatchObject({ code: 'DOWNLOAD_FAILED' });
    const dead = dm.list().find((i) => i.label === 'dead')!;
    expect(dead.state).toBe('failed');
    server.files.set('/dead.zip', { data });
    dm.retry(dead.id);
    expect(readFileSync(await dm.wait(dead.id)).equals(data)).toBe(true);
  });

  it('re-uses an identical verified download instead of fetching again', async () => {
    server.files.set('/r.zip', { data });
    const a = await dm.downloadAndWait({ url: `${server.url}/r.zip`, label: 'r', fileName: 'r.zip', checksum: { algorithm: 'sha256', value: sha } });
    const hits = server.hits.length;
    const b = await dm.downloadAndWait({ url: `${server.url}/r.zip`, label: 'r again', fileName: 'r.zip', checksum: { algorithm: 'sha256', value: sha } });
    expect(b).toBe(a);
    expect(server.hits.length).toBe(hits);
  });

  it('keeps history across restarts and turns interrupted downloads into paused ones', async () => {
    server.files.set('/p.zip', { data, ranges: true, throttle: 4096 });
    const item = dm.enqueue({ url: `${server.url}/p.zip`, label: 'p', fileName: 'p.zip' });
    await waitFor(() => dm.get(item.id).receivedBytes > 8000);
    // "crash": a new manager reads the same database
    const dm2 = new DownloadManager(db, join(tmp.dir, 'downloads'), new EventBus(), silentLogger, 'Underune-test');
    expect(dm2.get(item.id).state).toBe('paused');
    dm.pause(item.id);
    await waitFor(() => dm.get(item.id).state === 'paused');
    server.files.set('/p.zip', { data, ranges: true });
    dm2.resume(item.id);
    expect(readFileSync(await dm2.wait(item.id)).equals(data)).toBe(true);
    dm2.clearHistory();
    expect(dm2.list()).toHaveLength(0);
  });

  it('refuses insecure non-local links', () => {
    expect(() => dm.enqueue({ url: 'http://example.com/mod.zip', label: 'x', fileName: 'x.zip' })).toThrow(/https/);
    expect(() => dm.enqueue({ url: 'file:///C:/Windows/win.ini', label: 'x', fileName: 'x' })).toThrow();
  });
});
/* Made by Crumbs + 21kid */
