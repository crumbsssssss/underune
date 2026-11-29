/**
 * GameBanana (https://gamebanana.com) - the largest Undertale/Deltarune mod
 * site. Uses GameBanana's public JSON API (apiv11), the same one its website
 * uses. Verified endpoints (see the development journal):
 *   Mod/Index?_aFilters[Generic_Game]=<game>&_sSort=<sort>   - listings
 *   Util/Search/Results?_sModelName=Mod&_idGameRow=<game>     - search
 *   Mod/<id>/ProfilePage                                       - details + files (MD5, size, downloads, scan)
 *   Mod/<id>/Updates                                           - changelog
 *   Mod/Categories?_idGameRow=<game>                           - categories
 * Game ids: Undertale = 5506, Deltarune = 6755.
 */
import { GAMES, type GameId } from '@shared/games';
import { UnderuneError } from '@shared/errors';
import { unixToIso } from '@shared/format';
import type { BrowseQuery, BrowseResult, ModCategory, ModSourceInfo, RemoteMod, RemoteModDetails, RemoteModFile, SortOption } from '@shared/types';
import type { HttpClient } from './http';
import { htmlToText } from './http';
import { proxyImage, type ModProvider, type ResolvedDownload } from './types';

const API = 'https://gamebanana.com/apiv11';
const SERVICE = 'GameBanana';

export const GAMEBANANA_SORTS: SortOption[] = [
  { id: 'Generic_MostDownloaded', label: 'Most downloaded', mode: 'server' },
  { id: 'Generic_MostLiked', label: 'Most liked', mode: 'server' },
  { id: 'Generic_MostViewed', label: 'Most viewed', mode: 'server' },
  { id: 'Generic_LatestUpdated', label: 'Recently updated', mode: 'server' },
  { id: 'Generic_Newest', label: 'Newest', mode: 'server' },
  { id: 'Generic_MostCommented', label: 'Most discussed', mode: 'server' },
  { id: 'Generic_Oldest', label: 'Oldest', mode: 'server' },
  { id: 'name', label: 'Name (A–Z)', mode: 'client' }
];

interface GbImage {
  _sBaseUrl: string;
  _sFile: string;
  _sFile220?: string;
  _sFile530?: string;
  _sFile800?: string;
}
interface GbRecord {
  _idRow: number;
  _sName: string;
  _sProfileUrl: string;
  _tsDateAdded?: number;
  _tsDateModified?: number;
  _tsDateUpdated?: number;
  _aPreviewMedia?: { _aImages?: GbImage[] };
  _aSubmitter?: { _idRow: number; _sName: string; _sProfileUrl?: string; _sAvatarUrl?: string };
  _aRootCategory?: { _sName: string };
  _aCategory?: { _sName: string };
  _sVersion?: string;
  _aTags?: (string | { _sTitle?: string; _sValue?: string })[];
  _nLikeCount?: number;
  _nViewCount?: number;
  _nDownloadCount?: number;
  _bHasContentRatings?: boolean;
  _bIsObsolete?: boolean;
  _sModelName?: string;
}
interface GbFile {
  _idRow: number;
  _sFile: string;
  _nFilesize: number;
  _sDescription?: string;
  _tsDateAdded?: number;
  _nDownloadCount?: number;
  _sDownloadUrl: string;
  _sMd5Checksum?: string;
  _sAnalysisState?: string;
  _sAnalysisResult?: string;
  _bContainsExe?: boolean | null;
}
interface GbProfile extends GbRecord {
  _sText?: string;
  _sDescription?: string;
  _sLicense?: string;
  _aFiles?: GbFile[];
  _aCredits?: { _sGroupName?: string; _aAuthors?: { _sName: string; _sRole?: string }[] }[];
  _bHasUpdates?: boolean;
  _bIsPrivate?: boolean;
  _bIsTrashed?: boolean;
  _bIsWithheld?: boolean;
}

const image = (img: GbImage | undefined, size: 220 | 530 | 800): string | null => {
  if (!img) return null;
  const file = size === 220 ? img._sFile220 : size === 530 ? img._sFile530 : img._sFile800;
  return proxyImage(`${img._sBaseUrl}/${file ?? img._sFile}`);
};

export class GameBananaProvider implements ModProvider {
  readonly id = 'gamebanana' as const;

  constructor(private readonly http: HttpClient) {}

  info(): ModSourceInfo {
    return {
      id: 'gamebanana',
      name: 'GameBanana',
      description: 'The biggest community library of Undertale and Deltarune mods.',
      available: true,
      unavailableReason: null,
      sorts: GAMEBANANA_SORTS,
      supportsCategories: true,
      supportsSearch: true,
      homepage: 'https://gamebanana.com'
    };
  }

