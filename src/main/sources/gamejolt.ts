/**
 * Game Jolt (https://gamejolt.com).
 *
 * Game Jolt has no official API for browsing, so Underune uses the same
 * public endpoints its website uses (verified 2026-11-28):
 *   /site-api/web/search/games?q=...&page=N             - search
 *   /site-api/web/discover/games/<id>                    - project details
 *   /site-api/web/discover/games/overview/<id>           - builds, media, genuine download count
 *   POST /site-api/web/discover/games/builds/get-download-url/<build>  - temporary download link
 * These endpoints are not a documented third-party API and may change.
 *
 * Game Jolt hosts many standalone fan games. Underune never runs programs
 * from a download: the installer only installs files that match the game.
 * Game Jolt publishes no checksums, so downloads are verified by size and
 * by the archive safety checks only (the UI says so).
 */
import { GAMES, type GameId } from '@shared/games';
import { UnderuneError } from '@shared/errors';
import type { BrowseQuery, BrowseResult, ModCategory, ModSourceInfo, RemoteMod, RemoteModDetails, SortOption } from '@shared/types';
import type { HttpClient } from './http';
import { proxyImage, type ModProvider, type ResolvedDownload } from './types';

const SITE = 'https://gamejolt.com/site-api/web';
const SERVICE = 'Game Jolt';

export const GAMEJOLT_SORTS: SortOption[] = [
  { id: 'relevance', label: 'Best match', mode: 'server' },
  { id: 'likes', label: 'Most liked', mode: 'client' },
  { id: 'followers', label: 'Most followed', mode: 'client' },
  { id: 'newest', label: 'Newest', mode: 'client' },
  { id: 'updated', label: 'Recently updated', mode: 'client' },
  { id: 'name', label: 'Name (A–Z)', mode: 'client' }
];

interface GjGame {
  id: number;
  title: string;
  slug?: string;
  path?: string;
  developer?: { username?: string; display_name?: string; img_avatar?: string; url?: string; id?: number };
  img_thumbnail?: string;
  thumbnail_media_item?: { mediaserver_url?: string; img_url?: string };
  header_media_item?: { mediaserver_url?: string; img_url?: string };
  follower_count?: number;
  like_count?: number;
  posted_on?: number;
  published_on?: number;
  modified_on?: number;
  category?: string;
  development_status?: number;
  tigrs_age?: number;
  has_adult_content?: boolean;
  description_content?: string;
}

interface GjBuild {
  id: number;
  game_package_id: number;
  game_release_id: number;
  type?: string;
  primary_file?: { filename?: string; filesize?: string | number };
  os_windows?: boolean | null;
  os_windows_64?: boolean | null;
  os_other?: boolean | null;
  added_on?: number;
}

const msToIso = (ms: number | undefined): string | null => (ms && ms > 0 ? new Date(ms).toISOString() : null);

/** Game Jolt stores descriptions as a JSON document tree; pull out the text. */
export function gameJoltContentToText(content: string | undefined): string {
  if (!content) return '';
  let doc: unknown;
  try {
    doc = JSON.parse(content);
  } catch {
    return '';
  }
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    const n = node as { type?: string; text?: string; content?: unknown[] };
    if (typeof n.text === 'string') out.push(n.text);
    if (n.type === 'hardBreak') out.push('\n');
    if (Array.isArray(n.content)) n.content.forEach(walk);
    if (n.type === 'paragraph' || n.type === 'heading' || n.type === 'listItem') out.push('\n');
  };
  walk(doc);
  return out.join('').replace(/\n{3,}/g, '\n\n').trim().slice(0, 50_000);
}

export class GameJoltProvider implements ModProvider {
  readonly id = 'gamejolt' as const;

  constructor(private readonly http: HttpClient) {}

  info(): ModSourceInfo {
    return {
      id: 'gamejolt',
      name: 'Game Jolt',
      description: 'Fan projects and mods shared on Game Jolt. Many are standalone fan games.',
      available: true,
      unavailableReason: null,
      sorts: GAMEJOLT_SORTS,
      supportsCategories: false,
      supportsSearch: true,
      homepage: 'https://gamejolt.com'
    };
  }

  private toMod(g: GjGame, gameId: GameId): RemoteMod {
    const thumb = g.thumbnail_media_item?.mediaserver_url ?? g.img_thumbnail ?? g.header_media_item?.mediaserver_url;
    return {
      source: 'gamejolt',
      id: String(g.id),
      name: g.title,
      summary: '',
      author: {
        id: g.developer?.id ? String(g.developer.id) : null,
        name: g.developer?.display_name || g.developer?.username || 'Unknown',
        url: g.developer?.username ? `https://gamejolt.com/@${g.developer.username}` : null,
        avatarUrl: proxyImage(g.developer?.img_avatar)
      },
      gameId,
      category: g.category ?? null,
      version: null,
      thumbnailUrl: proxyImage(thumb),
      pageUrl: `https://gamejolt.com/games/${g.slug ?? g.path ?? 'game'}/${g.id}`,
      createdAt: msToIso(g.published_on ?? g.posted_on),
      updatedAt: msToIso(g.modified_on),
      stats: { downloads: null, likes: g.like_count ?? null, views: null },
      tags: [],
      kind: 'unknown',
      hasContentWarning: !!g.has_adult_content || (g.tigrs_age ?? 0) >= 3,
      isObsolete: false
    };
  }

