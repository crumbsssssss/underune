/**
 * Underune community server - all API routes.
 *
 * Publishing flow:  create listing (draft) -> upload file (validated with the
 * same rules as the launcher) -> optional images -> submit -> moderator
 * approves or rejects -> approved listings appear in the community browser.
 * Nothing uploaded is ever executed by the server.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, mkdirSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { GAMES, isGameId } from '../../src/shared/games';
import { LIMITS, extensionOf, sniffImageType, normalizeArchivePath } from '../../src/shared/fileRules';
import type {
  ActivityItem, Announcement, CommunityUser, ModerationItem, ModpackDetails, ModpackListing, ModpackManifest, MyListing, RemoteMod, RemoteModDetails, ReportItem
} from '../../src/shared/types';
import { validatePublishFile } from '../../src/main/mods/publishValidation';
import { ServerDb } from './db';
import {
  createSession, hashPassword, hashToken, requireStaff, requireUser, userFromRequest, validateDisplayName, validatePassword, validateUsername, verifyPassword, type UserRow
} from './auth';
import { HttpError, RateLimiter, Router, SECURITY_HEADERS, clientIp, readJson, receiveUpload, sendJson, type Ctx } from './router';

export interface ServerConfig {
  dataDir: string;
  name: string;
  version: string;
  firstUserIsAdmin: boolean;
  trustProxy: boolean;
  guidelines: string;
  /** Requests per minute allowed for sign-in/registration per IP (default 12). */
  authPerMinute?: number;
}

export const DEFAULT_GUIDELINES = [
  'Be kind. Harassment, hate speech and personal attacks are removed.',
  'Only upload work you made or have permission to share, and credit others.',
  'Never upload game files (data.win) or full copies of the games - publish xdelta patches instead.',
  'No programs, scripts or installers in uploads. Underune never runs them.',
  'Mark mature content clearly; do not upload illegal content.',
  "Report problems instead of re-uploading other people's mods."
].join('\n');

const now = () => new Date().toISOString();
const str = (v: unknown, max: number, field: string, min = 0): string => {
  if (typeof v !== 'string') {
    if (min === 0 && (v === undefined || v === null)) return '';
    throw new HttpError(400, 'INVALID_INPUT', `${field} is required.`);
  }
  const s = v.trim();
  if (s.length < min) throw new HttpError(400, 'INVALID_INPUT', `${field} is too short.`);
  if (s.length > max) throw new HttpError(400, 'INVALID_INPUT', `${field} is too long (max ${max} characters).`);
  return s;
};
const strList = (v: unknown, maxItems: number, maxLen: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean).slice(0, maxItems).map((x) => x.slice(0, maxLen)) : [];
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}$/;
const CATEGORIES = ['Gameplay', 'Graphics', 'UI', 'Characters', 'Music', 'Sound', 'Quality of Life', 'Difficulty', 'Content', 'Total Conversions', 'Utilities', 'Other'];

interface ModRow {
  id: string;
  owner_id: string;
  name: string;
  summary: string;
  description: string;
  game_id: string;
  category: string;
  license: string;
  known_issues: string;
  dependencies_json: string;
  install_method: string;
  status: string;
  status_reason: string | null;
  thumbnail_image_id: string | null;
  downloads: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}