  private gameRow(gameId: GameId): number {
    const id = GAMES[gameId].gamebananaGameId;
    if (!id) throw new UnderuneError('SOURCE_UNAVAILABLE', `GameBanana does not list ${GAMES[gameId].title} mods.`);
    return id;
  }

  private toMod(r: GbRecord, gameId: GameId): RemoteMod {
    return {
      source: 'gamebanana',
      id: String(r._idRow),
      name: r._sName,
      summary: '',
      author: {
        id: r._aSubmitter ? String(r._aSubmitter._idRow) : null,
        name: r._aSubmitter?._sName ?? 'Unknown',
        url: r._aSubmitter?._sProfileUrl ?? null,
        avatarUrl: proxyImage(r._aSubmitter?._sAvatarUrl)
      },
      gameId,
      category: r._aRootCategory?._sName ?? r._aCategory?._sName ?? null,
      version: r._sVersion || null,
      thumbnailUrl: image(r._aPreviewMedia?._aImages?.[0], 530),
      pageUrl: r._sProfileUrl,
      createdAt: unixToIso(r._tsDateAdded),
      updatedAt: unixToIso(r._tsDateUpdated || r._tsDateModified || r._tsDateAdded),
      stats: { downloads: typeof r._nDownloadCount === 'number' ? r._nDownloadCount : null, likes: r._nLikeCount ?? null, views: r._nViewCount ?? null },
      tags: (r._aTags ?? []).map((t) => (typeof t === 'string' ? t : t._sValue ?? t._sTitle ?? '')).filter(Boolean).slice(0, 6),
      kind: 'mod',
      hasContentWarning: !!r._bHasContentRatings,
      isObsolete: !!r._bIsObsolete
    };
  }

  async browse(q: BrowseQuery): Promise<BrowseResult> {
    const game = this.gameRow(q.gameId);
    const page = Math.max(1, q.page ?? 1);
    const perPage = Math.min(50, Math.max(5, q.perPage ?? 24));
    const sort = GAMEBANANA_SORTS.find((s) => s.id === q.sort) ?? GAMEBANANA_SORTS[0];
    let records: GbRecord[];
    let total: number | null;
    let complete: boolean;
    if (q.search && q.search.trim()) {
      const url = `${API}/Util/Search/Results?_sModelName=Mod&_sOrder=best_match&_idGameRow=${game}&_sSearchString=${encodeURIComponent(q.search.trim().slice(0, 100))}&_nPage=${page}&_nPerpage=${perPage}`;
      const r = await this.http.json<{ _aMetadata: { _nRecordCount: number; _bIsComplete: boolean }; _aRecords: GbRecord[] }>(url, { service: SERVICE, cacheMs: 120_000 });
      records = (r._aRecords ?? []).filter((x) => !x._sModelName || x._sModelName === 'Mod');
      total = r._aMetadata?._nRecordCount ?? null;
      complete = r._aMetadata?._bIsComplete ?? true;
    } else {
      const params = new URLSearchParams({ _nPage: String(page), _nPerpage: String(perPage), _sSort: sort.mode === 'server' ? sort.id : 'Generic_MostDownloaded' });
      params.set('_aFilters[Generic_Game]', String(game));
      if (q.categoryId) params.set('_aFilters[Generic_Category]', String(Number(q.categoryId)));
      const r = await this.http.json<{ _aMetadata: { _nRecordCount: number; _bIsComplete: boolean }; _aRecords: GbRecord[] }>(`${API}/Mod/Index?${params}`, {
        service: SERVICE,
        cacheMs: 120_000
      });
      records = r._aRecords ?? [];
      total = r._aMetadata?._nRecordCount ?? null;
      complete = r._aMetadata?._bIsComplete ?? true;
    }
    let items = records.map((r) => this.toMod(r, q.gameId));
    if (sort.id === 'name') items = items.sort((a, b) => a.name.localeCompare(b.name));
    const notice =
      q.gameId === 'deltarune-demo'
        ? 'GameBanana lists all Deltarune mods together. Many mods are made for the full game, so check that a mod supports the demo before installing.'
        : q.search && sort.mode === 'server' && sort.id !== GAMEBANANA_SORTS[0].id
          ? 'Search results are ordered by best match.'
          : sort.mode === 'client'
            ? 'Sorted by name within this page (GameBanana cannot sort by name).'
            : null;
    return { items, page, perPage, total, hasMore: !complete, notice };
  }