  async browse(q: BrowseQuery): Promise<BrowseResult> {
    const page = Math.max(1, q.page ?? 1);
    const query = `${GAMES[q.gameId].gamejoltQuery} ${q.search?.trim() ?? ''}`.trim().slice(0, 120);
    const r = await this.http.json<{ payload: { games?: GjGame[]; gamesCount?: number; perPage?: number } }>(
      `${SITE}/search/games?q=${encodeURIComponent(query)}&page=${page}`,
      { service: SERVICE, cacheMs: 120_000 }
    );
    const games = r.payload?.games ?? [];
    let items = games.map((g) => this.toMod(g, q.gameId));
    const by: Record<string, (a: RemoteMod, b: RemoteMod) => number> = {
      likes: (a, b) => (b.stats.likes ?? 0) - (a.stats.likes ?? 0),
      followers: (a, b) => (games.find((g) => String(g.id) === b.id)?.follower_count ?? 0) - (games.find((g) => String(g.id) === a.id)?.follower_count ?? 0),
      newest: (a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
      updated: (a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
      name: (a, b) => a.name.localeCompare(b.name)
    };
    if (q.sort && by[q.sort]) items = [...items].sort(by[q.sort]);
    const perPage = r.payload?.perPage ?? 36;
    const total = r.payload?.gamesCount ?? null;
    return {
      items,
      page,
      perPage,
      total,
      hasMore: total !== null ? page * perPage < total : games.length >= perPage,
      notice: `Results for "${query}" on Game Jolt. Game Jolt mostly hosts standalone fan games; Underune only installs downloads that contain files for your game.${q.sort && q.sort !== 'relevance' ? ' Sorting applies to the results on this page.' : ''}`
    };
  }

  async details(id: string, gameId: GameId): Promise<RemoteModDetails> {
    if (!/^\d+$/.test(id)) throw new UnderuneError('INVALID_INPUT', 'Invalid Game Jolt project id.');
    const [g, o] = await Promise.all([
      this.http.json<{ payload: { game: GjGame } }>(`${SITE}/discover/games/${id}`, { service: SERVICE, cacheMs: 60_000 }),
      this.http.json<{ payload: { builds?: GjBuild[]; packages?: { id: number; title?: string }[]; releases?: { id: number; version_number?: string }[]; downloadCount?: number; mediaItems?: { type?: string; img_url?: string; mediaserver_url?: string }[] } }>(
        `${SITE}/discover/games/overview/${id}`,
        { service: SERVICE, cacheMs: 60_000 }
      )
    ]);
    const game = g.payload?.game;
    if (!game) throw new UnderuneError('NOT_FOUND', 'This project is no longer available on Game Jolt.');
    const base = this.toMod(game, gameId);
    const overview = o.payload ?? {};
    const pkgs = new Map((overview.packages ?? []).map((p) => [p.id, p.title ?? 'Package']));
    const releases = new Map((overview.releases ?? []).map((r) => [r.id, r.version_number ?? '']));
    const builds = (overview.builds ?? []).filter((b) => (b.type ?? 'downloadable') === 'downloadable' && b.primary_file?.filename);
    const description = gameJoltContentToText(game.description_content);
    return {
      ...base,
      summary: description.slice(0, 300),
      stats: { ...base.stats, downloads: typeof overview.downloadCount === 'number' ? overview.downloadCount : null },
      description,
      images: (overview.mediaItems ?? []).filter((m) => m.type !== 'video').map((m) => proxyImage(m.mediaserver_url ?? m.img_url)).filter((x): x is string => !!x).slice(0, 12),
      files: builds.map((b) => ({
        id: String(b.id),
        fileName: b.primary_file!.filename!,
        sizeBytes: Number(b.primary_file!.filesize) || null,
        description: [pkgs.get(b.game_package_id), releases.get(b.game_release_id) ? `v${releases.get(b.game_release_id)}` : null, b.os_windows || b.os_windows_64 ? 'Windows' : b.os_other ? 'Other' : null]
          .filter(Boolean)
          .join(' · '),
        addedAt: msToIso(b.added_on),
        downloads: null,
        md5: null,
        sha256: null,
        sourceScan: null,
        containsExecutable: null,
        label: pkgs.get(b.game_package_id) ?? null
      })),
      license: null,
      credits: game.developer ? [{ group: 'Developer', names: [base.author.name] }] : [],
      changelog: [],
      requirements: [],
      knownIssues: [],
      compatibleVersions: []
    };
  }

  async categories(): Promise<ModCategory[]> {
    return [];
  }

  async resolveDownload(modId: string, fileId: string, gameId: GameId): Promise<ResolvedDownload> {
    const d = await this.details(modId, gameId);
    const file = d.files.find((f) => f.id === fileId);
    if (!file) throw new UnderuneError('NOT_FOUND', 'That build is no longer available on Game Jolt.');
    const r = await this.http.json<{ payload: { url?: string } }>(`${SITE}/discover/games/builds/get-download-url/${encodeURIComponent(fileId)}`, {
      service: SERVICE,
      method: 'POST',
      body: {}
    });
    const url = r.payload?.url;
    if (!url) throw new UnderuneError('SOURCE_UNAVAILABLE', 'Game Jolt did not provide a download link.');
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !/(^|\.)gamejolt\.(net|com)$/i.test(parsed.hostname)) {
      throw new UnderuneError('SOURCE_UNAVAILABLE', 'Game Jolt returned an unexpected download link.');
    }
    return { url, fileName: file.fileName, sizeBytes: file.sizeBytes, checksum: null, sourceScan: null, containsExecutable: null };
  }
}
/* Made by Crumbs + 21kid */