interface PackRow {
  id: string;
  owner_id: string;
  name: string;
  summary: string;
  description: string;
  game_id: string;
  chapter: number | null;
  status: string;
  status_reason: string | null;
  thumbnail_image_id: string | null;
  downloads: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export function createCommunityServer(config: ServerConfig): { server: Server; db: ServerDb; close: () => Promise<void> } {
  mkdirSync(config.dataDir, { recursive: true });
  const db = new ServerDb(join(config.dataDir, 'community.db'));
  const filesDir = join(config.dataDir, 'files');
  const imagesDir = join(config.dataDir, 'images');
  const tmpDir = join(config.dataDir, 'tmp');
  const limiter = new RateLimiter({
    auth: { max: config.authPerMinute ?? 12, windowMs: 60_000 },
    upload: { max: 40, windowMs: 3_600_000 },
    report: { max: 20, windowMs: 3_600_000 },
    api: { max: 600, windowMs: 60_000 }
  });
  const router = new Router();
  const R = router.route.bind(router);

  // ------------------------------------------------------------- mappers
  const counts = (userId: string) => ({
    mods: db.get<{ c: number }>("SELECT COUNT(*) c FROM mods WHERE owner_id = ? AND status = 'approved'", userId)!.c,
    packs: db.get<{ c: number }>("SELECT COUNT(*) c FROM modpacks WHERE owner_id = ? AND status = 'approved'", userId)!.c
  });
  const toUser = (u: UserRow): CommunityUser => {
    const c = counts(u.id);
    return {
      id: u.id,
      username: u.username,
      displayName: u.display_name,
      bio: u.bio,
      avatarUrl: u.avatar_image_id ? `/api/images/${u.avatar_image_id}` : null,
      links: JSON.parse(u.links_json),
      role: u.role,
      verified: u.verified === 1,
      createdAt: u.created_at,
      modCount: Number(c.mods),
      modpackCount: Number(c.packs)
    };
  };
  const owner = (id: string) => db.get<UserRow>('SELECT * FROM users WHERE id = ?', id)!;
  const latestApproved = (modId: string) =>
    db.get<{ id: string; version: string; changelog: string; compatible_json: string; file_id: string; created_at: string }>(
      "SELECT * FROM mod_versions WHERE mod_id = ? AND status = 'approved' AND file_id IS NOT NULL ORDER BY created_at DESC LIMIT 1",
      modId
    );
  const toRemoteMod = (m: ModRow): RemoteMod => {
    const o = owner(m.owner_id);
    const v = latestApproved(m.id) ?? db.get<{ version: string }>('SELECT version FROM mod_versions WHERE mod_id = ? ORDER BY created_at DESC LIMIT 1', m.id);
    return {
      source: 'underune',
      id: m.id,
      name: m.name,
      summary: m.summary,
      author: { id: o.id, name: o.display_name, url: null, avatarUrl: o.avatar_image_id ? `/api/images/${o.avatar_image_id}` : null },
      gameId: m.game_id as RemoteMod['gameId'],
      category: m.category,
      version: v?.version ?? null,
      thumbnailUrl: m.thumbnail_image_id ? `/api/images/${m.thumbnail_image_id}` : null,
      pageUrl: null,
      createdAt: m.published_at ?? m.created_at,
      updatedAt: m.updated_at,
      stats: { downloads: m.downloads, likes: null, views: null },
      tags: [],
      kind: 'mod',
      hasContentWarning: false,
      isObsolete: false
    };
  };
  const packManifest = (packId: string, approvedOnly: boolean) =>
    db.get<{ id: string; version: string; changelog: string; compatible_json: string; manifest_json: string; file_id: string | null; created_at: string }>(
      `SELECT * FROM modpack_versions WHERE modpack_id = ? ${approvedOnly ? "AND status = 'approved'" : ''} ORDER BY created_at DESC LIMIT 1`,
      packId
    );
  const toPack = (p: PackRow): ModpackListing => {
    const o = owner(p.owner_id);
    const v = packManifest(p.id, p.status === 'approved') ?? packManifest(p.id, false);
    const manifest = v ? (JSON.parse(v.manifest_json) as ModpackManifest) : null;
    return {
      source: 'underune',
      id: p.id,
      name: p.name,
      summary: p.summary,
      author: { id: o.id, name: o.display_name, url: null, avatarUrl: o.avatar_image_id ? `/api/images/${o.avatar_image_id}` : null },
      gameId: p.game_id as ModpackListing['gameId'],
      version: v?.version ?? '—',
      modCount: manifest?.mods.length ?? 0,
      thumbnailUrl: p.thumbnail_image_id ? `/api/images/${p.thumbnail_image_id}` : null,
      createdAt: p.published_at ?? p.created_at,
      updatedAt: p.updated_at,
      downloads: p.downloads,
      category: null
    };
  };
  const canSee = (status: string, ownerId: string, viewer: UserRow | null) =>
    status === 'approved' || viewer?.id === ownerId || viewer?.role === 'moderator' || viewer?.role === 'admin';
  const activity = (kind: ActivityItem['kind'], title: string, subtitle: string, targetType: ActivityItem['targetType'], targetId: string) =>
    db.run('INSERT INTO activity (id, kind, title, subtitle, target_type, target_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)', randomUUID(), kind, title, subtitle, targetType, targetId, now());

  // ------------------------------------------------------------- info & auth
  R('GET', '/api/health', () => ({ ok: true, name: config.name, version: config.version, time: now() }));
  R('GET', '/api/info', () => ({ name: config.name, version: config.version, guidelines: config.guidelines, categories: CATEGORIES }));

  R('POST', '/api/auth/register', async ({ req, ip }) => {
    limiter.check('auth', ip);
    const body = await readJson(req);
    const username = validateUsername(body.username);
    const password = validatePassword(body.password);
    if (db.get('SELECT id FROM users WHERE username = ? COLLATE NOCASE OR display_name = ? COLLATE NOCASE', username, username)) {
      throw new HttpError(409, 'CONFLICT', 'That username is already taken.');
    }
    const displayName = validateDisplayName(db, body.displayName || username, null);
    const first = db.get<{ c: number }>('SELECT COUNT(*) c FROM users')!.c === 0;
    const id = randomUUID();
    // Nobody starts verified - not even the first admin. The badge only ever
    // comes from an explicit moderator decision (POST /api/moderation/users/:u/verify).
    db.run(
      'INSERT INTO users (id, username, display_name, password_hash, role, verified, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
      id, username, displayName, hashPassword(password), first && config.firstUserIsAdmin ? 'admin' : 'user', now()
    );
    activity('creator-joined', displayName, 'joined the community', 'creator', username);
    return { token: createSession(db, id), user: toUser(owner(id)) };
  });

  R('POST', '/api/auth/login', async ({ req, ip }) => {
    limiter.check('auth', ip);
    const body = await readJson(req);
    const u = typeof body.username === 'string' ? db.get<UserRow>('SELECT * FROM users WHERE username = ? COLLATE NOCASE', body.username) : undefined;
    // Always run a hash comparison so timing does not reveal which usernames exist.
    const ok = verifyPassword(typeof body.password === 'string' ? body.password : '', u?.password_hash ?? hashPassword('timing-equalizer-1'));
    if (!u || !ok) throw new HttpError(401, 'AUTH_REQUIRED', 'Wrong username or password.');
    return { token: createSession(db, u.id), user: toUser(u) };
  });

  R('POST', '/api/auth/logout', ({ req }) => {
    const m = String(req.headers.authorization ?? '').match(/^Bearer (.+)$/);
    if (m) db.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(m[1]));
    return { ok: true };
  });

  R('GET', '/api/me', ({ req }) => toUser(requireUser(db, req)));