  private profile(id: string): Promise<GbProfile> {
    if (!/^\d+$/.test(id)) throw new UnderuneError('INVALID_INPUT', 'Invalid GameBanana mod id.');
    return this.http.json<GbProfile>(`${API}/Mod/${id}/ProfilePage`, { service: SERVICE, cacheMs: 60_000 });
  }

  async details(id: string, gameId: GameId): Promise<RemoteModDetails> {
    const p = await this.profile(id);
    if (p._bIsPrivate || p._bIsTrashed || p._bIsWithheld) throw new UnderuneError('NOT_FOUND', 'This mod is no longer available on GameBanana.');
    const base = this.toMod(p, gameId);
    const files: RemoteModFile[] = (p._aFiles ?? []).map((f) => ({
      id: String(f._idRow),
      fileName: f._sFile,
      sizeBytes: f._nFilesize ?? null,
      description: f._sDescription ?? '',
      addedAt: unixToIso(f._tsDateAdded),
      downloads: typeof f._nDownloadCount === 'number' ? f._nDownloadCount : null,
      md5: f._sMd5Checksum && /^[0-9a-f]{32}$/i.test(f._sMd5Checksum) ? f._sMd5Checksum.toLowerCase() : null,
      sha256: null,
      sourceScan: f._sAnalysisState === 'done' ? f._sAnalysisResult ?? null : f._sAnalysisState ?? null,
      containsExecutable: f._bContainsExe ?? null,
      label: null
    }));
    let changelog: RemoteModDetails['changelog'] = [];
    if (p._bHasUpdates) {
      try {
        const u = await this.http.json<{ _aRecords: { _sName?: string; _sVersion?: string; _tsDateAdded?: number; _sText?: string; _aChangeLog?: { text: string; cat: string }[] }[] }>(
          `${API}/Mod/${id}/Updates?_nPage=1&_nPerpage=10`,
          { service: SERVICE, cacheMs: 300_000 }
        );
        changelog = (u._aRecords ?? []).map((r) => ({
          version: r._sVersion || r._sName || 'Update',
          date: unixToIso(r._tsDateAdded),
          text: [r._sName, ...(r._aChangeLog ?? []).map((c) => `• [${c.cat}] ${c.text}`), htmlToText(r._sText)].filter(Boolean).join('\n')
        }));
      } catch {
        /* the changelog is optional */
      }
    }
    return {
      ...base,
      summary: htmlToText(p._sDescription).slice(0, 300),
      stats: { ...base.stats, downloads: typeof p._nDownloadCount === 'number' ? p._nDownloadCount : null },
      description: htmlToText(p._sText),
      images: (p._aPreviewMedia?._aImages ?? []).map((img) => image(img, 800)).filter((x): x is string => !!x).slice(0, 12),
      files,
      license: htmlToText(p._sLicense) || null,
      credits: (p._aCredits ?? []).map((c) => ({ group: c._sGroupName ?? 'Credits', names: (c._aAuthors ?? []).map((a) => (a._sRole ? `${a._sName} (${a._sRole})` : a._sName)) })),
      changelog,
      requirements: [],
      knownIssues: [],
      compatibleVersions: []
    };
  }

  async categories(gameId: GameId): Promise<ModCategory[]> {
    const game = this.gameRow(gameId);
    const r = await this.http.json<{ _idRow: number; _sName: string; _nItemCount?: number }[]>(`${API}/Mod/Categories?_idGameRow=${game}&_sSort=a_to_z&_bShowEmpty=true`, {
      service: SERVICE,
      cacheMs: 3_600_000
    });
    return (r ?? []).map((c) => ({ id: String(c._idRow), name: c._sName, itemCount: c._nItemCount ?? null }));
  }

  async resolveDownload(modId: string, fileId: string): Promise<ResolvedDownload> {
    const p = await this.profile(modId);
    const f = (p._aFiles ?? []).find((x) => String(x._idRow) === String(fileId));
    if (!f) throw new UnderuneError('NOT_FOUND', 'That file is no longer available on GameBanana.');
    const url = new URL(f._sDownloadUrl);
    if (url.protocol !== 'https:' || !/(^|\.)gamebanana\.com$/i.test(url.hostname)) throw new UnderuneError('SOURCE_UNAVAILABLE', 'GameBanana returned an unexpected download link.');
    return {
      url: url.toString(),
      fileName: f._sFile,
      sizeBytes: f._nFilesize ?? null,
      checksum: f._sMd5Checksum && /^[0-9a-f]{32}$/i.test(f._sMd5Checksum) ? { algorithm: 'md5', value: f._sMd5Checksum.toLowerCase() } : null,
      sourceScan: f._sAnalysisResult ?? null,
      containsExecutable: f._bContainsExe ?? null
    };
  }
}
/* Made by Crumbs + 21kid */
