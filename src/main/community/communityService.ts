/**
 * Talks to an Underune community server (see server/src).
 *
 * The server address is a setting; the sign-in token lives in the encrypted
 * SecretStore. Every call goes through HttpClient (timeouts, friendly
 * errors). Relative image/file URLs from the server are made absolute and
 * images are routed through the cached image proxy.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { UnderuneError } from '@shared/errors';
import { normalizeServerUrl } from '@shared/settings';
import type { GameId } from '@shared/games';
import type {
  Announcement, CommunityFeed, CommunityStatus, CommunityUser, ModerationItem, ModpackDetails, ModpackListing, MyListing, PublishModInput,
  PublishModpackInput, RemoteMod, RemoteModDetails, ReportItem
} from '@shared/types';
import type { EventBus } from '../core/events';
import type { Logger } from '../core/logger';
import type { SettingsService } from '../settings/settingsService';
import type { HttpClient } from '../sources/http';
import { proxyImage } from '../sources/types';
import type { SecretStore } from './secrets';
import { validatePublishFile } from '../mods/publishValidation';

const TOKEN_KEY = 'community.token';
const SERVICE = 'The community server';

export class CommunityService {
  constructor(
    private readonly settings: SettingsService,
    private readonly http: HttpClient,
    private readonly secrets: SecretStore,
    private readonly events: EventBus,
    private readonly log: Logger,
    private readonly userAgent: string,
    private readonly fetchFn: typeof fetch = fetch
  ) {}

  baseUrl(): string | null {
    return this.settings.get().community.serverUrl;
  }

  /** host:port of the server, for the image proxy allow-list. */
  host(): string | null {
    const b = this.baseUrl();
    return b ? new URL(b).host.toLowerCase() : null;
  }

  requireBase(): string {
    const b = this.baseUrl();
    if (!b) throw new UnderuneError('SOURCE_UNAVAILABLE', 'No community server is configured.', { hint: 'Add a server address in Settings → Community.' });
    return b;
  }

  absolute(path: string | null | undefined): string | null {
    if (!path) return null;
    const base = this.baseUrl();
    if (!base) return null;
    return new URL(path, base + '/').toString();
  }

  image(path: string | null | undefined): string | null {
    const abs = this.absolute(path);
    if (!abs) return null;
    return abs.startsWith('https://') ? proxyImage(abs) : `underune-art://remote/${encodeURIComponent(abs)}`;
  }

  private token(): Promise<string | null> {
    return this.secrets.get(TOKEN_KEY);
  }

  async req<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: unknown, opts: { auth?: boolean; cacheMs?: number } = {}): Promise<T> {
    const base = this.requireBase();
    const headers: Record<string, string> = {};
    const token = await this.token();
    if (token && opts.auth !== false) headers.Authorization = `Bearer ${token}`;
    try {
      return await this.http.json<T>(`${base}${path}`, { method, body, headers, service: SERVICE, cacheMs: opts.cacheMs });
    } catch (err) {
      if (err instanceof UnderuneError && err.code === 'AUTH_REQUIRED' && token && !path.startsWith('/api/auth/')) {
        this.secrets.delete(TOKEN_KEY);
        this.events.emit('community.changed', await this.status().catch(() => this.offline(null)));
        throw new UnderuneError('AUTH_REQUIRED', 'Your community session expired. Please sign in again.');
      }
      throw err;
    }
  }

  /** Streams a file to the server with progress (PUT, raw body). */
  async upload<T>(path: string, filePath: string, headers: Record<string, string> = {}, onProgress?: (sent: number, total: number) => void): Promise<T> {
    const base = this.requireBase();
    const token = await this.token();
    if (!token) throw new UnderuneError('AUTH_REQUIRED', 'Sign in to the community first.');
    const total = (await stat(filePath)).size;
    let sent = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _e, cb) {
        sent += chunk.length;
        onProgress?.(sent, total);
        cb(null, chunk);
      }
    });
    const body = Readable.toWeb(createReadStream(filePath).pipe(meter)) as unknown as BodyInit;
    let res: Response;
    try {
      res = await this.fetchFn(`${base}${path}`, {
        method: 'PUT',
        body,
        // @ts-expect-error - Node's fetch needs duplex for streamed request bodies
        duplex: 'half',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'Content-Length': String(total), 'User-Agent': this.userAgent, ...headers }
      });
    } catch (err) {
      throw new UnderuneError('NETWORK', `The upload failed: ${(err as Error).message}`);
    }
    const json = (await res.json().catch(() => null)) as { error?: { message?: string; code?: string } } | null;
    if (!res.ok) {
      throw new UnderuneError(res.status === 422 ? 'UNSAFE_ARCHIVE' : res.status === 401 ? 'AUTH_REQUIRED' : res.status === 403 ? 'FORBIDDEN' : 'INVALID_INPUT', json?.error?.message ?? `The server rejected the upload (HTTP ${res.status}).`);
    }
    return json as T;
  }

  // ------------------------------------------------------------- status & account

  private offline(error: string | null): CommunityStatus {
    return { configured: !!this.baseUrl(), serverUrl: this.baseUrl(), reachable: false, serverName: null, serverVersion: null, user: null, error };
  }

  private fixUser(u: CommunityUser): CommunityUser {
    return { ...u, avatarUrl: this.image(u.avatarUrl) };
  }

  async status(): Promise<CommunityStatus> {
    if (!this.baseUrl()) return this.offline(null);
    try {
      const info = await this.req<{ name: string; version: string }>('GET', '/api/info', undefined, { auth: false });
      let user: CommunityUser | null = null;
      if (await this.token()) {
        try {
          user = this.fixUser(await this.req<CommunityUser>('GET', '/api/me'));
        } catch {
          user = null;
        }
      }
      return { configured: true, serverUrl: this.baseUrl(), reachable: true, serverName: info.name, serverVersion: info.version, user, error: null };
    } catch (err) {
      return this.offline((err as Error).message);
    }
  }

  private async changed(): Promise<CommunityStatus> {
    const s = await this.status();
    this.events.emit('community.changed', s);
    return s;
  }

  async setServer(url: string | null): Promise<CommunityStatus> {
    if (url === null || url.trim() === '') {
      this.secrets.delete(TOKEN_KEY);
      this.settings.update({ community: { serverUrl: null } });
      return this.changed();
    }
    const normalized = normalizeServerUrl(url);
    if (!normalized) throw new UnderuneError('INVALID_INPUT', 'Enter a server address that starts with https:// (or http://localhost for a server on this PC).');
    const u = new URL(normalized);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (u.protocol === 'http:' && !local) throw new UnderuneError('INVALID_INPUT', 'Community servers must use https:// (plain http is only allowed for localhost).');
    try {
      const h = await this.http.json<{ ok: boolean; name: string }>(`${normalized}/api/health`, { service: 'That server', timeoutMs: 8000 });
      if (!h?.ok) throw new Error('not an Underune server');
    } catch (err) {
      throw new UnderuneError('SOURCE_UNAVAILABLE', 'That address is not a reachable Underune community server.', { hint: (err as Error).message });
    }
    if (normalized !== this.baseUrl()) this.secrets.delete(TOKEN_KEY);
    this.settings.update({ community: { serverUrl: normalized } });
    this.log.info('Community server set', { url: normalized });
    return this.changed();
  }

  async register(input: { username: string; password: string; displayName: string }): Promise<CommunityStatus> {
    const r = await this.req<{ token: string }>('POST', '/api/auth/register', input, { auth: false });
    await this.secrets.set(TOKEN_KEY, r.token);
    return this.changed();
  }

  async login(input: { username: string; password: string }): Promise<CommunityStatus> {
    const r = await this.req<{ token: string }>('POST', '/api/auth/login', input, { auth: false });
    await this.secrets.set(TOKEN_KEY, r.token);
    return this.changed();
  }

  async logout(): Promise<CommunityStatus> {
    if (await this.token()) await this.req('POST', '/api/auth/logout').catch(() => undefined);
    this.secrets.delete(TOKEN_KEY);
    return this.changed();
  }

  // ------------------------------------------------------------- community content

  async feed(): Promise<CommunityFeed> {
    const f = await this.req<CommunityFeed>('GET', '/api/feed');
    const fix = (list: CommunityUser[]) => list.map((u) => this.fixUser(u));
    return { ...f, featuredCreators: fix(f.featuredCreators), popularCreators: fix(f.popularCreators), newCreators: fix(f.newCreators) };
  }

  async creators(q: { search?: string; sort?: 'popular' | 'new' | 'name' }): Promise<CommunityUser[]> {
    const p = new URLSearchParams();
    if (q.search) p.set('search', q.search);
    if (q.sort) p.set('sort', q.sort);
    return (await this.req<CommunityUser[]>('GET', `/api/creators?${p}`)).map((u) => this.fixUser(u));
  }

  fixMod = (m: RemoteMod): RemoteMod => ({ ...m, thumbnailUrl: this.image(m.thumbnailUrl), author: { ...m.author, avatarUrl: this.image(m.author.avatarUrl) } });
  fixPack = (p: ModpackListing): ModpackListing => ({ ...p, thumbnailUrl: this.image(p.thumbnailUrl), author: { ...p.author, avatarUrl: this.image(p.author.avatarUrl) } });

  async creator(username: string): Promise<{ user: CommunityUser; mods: RemoteMod[]; modpacks: ModpackListing[] }> {
    const r = await this.req<{ user: CommunityUser; mods: RemoteMod[]; modpacks: ModpackListing[] }>('GET', `/api/creators/${encodeURIComponent(username)}`);
    return { user: this.fixUser(r.user), mods: r.mods.map(this.fixMod), modpacks: r.modpacks.map(this.fixPack) };
  }

  async updateProfile(patch: { displayName?: string; bio?: string; links?: { label: string; url: string }[] }): Promise<CommunityUser> {
    const u = this.fixUser(await this.req<CommunityUser>('PATCH', '/api/me', patch));
    await this.changed();
    return u;
  }

  async uploadAvatar(filePath: string): Promise<CommunityUser> {
    const u = this.fixUser(await this.upload<CommunityUser>('/api/me/avatar', filePath));
    await this.changed();
    return u;
  }

  report(input: { targetType: 'mod' | 'modpack' | 'creator'; targetId: string; reason: string; details: string }): Promise<void> {
    return this.req('POST', '/api/reports', input);
  }

  moderationQueue(): Promise<ModerationItem[]> {
    return this.req('GET', '/api/moderation/queue');
  }

  moderate(input: { kind: 'mod' | 'modpack'; id: string; action: 'approve' | 'reject'; reason: string }): Promise<void> {
    return this.req('POST', `/api/moderation/${input.kind}/${encodeURIComponent(input.id)}/${input.action}`, { reason: input.reason });
  }

  reports(): Promise<ReportItem[]> {
    return this.req('GET', '/api/moderation/reports');
  }

  resolveReport(id: string, note: string): Promise<void> {
    return this.req('POST', `/api/moderation/reports/${encodeURIComponent(id)}/resolve`, { note });
  }

  setVerified(username: string, verified: boolean): Promise<void> {
    return this.req('POST', `/api/moderation/users/${encodeURIComponent(username)}/verify`, { verified });
  }

  postAnnouncement(input: { title: string; body: string }): Promise<Announcement> {
    return this.req('POST', '/api/announcements', input);
  }

  // ------------------------------------------------------------- publishing

  myListings(): Promise<MyListing[]> {
    return this.req('GET', '/api/my/listings');
  }

  async publishMod(input: PublishModInput, onProgress?: (label: string, fraction: number | null) => void): Promise<MyListing> {
    if (!(await this.token())) throw new UnderuneError('AUTH_REQUIRED', 'Sign in to the community to publish.');
    const check = await validatePublishFile(input.filePath, input.gameId);
    if (!check.ok) throw new UnderuneError('UNSAFE_ARCHIVE', check.errors.join(' '));
    onProgress?.('Creating listing', null);
    const created = await this.req<{ id: string; versionId: string }>('POST', '/api/mods', {
      name: input.name, summary: input.summary, description: input.description, gameId: input.gameId, category: input.category, version: input.version,
      compatibleVersions: input.compatibleVersions, dependencies: input.dependencies, installMethod: input.installMethod, changelog: input.changelog,
      license: input.license, knownIssues: input.knownIssues
    });
    await this.upload(`/api/mods/${created.id}/versions/${created.versionId}/file`, input.filePath, { 'X-File-Name': basename(input.filePath) }, (s, t) => onProgress?.('Uploading mod file', s / t));
    if (input.thumbnailPath) await this.upload(`/api/mods/${created.id}/images?kind=thumbnail`, input.thumbnailPath, {}, (s, t) => onProgress?.('Uploading preview image', s / t));
    for (const shot of input.screenshotPaths.slice(0, 8)) await this.upload(`/api/mods/${created.id}/images?kind=screenshot`, shot, {}, (s, t) => onProgress?.('Uploading screenshots', s / t));
    onProgress?.('Submitting for review', null);
    return this.req<MyListing>('POST', `/api/mods/${created.id}/submit`);
  }

  updateMod(id: string, patch: { summary?: string; description?: string; category?: string; knownIssues?: string }): Promise<MyListing> {
    return this.req('PATCH', `/api/mods/${encodeURIComponent(id)}`, patch);
  }

  async uploadModVersion(id: string, input: { version: string; changelog: string; filePath: string; compatibleVersions: string[] }, gameId: GameId, onProgress?: (label: string, f: number | null) => void): Promise<MyListing> {
    const check = await validatePublishFile(input.filePath, gameId);
    if (!check.ok) throw new UnderuneError('UNSAFE_ARCHIVE', check.errors.join(' '));
    const v = await this.req<{ versionId: string }>('POST', `/api/mods/${encodeURIComponent(id)}/versions`, { version: input.version, changelog: input.changelog, compatibleVersions: input.compatibleVersions });
    await this.upload(`/api/mods/${encodeURIComponent(id)}/versions/${v.versionId}/file`, input.filePath, { 'X-File-Name': basename(input.filePath) }, (s, t) => onProgress?.('Uploading new version', s / t));
    return this.req<MyListing>('POST', `/api/mods/${encodeURIComponent(id)}/submit`);
  }

  async publishModpack(input: PublishModpackInput): Promise<MyListing> {
    if (!(await this.token())) throw new UnderuneError('AUTH_REQUIRED', 'Sign in to the community to publish.');
    if (input.mods.some((m) => m.source === 'embedded')) {
      throw new UnderuneError('INVALID_INPUT', 'Community modpacks can only reference published mods (GameBanana, Game Jolt or community mods). Export a .underunepack file to share packs with your own files.');
    }
    const created = await this.req<{ id: string }>('POST', '/api/modpacks', {
      name: input.name, summary: input.summary, description: input.description, gameId: input.gameId, version: input.version, chapter: input.chapter,
      mods: input.mods, compatibleVersions: input.compatibleVersions, changelog: input.changelog
    });
    if (input.thumbnailPath) await this.upload(`/api/modpacks/${created.id}/images`, input.thumbnailPath);
    return this.req<MyListing>('POST', `/api/modpacks/${created.id}/submit`);
  }

  withdraw(kind: 'mod' | 'modpack', id: string): Promise<MyListing> {
    return this.req('POST', `/api/${kind === 'mod' ? 'mods' : 'modpacks'}/${encodeURIComponent(id)}/withdraw`);
  }

  // ------------------------------------------------------------- browsing helpers

  async modDetails(id: string): Promise<RemoteModDetails & { status?: string }> {
    const d = await this.req<RemoteModDetails & { status?: string }>('GET', `/api/mods/${encodeURIComponent(id)}`);
    return { ...this.fixMod(d), description: d.description, images: d.images.map((i) => this.image(i)).filter((x): x is string => !!x), files: d.files, license: d.license, credits: d.credits, changelog: d.changelog, requirements: d.requirements, knownIssues: d.knownIssues, compatibleVersions: d.compatibleVersions, status: d.status };
  }

  async modpacks(q: { gameId?: GameId; search?: string; sort?: string }): Promise<ModpackListing[]> {
    const p = new URLSearchParams();
    if (q.gameId) p.set('game', q.gameId);
    if (q.search) p.set('search', q.search);
    if (q.sort) p.set('sort', q.sort);
    return (await this.req<ModpackListing[]>('GET', `/api/modpacks?${p}`)).map(this.fixPack);
  }

  async modpack(id: string): Promise<ModpackDetails> {
    const d = await this.req<ModpackDetails>('GET', `/api/modpacks/${encodeURIComponent(id)}`);
    return { ...d, ...this.fixPack(d), images: d.images.map((i) => this.image(i)).filter((x): x is string => !!x) };
  }

  async authHeader(): Promise<Record<string, string>> {
    const t = await this.token();
    return t ? { Authorization: `Bearer ${t}` } : {};
  }
}
/* Made by Crumbs + 21kid */