  R('PATCH', '/api/me', async ({ req }) => {
    const u = requireUser(db, req);
    const body = await readJson(req);
    const displayName = body.displayName !== undefined ? validateDisplayName(db, body.displayName, { id: u.id, username: u.username, role: u.role }) : u.display_name;
    const bio = body.bio !== undefined ? str(body.bio, 600, 'Bio') : u.bio;
    let links = JSON.parse(u.links_json) as { label: string; url: string }[];
    if (Array.isArray(body.links)) {
      links = body.links.slice(0, 5).map((l: { label?: unknown; url?: unknown }) => {
        const url = str(l?.url, 300, 'Link');
        if (!/^https:\/\//i.test(url)) throw new HttpError(400, 'INVALID_INPUT', 'Links must start with https://');
        return { label: str(l?.label, 40, 'Link label') || new URL(url).hostname, url };
      });
    }
    db.run('UPDATE users SET display_name = ?, bio = ?, links_json = ? WHERE id = ?', displayName, bio, JSON.stringify(links), u.id);
    return toUser(owner(u.id));
  });

  // ------------------------------------------------------------- images
  const storeImage = async (req: IncomingMessage, ownerId: string): Promise<string> => {
    await mkdir(imagesDir, { recursive: true });
    const id = randomUUID();
    const tmp = join(tmpDir, `${id}.img`);
    await mkdir(tmpDir, { recursive: true });
    const { size } = await receiveUpload(req, tmp, LIMITS.maxImageBytes);
    const head = (await readFile(tmp)).subarray(0, 16);
    const type = sniffImageType(head);
    if (!type) {
      await rm(tmp, { force: true });
      throw new HttpError(400, 'INVALID_INPUT', 'Images must be PNG, JPEG or WebP files.');
    }
    await rename(tmp, join(imagesDir, id));
    db.run('INSERT INTO images (id, owner_id, mime, size, created_at) VALUES (?, ?, ?, ?, ?)', id, ownerId, `image/${type}`, size, now());
    return id;
  };

  R('PUT', '/api/me/avatar', async ({ req, ip }) => {
    limiter.check('upload', ip);
    const u = requireUser(db, req);
    const id = await storeImage(req, u.id);
    db.run('UPDATE users SET avatar_image_id = ? WHERE id = ?', id, u.id);
    return toUser(owner(u.id));
  });

  R('GET', '/api/images/:id', async ({ params, res }) => {
    if (!/^[0-9a-f-]{36}$/.test(params.id)) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
    const img = db.get<{ mime: string; size: number }>('SELECT mime, size FROM images WHERE id = ?', params.id);
    if (!img) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': img.mime, 'Content-Length': img.size, 'Cache-Control': 'public, max-age=86400' });
    createReadStream(join(imagesDir, params.id)).pipe(res);
    return STREAMED;
  });

  // ------------------------------------------------------------- creators
  R('GET', '/api/creators', ({ query }) => {
    const sort = query.get('sort') ?? 'popular';
    const search = (query.get('search') ?? '').trim().slice(0, 60);
    const order =
      sort === 'new' ? 'u.created_at DESC' : sort === 'name' ? 'u.display_name COLLATE NOCASE' : '(SELECT COALESCE(SUM(downloads),0) FROM mods WHERE owner_id = u.id AND status = \'approved\') DESC, u.created_at';
    const rows = db.all<UserRow>(`SELECT u.* FROM users u ${search ? 'WHERE u.display_name LIKE ? OR u.username LIKE ?' : ''} ORDER BY ${order} LIMIT 60`, ...(search ? [`%${search}%`, `%${search}%`] : []));
    return rows.map(toUser);
  });

  R('GET', '/api/creators/:username', ({ params, req }) => {
    const u = db.get<UserRow>('SELECT * FROM users WHERE username = ? COLLATE NOCASE', params.username);
    if (!u) throw new HttpError(404, 'NOT_FOUND', 'That creator does not exist.');
    const viewer = userFromRequest(db, req);
    const mods = db.all<ModRow>('SELECT * FROM mods WHERE owner_id = ? ORDER BY updated_at DESC', u.id).filter((m) => canSee(m.status, m.owner_id, viewer) && m.status !== 'withdrawn');
    const packs = db.all<PackRow>('SELECT * FROM modpacks WHERE owner_id = ? ORDER BY updated_at DESC', u.id).filter((p) => canSee(p.status, p.owner_id, viewer) && p.status !== 'withdrawn');
    return { user: toUser(u), mods: mods.map(toRemoteMod), modpacks: packs.map(toPack) };
  });

  // ------------------------------------------------------------- mods: browse
  R('GET', '/api/mods', ({ query }) => {
    const game = query.get('game');
    const search = (query.get('search') ?? '').trim().slice(0, 100);
    const category = query.get('category');
    const sort = query.get('sort') ?? 'downloads';
    const page = Math.max(1, Number(query.get('page')) || 1);
    const perPage = Math.min(50, Math.max(5, Number(query.get('perPage')) || 24));
    const where = ["status = 'approved'"];
    const params: string[] = [];
    if (game && isGameId(game)) {
      where.push('game_id = ?');
      params.push(game);
    }
    if (category) {
      where.push('category = ?');
      params.push(category);
    }
    if (search) {
      where.push('(name LIKE ? OR summary LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    const order = sort === 'newest' ? 'published_at DESC' : sort === 'updated' ? 'updated_at DESC' : sort === 'name' ? 'name COLLATE NOCASE' : 'downloads DESC, published_at DESC';
    const total = db.get<{ c: number }>(`SELECT COUNT(*) c FROM mods WHERE ${where.join(' AND ')}`, ...params)!.c;
    const rows = db.all<ModRow>(`SELECT * FROM mods WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, String(perPage), String((page - 1) * perPage));
    return { items: rows.map(toRemoteMod), page, perPage, total: Number(total), hasMore: page * perPage < Number(total), notice: null };
  });

  const getMod = (id: string, viewer: UserRow | null): ModRow => {
    const m = db.get<ModRow>('SELECT * FROM mods WHERE id = ?', id);
    if (!m || !canSee(m.status, m.owner_id, viewer)) throw new HttpError(404, 'NOT_FOUND', 'That mod does not exist or is not public.');
    return m;
  };

  R('GET', '/api/mods/:id', ({ params, req }) => {
    const viewer = userFromRequest(db, req);
    const m = getMod(params.id, viewer);
    const showAll = viewer?.id === m.owner_id || viewer?.role === 'moderator' || viewer?.role === 'admin';
    const versions = db.all<{ id: string; version: string; changelog: string; compatible_json: string; file_id: string | null; status: string; created_at: string }>(
      `SELECT * FROM mod_versions WHERE mod_id = ? ${showAll ? '' : "AND status = 'approved'"} ORDER BY created_at DESC`,
      m.id
    );
    const files = versions
      .filter((v) => v.file_id)
      .map((v) => {
        const f = db.get<{ id: string; sha256: string; size: number; file_name: string; downloads: number; created_at: string }>('SELECT * FROM files WHERE id = ?', v.file_id)!;
        return { id: f.id, fileName: f.file_name, sizeBytes: f.size, description: `Version ${v.version}${v.status !== 'approved' ? ` (${v.status})` : ''}`, addedAt: f.created_at, downloads: f.downloads, md5: null, sha256: f.sha256, sourceScan: 'validated', containsExecutable: false, label: v.version };
      });
    const images = db.all<{ image_id: string }>('SELECT image_id FROM mod_images WHERE mod_id = ? ORDER BY sort', m.id).map((i) => `/api/images/${i.image_id}`);
    const latest = versions[0];
    const details: RemoteModDetails & { status: string; statusReason: string | null } = {
      ...toRemoteMod(m),
      description: m.description,
      images: m.thumbnail_image_id ? [`/api/images/${m.thumbnail_image_id}`, ...images] : images,
      files,
      license: m.license,
      credits: [{ group: 'Creator', names: [owner(m.owner_id).display_name] }],
      changelog: versions.map((v) => ({ version: v.version, date: v.created_at, text: v.changelog })),
      requirements: JSON.parse(m.dependencies_json),
      knownIssues: m.known_issues ? [m.known_issues] : [],
      compatibleVersions: latest ? JSON.parse(latest.compatible_json) : [],
      status: m.status,
      statusReason: m.status_reason
    };
    return details;
  });

  // ------------------------------------------------------------- mods: publish
  R('POST', '/api/mods', async ({ req }) => {
    const u = requireUser(db, req);
    const b = await readJson(req);
    const gameId = b.gameId;
    if (!isGameId(gameId)) throw new HttpError(400, 'INVALID_INPUT', 'Choose the game this mod is for.');
    const category = CATEGORIES.includes(String(b.category)) ? String(b.category) : 'Other';
    const version = str(b.version, 32, 'Version', 1);
    if (!VERSION.test(version)) throw new HttpError(400, 'INVALID_INPUT', 'Versions may use letters, numbers, dots and dashes (e.g. 1.2.0).');
    const id = randomUUID();
    const t = now();
    db.tx(() => {
      db.run(
        `INSERT INTO mods (id, owner_id, name, summary, description, game_id, category, license, known_issues, dependencies_json, install_method, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
        id, u.id, str(b.name, 80, 'Name', 3), str(b.summary, 200, 'Summary', 10), str(b.description, 20000, 'Description', 20), gameId, category,
        str(b.license, 200, 'License', 2), str(b.knownIssues, 2000, 'Known issues'), JSON.stringify(strList(b.dependencies, 20, 120)), b.installMethod === 'manifest' ? 'manifest' : 'auto', t, t
      );
      db.run('INSERT INTO mod_versions (id, mod_id, version, changelog, compatible_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', randomUUID(), id, version, str(b.changelog, 5000, 'Changelog'), JSON.stringify(strList(b.compatibleVersions, 20, 20)), 'draft', t);
    });
    const v = db.get<{ id: string }>('SELECT id FROM mod_versions WHERE mod_id = ?', id)!;
    return { id, versionId: v.id };
  });

  const ownMod = (req: IncomingMessage, id: string) => {
    const u = requireUser(db, req);
    const m = db.get<ModRow>('SELECT * FROM mods WHERE id = ?', id);
    if (!m) throw new HttpError(404, 'NOT_FOUND', 'That mod does not exist.');
    if (m.owner_id !== u.id) throw new HttpError(403, 'FORBIDDEN', 'Only the creator can change this mod.');
    return { u, m };
  };

  R('PUT', '/api/mods/:id/versions/:vid/file', async ({ req, params, ip }) => {
    limiter.check('upload', ip);
    const { u, m } = ownMod(req, params.id);
    const v = db.get<{ id: string; file_id: string | null; status: string }>('SELECT * FROM mod_versions WHERE id = ? AND mod_id = ?', params.vid, m.id);
    if (!v) throw new HttpError(404, 'NOT_FOUND', 'That version does not exist.');
    if (v.status === 'approved') throw new HttpError(409, 'CONFLICT', 'Approved versions cannot be replaced. Publish a new version instead.');
    const fileName = normalizeArchivePath(String(req.headers['x-file-name'] ?? 'mod.zip'));
    if (!fileName.ok || fileName.path.includes('/')) throw new HttpError(400, 'INVALID_INPUT', 'Invalid file name.');
    if (!['.zip', '.7z', '.rar', '.xdelta', '.vcdiff', '.xdelta3'].includes(extensionOf(fileName.path))) throw new HttpError(400, 'INVALID_INPUT', 'Upload a .zip, .7z, .rar or .xdelta file.');
    await mkdir(tmpDir, { recursive: true });
    const id = randomUUID();
    const tmp = join(tmpDir, `${id}${extensionOf(fileName.path)}`);
    const { size, sha256 } = await receiveUpload(req, tmp, LIMITS.maxUploadBytes);
    const report = await validatePublishFile(tmp, m.game_id as never, fileName.path).catch((err) => ({ ok: false, errors: [(err as Error).message], warnings: [], format: 'unknown' }));
    if (!report.ok) {
      await rm(tmp, { force: true });
      throw new HttpError(422, 'UNSAFE_ARCHIVE', report.errors.join(' '));
    }
    await mkdir(filesDir, { recursive: true });
    await rename(tmp, join(filesDir, id));
    db.tx(() => {
      db.run('INSERT INTO files (id, owner_id, sha256, size, file_name, format, validation_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, u.id, sha256, size, fileName.path, report.format, JSON.stringify(report), now());
      db.run('UPDATE mod_versions SET file_id = ? WHERE id = ?', id, v.id);
      db.run('UPDATE mods SET updated_at = ? WHERE id = ?', now(), m.id);
    });
    return { fileId: id, sha256, size, warnings: report.warnings };
  });

  R('PUT', '/api/mods/:id/images', async ({ req, params, query, ip }) => {
    limiter.check('upload', ip);
    const { u, m } = ownMod(req, params.id);
    const kind = query.get('kind') === 'screenshot' ? 'screenshot' : 'thumbnail';
    const shots = db.get<{ c: number }>('SELECT COUNT(*) c FROM mod_images WHERE mod_id = ?', m.id)!.c;
    if (kind === 'screenshot' && shots >= LIMITS.maxScreenshots) throw new HttpError(400, 'INVALID_INPUT', `At most ${LIMITS.maxScreenshots} screenshots.`);
    const id = await storeImage(req, u.id);
    if (kind === 'thumbnail') db.run('UPDATE mods SET thumbnail_image_id = ?, updated_at = ? WHERE id = ?', id, now(), m.id);
    else db.run('INSERT INTO mod_images (mod_id, image_id, sort) VALUES (?, ?, ?)', m.id, id, Number(shots));
    return { imageId: id };
  });

  R('POST', '/api/mods/:id/submit', ({ req, params }) => {
    const { m } = ownMod(req, params.id);
    const pending = db.all<{ id: string; file_id: string | null }>("SELECT id, file_id FROM mod_versions WHERE mod_id = ? AND status IN ('draft','rejected')", m.id);
    if (!pending.some((v) => v.file_id)) throw new HttpError(400, 'INVALID_INPUT', 'Upload the mod file before submitting.');
    db.tx(() => {
      for (const v of pending.filter((x) => x.file_id)) db.run("UPDATE mod_versions SET status = 'pending' WHERE id = ?", v.id);
      if (m.status === 'draft' || m.status === 'rejected' || m.status === 'withdrawn') db.run("UPDATE mods SET status = 'pending', status_reason = NULL, updated_at = ? WHERE id = ?", now(), m.id);
    });
    return listing('mod', m.id);
  });

  R('PATCH', '/api/mods/:id', async ({ req, params }) => {
    const { m } = ownMod(req, params.id);
    const b = await readJson(req);
    db.run(
      'UPDATE mods SET summary = ?, description = ?, category = ?, known_issues = ?, updated_at = ? WHERE id = ?',
      b.summary !== undefined ? str(b.summary, 200, 'Summary', 10) : m.summary,
      b.description !== undefined ? str(b.description, 20000, 'Description', 20) : m.description,
      b.category !== undefined && CATEGORIES.includes(String(b.category)) ? String(b.category) : m.category,
      b.knownIssues !== undefined ? str(b.knownIssues, 2000, 'Known issues') : m.known_issues,
      now(), m.id
    );
    return listing('mod', m.id);
  });

  R('POST', '/api/mods/:id/versions', async ({ req, params }) => {
    const { m } = ownMod(req, params.id);
    const b = await readJson(req);
    const version = str(b.version, 32, 'Version', 1);
    if (!VERSION.test(version)) throw new HttpError(400, 'INVALID_INPUT', 'Invalid version.');
    if (db.get('SELECT id FROM mod_versions WHERE mod_id = ? AND version = ?', m.id, version)) throw new HttpError(409, 'CONFLICT', 'That version already exists.');
    const vid = randomUUID();
    db.run('INSERT INTO mod_versions (id, mod_id, version, changelog, compatible_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', vid, m.id, version, str(b.changelog, 5000, 'Changelog', 3), JSON.stringify(strList(b.compatibleVersions, 20, 20)), 'draft', now());
    return { versionId: vid };
  });

  R('POST', '/api/mods/:id/withdraw', ({ req, params }) => {
    const { m } = ownMod(req, params.id);
    db.run("UPDATE mods SET status = 'withdrawn', updated_at = ? WHERE id = ?", now(), m.id);
    return listing('mod', m.id);
  });

  // ------------------------------------------------------------- files
  R('GET', '/api/files/:id/download', async ({ params, req, res, ip }) => {
    const f = db.get<{ id: string; size: number; file_name: string; sha256: string }>('SELECT * FROM files WHERE id = ?', params.id);
    if (!f) throw new HttpError(404, 'NOT_FOUND', 'File not found.');
    const viewer = userFromRequest(db, req);
    const version = db.get<{ mod_id: string; status: string }>('SELECT mod_id, status FROM mod_versions WHERE file_id = ?', f.id);
    const packVersion = db.get<{ modpack_id: string; status: string }>('SELECT modpack_id, status FROM modpack_versions WHERE file_id = ?', f.id);
    const parent = version
      ? db.get<{ owner_id: string }>('SELECT owner_id FROM mods WHERE id = ?', version.mod_id)
      : packVersion
        ? db.get<{ owner_id: string }>('SELECT owner_id FROM modpacks WHERE id = ?', packVersion.modpack_id)
        : undefined;
    const status = version?.status ?? packVersion?.status ?? 'draft';
    if (!parent || !canSee(status, parent.owner_id, viewer)) throw new HttpError(404, 'NOT_FOUND', 'File not found.');
    // Count a download once per client per day (genuine numbers, no inflation).
    const client = createHash('sha256').update(`${ip}|${req.headers['user-agent'] ?? ''}`).digest('hex').slice(0, 32);
    const counted = db.run('INSERT OR IGNORE INTO download_log (file_id, client_hash, day) VALUES (?, ?, ?)', f.id, client, now().slice(0, 10));
    if (counted && status === 'approved') {
      db.run('UPDATE files SET downloads = downloads + 1 WHERE id = ?', f.id);
      if (version) db.run('UPDATE mods SET downloads = downloads + 1 WHERE id = ?', version.mod_id);
      if (packVersion) db.run('UPDATE modpacks SET downloads = downloads + 1 WHERE id = ?', packVersion.modpack_id);
    }
    const st = await stat(join(filesDir, f.id));
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/octet-stream',
      'Content-Length': st.size,
      'Content-Disposition': `attachment; filename="${f.file_name.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
      'X-Content-SHA256': f.sha256
    });
    createReadStream(join(filesDir, f.id)).pipe(res);
    return STREAMED;
  });

  // ------------------------------------------------------------- modpacks
  const validateManifest = (b: Record<string, unknown>, gameId: string): ModpackManifest => {
    const mods = Array.isArray(b.mods) ? b.mods : [];
    if (mods.length === 0 || mods.length > 100) throw new HttpError(400, 'INVALID_INPUT', 'A modpack needs between 1 and 100 mods.');
    const refs = mods.map((r: Record<string, unknown>) => {
      const source = String(r?.source);
      const name = str(r?.name, 120, 'Mod name', 1);
      if (source === 'gamebanana' || source === 'gamejolt' || source === 'underune') {
        const modId = str(r.modId, 64, 'Mod id', 1);
        const fileId = str(r.fileId, 64, 'File id', 1);
        return { source, modId, fileId, name, optional: !!r.optional } as ModpackManifest['mods'][number];
      }
      if (source === 'embedded') {
        const path = normalizeArchivePath(String(r.path ?? ''));
        if (!path.ok || typeof r.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.sha256)) throw new HttpError(400, 'INVALID_INPUT', 'Invalid embedded mod reference.');
        return { source: 'embedded', path: path.path, name, sha256: r.sha256, optional: !!r.optional } as ModpackManifest['mods'][number];
      }
      throw new HttpError(400, 'INVALID_INPUT', `Unknown mod source "${source}".`);
    });
    const chapter = b.chapter === null || b.chapter === undefined ? null : Number(b.chapter);
    return {
      format: 1,
      name: str(b.name, 80, 'Name', 3),
      version: str(b.version, 32, 'Version', 1),
      gameId: gameId as ModpackManifest['gameId'],
      chapter: Number.isInteger(chapter) ? chapter : null,
      description: str(b.summary, 200, 'Summary', 10),
      author: '',
      mods: refs,
      changelog: str(b.changelog, 5000, 'Changelog')
    };
  };

  R('POST', '/api/modpacks', async ({ req }) => {
    const u = requireUser(db, req);
    const b = await readJson(req, 512 * 1024);
    const gameId = b.gameId;
    if (!isGameId(gameId)) throw new HttpError(400, 'INVALID_INPUT', 'Choose the game this modpack is for.');
    const manifest = validateManifest(b, gameId);
    manifest.author = u.display_name;
    if (!VERSION.test(manifest.version)) throw new HttpError(400, 'INVALID_INPUT', 'Invalid version.');
    const id = randomUUID();
    const t = now();
    db.tx(() => {
      db.run(
        `INSERT INTO modpacks (id, owner_id, name, summary, description, game_id, chapter, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`,
        id, u.id, manifest.name, manifest.description, str(b.description, 20000, 'Description', 20), gameId, manifest.chapter, t, t
      );
      db.run('INSERT INTO modpack_versions (id, modpack_id, version, changelog, compatible_json, manifest_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', randomUUID(), id, manifest.version, manifest.changelog ?? '', JSON.stringify(strList(b.compatibleVersions, 20, 20)), JSON.stringify(manifest), 'draft', t);
    });
    const v = db.get<{ id: string }>('SELECT id FROM modpack_versions WHERE modpack_id = ?', id)!;
    return { id, versionId: v.id };
  });

  const ownPack = (req: IncomingMessage, id: string) => {
    const u = requireUser(db, req);
    const p = db.get<PackRow>('SELECT * FROM modpacks WHERE id = ?', id);
    if (!p) throw new HttpError(404, 'NOT_FOUND', 'That modpack does not exist.');
    if (p.owner_id !== u.id) throw new HttpError(403, 'FORBIDDEN', 'Only the creator can change this modpack.');
    return { u, p };
  };

  R('PUT', '/api/modpacks/:id/images', async ({ req, params, ip }) => {
    limiter.check('upload', ip);
    const { u, p } = ownPack(req, params.id);
    const id = await storeImage(req, u.id);
    db.run('UPDATE modpacks SET thumbnail_image_id = ?, updated_at = ? WHERE id = ?', id, now(), p.id);
    return { imageId: id };
  });

  R('POST', '/api/modpacks/:id/submit', ({ req, params }) => {
    const { p } = ownPack(req, params.id);
    db.tx(() => {
      db.run("UPDATE modpack_versions SET status = 'pending' WHERE modpack_id = ? AND status IN ('draft','rejected')", p.id);
      if (p.status !== 'approved') db.run("UPDATE modpacks SET status = 'pending', status_reason = NULL, updated_at = ? WHERE id = ?", now(), p.id);
    });
    return listing('modpack', p.id);
  });

  R('POST', '/api/modpacks/:id/withdraw', ({ req, params }) => {
    const { p } = ownPack(req, params.id);
    db.run("UPDATE modpacks SET status = 'withdrawn', updated_at = ? WHERE id = ?", now(), p.id);
    return listing('modpack', p.id);
  });

  R('GET', '/api/modpacks', ({ query }) => {
    const game = query.get('game');
    const search = (query.get('search') ?? '').trim().slice(0, 100);
    const sort = query.get('sort') ?? 'downloads';
    const where = ["status = 'approved'"];
    const params: string[] = [];
    if (game && isGameId(game)) {
      where.push('game_id = ?');
      params.push(game);
    }
    if (search) {
      where.push('(name LIKE ? OR summary LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    const order = sort === 'newest' ? 'published_at DESC' : sort === 'updated' ? 'updated_at DESC' : sort === 'name' ? 'name COLLATE NOCASE' : 'downloads DESC';
    return db.all<PackRow>(`SELECT * FROM modpacks WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 100`, ...params).map(toPack);
  });

  R('GET', '/api/modpacks/:id', ({ params, req }) => {
    const viewer = userFromRequest(db, req);
    const p = db.get<PackRow>('SELECT * FROM modpacks WHERE id = ?', params.id);
    if (!p || !canSee(p.status, p.owner_id, viewer)) throw new HttpError(404, 'NOT_FOUND', 'That modpack does not exist or is not public.');
    const v = packManifest(p.id, p.status === 'approved' && viewer?.id !== p.owner_id) ?? packManifest(p.id, false)!;
    const versions = db.all<{ version: string; changelog: string; created_at: string }>('SELECT version, changelog, created_at FROM modpack_versions WHERE modpack_id = ? ORDER BY created_at DESC', p.id);
    const details: ModpackDetails = {
      ...toPack(p),
      description: p.description,
      manifest: JSON.parse(v.manifest_json),
      images: p.thumbnail_image_id ? [`/api/images/${p.thumbnail_image_id}`] : [],
      changelog: versions.map((x) => ({ version: x.version, date: x.created_at, text: x.changelog }))
    };
    return details;
  });

  // ------------------------------------------------------------- my listings
  const listing = (kind: 'mod' | 'modpack', id: string): MyListing => {
    if (kind === 'mod') {
      const m = db.get<ModRow>('SELECT * FROM mods WHERE id = ?', id)!;
      const v = db.get<{ version: string }>('SELECT version FROM mod_versions WHERE mod_id = ? ORDER BY created_at DESC LIMIT 1', id);
      return { id, kind, name: m.name, gameId: m.game_id as MyListing['gameId'], status: m.status as MyListing['status'], statusReason: m.status_reason, latestVersion: v?.version ?? null, downloads: m.downloads, createdAt: m.created_at, updatedAt: m.updated_at };
    }
    const p = db.get<PackRow>('SELECT * FROM modpacks WHERE id = ?', id)!;
    const v = packManifest(id, false);
    return { id, kind, name: p.name, gameId: p.game_id as MyListing['gameId'], status: p.status as MyListing['status'], statusReason: p.status_reason, latestVersion: v?.version ?? null, downloads: p.downloads, createdAt: p.created_at, updatedAt: p.updated_at };
  };

  R('GET', '/api/my/listings', ({ req }) => {
    const u = requireUser(db, req);
    return [
      ...db.all<{ id: string }>('SELECT id FROM mods WHERE owner_id = ? ORDER BY updated_at DESC', u.id).map((r) => listing('mod', r.id)),
      ...db.all<{ id: string }>('SELECT id FROM modpacks WHERE owner_id = ? ORDER BY updated_at DESC', u.id).map((r) => listing('modpack', r.id))
    ];
  });

  // ------------------------------------------------------------- reports & moderation
  R('POST', '/api/reports', async ({ req, ip }) => {
    limiter.check('report', ip);
    const u = requireUser(db, req);
    const b = await readJson(req);
    const targetType = String(b.targetType);
    if (!['mod', 'modpack', 'creator'].includes(targetType)) throw new HttpError(400, 'INVALID_INPUT', 'Invalid report target.');
    const targetId = str(b.targetId, 64, 'Target', 1);
    const exists =
      targetType === 'mod' ? db.get('SELECT id FROM mods WHERE id = ?', targetId) : targetType === 'modpack' ? db.get('SELECT id FROM modpacks WHERE id = ?', targetId) : db.get('SELECT id FROM users WHERE username = ? COLLATE NOCASE', targetId);
    if (!exists) throw new HttpError(404, 'NOT_FOUND', 'The reported item does not exist.');
    db.run('INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', randomUUID(), u.id, targetType, targetId, str(b.reason, 80, 'Reason', 3), str(b.details, 2000, 'Details'), now());
    return { ok: true };
  });

  R('GET', '/api/moderation/queue', ({ req }) => {
    requireStaff(db, req);
    const items: ModerationItem[] = [];
    for (const v of db.all<{ id: string; mod_id: string; version: string; file_id: string | null; created_at: string }>("SELECT * FROM mod_versions WHERE status = 'pending' ORDER BY created_at")) {
      const m = db.get<ModRow>('SELECT * FROM mods WHERE id = ?', v.mod_id)!;
      const f = v.file_id ? db.get<{ validation_json: string }>('SELECT validation_json FROM files WHERE id = ?', v.file_id) : undefined;
      const val = f ? (JSON.parse(f.validation_json) as { format: string; entries: number; warnings: string[] }) : null;
      items.push({ id: v.id, kind: 'mod', name: m.name, author: owner(m.owner_id).display_name, gameId: m.game_id as ModerationItem['gameId'], version: v.version, submittedAt: v.created_at, validation: val ? [`${val.format}, ${val.entries} file(s)`, ...val.warnings] : ['No file'] });
    }
    for (const v of db.all<{ id: string; modpack_id: string; version: string; manifest_json: string; created_at: string }>("SELECT * FROM modpack_versions WHERE status = 'pending' ORDER BY created_at")) {
      const p = db.get<PackRow>('SELECT * FROM modpacks WHERE id = ?', v.modpack_id)!;
      const man = JSON.parse(v.manifest_json) as ModpackManifest;
      items.push({ id: v.id, kind: 'modpack', name: p.name, author: owner(p.owner_id).display_name, gameId: p.game_id as ModerationItem['gameId'], version: v.version, submittedAt: v.created_at, validation: [`${man.mods.length} mod reference(s)`] });
    }
    return items;
  });

  R('POST', '/api/moderation/:kind/:versionId/:action', async ({ req, params }) => {
    const staff = requireStaff(db, req);
    const b = await readJson(req).catch(() => ({}) as Record<string, unknown>);
    const approve = params.action === 'approve';
    if (!approve && params.action !== 'reject') throw new HttpError(404, 'NOT_FOUND', 'Unknown action.');
    const reason = approve ? null : str((b as Record<string, unknown>).reason, 500, 'Reason', 3);
    if (params.kind === 'mod') {
      const v = db.get<{ id: string; mod_id: string; version: string }>("SELECT * FROM mod_versions WHERE id = ? AND status = 'pending'", params.versionId);
      if (!v) throw new HttpError(404, 'NOT_FOUND', 'That submission is not waiting for review.');
      const m = db.get<ModRow>('SELECT * FROM mods WHERE id = ?', v.mod_id)!;
      db.tx(() => {
        db.run('UPDATE mod_versions SET status = ? WHERE id = ?', approve ? 'approved' : 'rejected', v.id);
        if (approve) {
          const wasPublished = m.status === 'approved';
          db.run("UPDATE mods SET status = 'approved', status_reason = NULL, published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?", now(), now(), m.id);
          activity(wasPublished ? 'mod-updated' : 'mod-published', m.name, `${wasPublished ? 'updated to' : 'published'} v${v.version} by ${owner(m.owner_id).display_name}`, 'mod', m.id);
        } else if (m.status !== 'approved') {
          db.run("UPDATE mods SET status = 'rejected', status_reason = ?, updated_at = ? WHERE id = ?", reason, now(), m.id);
        }
      });
    } else if (params.kind === 'modpack') {
      const v = db.get<{ id: string; modpack_id: string; version: string }>("SELECT * FROM modpack_versions WHERE id = ? AND status = 'pending'", params.versionId);
      if (!v) throw new HttpError(404, 'NOT_FOUND', 'That submission is not waiting for review.');
      const p = db.get<PackRow>('SELECT * FROM modpacks WHERE id = ?', v.modpack_id)!;
      db.tx(() => {
        db.run('UPDATE modpack_versions SET status = ? WHERE id = ?', approve ? 'approved' : 'rejected', v.id);
        if (approve) {
          db.run("UPDATE modpacks SET status = 'approved', status_reason = NULL, published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?", now(), now(), p.id);
          activity('modpack-published', p.name, `v${v.version} by ${owner(p.owner_id).display_name}`, 'modpack', p.id);
        } else if (p.status !== 'approved') {
          db.run("UPDATE modpacks SET status = 'rejected', status_reason = ?, updated_at = ? WHERE id = ?", reason, now(), p.id);
        }
      });
    } else {
      throw new HttpError(404, 'NOT_FOUND', 'Unknown item type.');
    }
    void staff;
    return { ok: true };
  });

  R('GET', '/api/moderation/reports', ({ req }) => {
    requireStaff(db, req);
    return db.all<{ id: string; target_type: string; target_id: string; reason: string; details: string; reporter_id: string; status: string; created_at: string }>('SELECT * FROM reports ORDER BY status, created_at DESC LIMIT 200').map((r): ReportItem => {
      const targetName =
        r.target_type === 'mod' ? db.get<{ name: string }>('SELECT name FROM mods WHERE id = ?', r.target_id)?.name : r.target_type === 'modpack' ? db.get<{ name: string }>('SELECT name FROM modpacks WHERE id = ?', r.target_id)?.name : r.target_id;
      return { id: r.id, targetType: r.target_type as ReportItem['targetType'], targetId: r.target_id, targetName: targetName ?? '(deleted)', reason: r.reason, details: r.details, reporter: owner(r.reporter_id)?.display_name ?? '?', status: r.status as ReportItem['status'], createdAt: r.created_at };
    });
  });

  R('POST', '/api/moderation/reports/:id/resolve', async ({ req, params }) => {
    const staff = requireStaff(db, req);
    const b = await readJson(req).catch(() => ({}) as Record<string, unknown>);
    const n = db.run("UPDATE reports SET status = 'resolved', resolution_note = ?, resolved_by = ? WHERE id = ?", str((b as Record<string, unknown>).note, 500, 'Note'), staff.id, params.id);
    if (!n) throw new HttpError(404, 'NOT_FOUND', 'Report not found.');
    return { ok: true };
  });

  R('POST', '/api/moderation/users/:username/verify', async ({ req, params }) => {
    const staff = requireStaff(db, req);
    if (staff.role !== 'admin' && staff.role !== 'moderator') throw new HttpError(403, 'FORBIDDEN', 'Not allowed.');
    const b = await readJson(req);
    const n = db.run('UPDATE users SET verified = ? WHERE username = ? COLLATE NOCASE', b.verified ? 1 : 0, params.username);
    if (!n) throw new HttpError(404, 'NOT_FOUND', 'Creator not found.');
    return { ok: true };
  });

  R('GET', '/api/announcements', () =>
    db.all<{ id: string; title: string; body: string; author_id: string; created_at: string }>('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 20').map(
      (a): Announcement => ({ id: a.id, title: a.title, body: a.body, author: owner(a.author_id)?.display_name ?? 'Staff', createdAt: a.created_at })
    )
  );

  R('POST', '/api/announcements', async ({ req }) => {
    const staff = requireStaff(db, req);
    const b = await readJson(req);
    const id = randomUUID();
    db.run('INSERT INTO announcements (id, author_id, title, body, created_at) VALUES (?, ?, ?, ?, ?)', id, staff.id, str(b.title, 120, 'Title', 3), str(b.body, 5000, 'Text', 3), now());
    const a = db.get<{ id: string; title: string; body: string; created_at: string }>('SELECT * FROM announcements WHERE id = ?', id)!;
    return { id, title: a.title, body: a.body, author: staff.display_name, createdAt: a.created_at } satisfies Announcement;
  });

  R('GET', '/api/feed', () => {
    const users = (sql: string) => db.all<UserRow>(sql).map(toUser);
    return {
      announcements: db.all<{ id: string; title: string; body: string; author_id: string; created_at: string }>('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 5').map((a) => ({ id: a.id, title: a.title, body: a.body, author: owner(a.author_id)?.display_name ?? 'Staff', createdAt: a.created_at })),
      activity: db.all<{ id: string; kind: ActivityItem['kind']; title: string; subtitle: string; target_type: ActivityItem['targetType']; target_id: string; at: string }>('SELECT * FROM activity ORDER BY at DESC LIMIT 25').map((a) => ({ id: a.id, kind: a.kind, title: a.title, subtitle: a.subtitle, at: a.at, targetType: a.target_type, targetId: a.target_id })),
      featuredCreators: users("SELECT * FROM users WHERE verified = 1 ORDER BY created_at LIMIT 6"),
      popularCreators: users("SELECT u.* FROM users u WHERE EXISTS (SELECT 1 FROM mods m WHERE m.owner_id = u.id AND m.status = 'approved') ORDER BY (SELECT SUM(downloads) FROM mods m WHERE m.owner_id = u.id AND m.status = 'approved') DESC LIMIT 6"),
      newCreators: users('SELECT * FROM users ORDER BY created_at DESC LIMIT 6'),
      guidelines: config.guidelines
    };
  });

  // ------------------------------------------------------------- server
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const ip = clientIp(req, config.trustProxy);
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      limiter.check('api', ip);
      const match = router.match(req.method ?? 'GET', url.pathname);
      if (match === null) throw new HttpError(404, 'NOT_FOUND', 'Not found.');
      if (match === 'method') throw new HttpError(405, 'INVALID_INPUT', 'Method not allowed.');
      const ctx: Ctx = { req, res, params: match.params, query: url.searchParams, ip };
      const result = await match.handler(ctx);
      if (result !== STREAMED) sendJson(res, 200, result ?? { ok: true });
    } catch (err) {
      if (res.headersSent) return res.destroy();
      if (err instanceof HttpError) return sendJson(res, err.status, { error: { code: err.code, message: err.message } });
      console.error('[underune-server] unexpected error', err);
      sendJson(res, 500, { error: { code: 'INTERNAL', message: 'The server had an unexpected problem.' } });
    }
  });
  server.requestTimeout = 10 * 60_000;
  server.headersTimeout = 30_000;

  return {
    server,
    db,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          db.close();
          resolve();
        });
      })
  };
}

const STREAMED = Symbol('streamed');
void GAMES;
/* Made by Crumbs + 21kid */
