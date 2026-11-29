/** Mods published on the configured Underune community server, as a mod source. */
import { UnderuneError } from '@shared/errors';
import type { GameId } from '@shared/games';
import type { BrowseQuery, BrowseResult, ModCategory, ModSourceInfo, RemoteModDetails, SortOption } from '@shared/types';
import type { CommunityService } from '../community/communityService';
import type { ModProvider, ResolvedDownload } from './types';

export const UNDERUNE_SORTS: SortOption[] = [
  { id: 'downloads', label: 'Most downloaded', mode: 'server' },
  { id: 'newest', label: 'Newest', mode: 'server' },
  { id: 'updated', label: 'Recently updated', mode: 'server' },
  { id: 'name', label: 'Name (A–Z)', mode: 'server' }
];

export class UnderuneProvider implements ModProvider {
  readonly id = 'underune' as const;
  constructor(private readonly community: CommunityService) {}

  info(): ModSourceInfo {
    const configured = !!this.community.baseUrl();
    return {
      id: 'underune',
      name: 'Underune Community',
      description: 'Mods published by creators on your Underune community server. Every upload is checked and reviewed by moderators.',
      available: configured,
      unavailableReason: configured ? null : 'Connect to an Underune community server in Settings → Community to browse community mods.',
      sorts: UNDERUNE_SORTS,
      supportsCategories: true,
      supportsSearch: true,
      homepage: this.community.baseUrl()
    };
  }

  async browse(q: BrowseQuery): Promise<BrowseResult> {
    const p = new URLSearchParams({ game: q.gameId, page: String(q.page ?? 1), perPage: String(q.perPage ?? 24), sort: q.sort ?? 'downloads' });
    if (q.search) p.set('search', q.search);
    if (q.categoryId) p.set('category', q.categoryId);
    // No caching: on your own community server, freshly approved mods must show up at once.
    const r = await this.community.req<BrowseResult>('GET', `/api/mods?${p}`);
    return { ...r, items: r.items.map(this.community.fixMod) };
  }

  details(id: string): Promise<RemoteModDetails> {
    return this.community.modDetails(id);
  }

  async categories(): Promise<ModCategory[]> {
    const info = await this.community.req<{ categories: string[] }>('GET', '/api/info', undefined, { auth: false, cacheMs: 600_000 });
    return info.categories.map((c) => ({ id: c, name: c, itemCount: null }));
  }

  async resolveDownload(modId: string, fileId: string, _gameId: GameId): Promise<ResolvedDownload> {
    const d = await this.community.modDetails(modId);
    const f = d.files.find((x) => x.id === fileId);
    if (!f) throw new UnderuneError('NOT_FOUND', 'That file is not available.');
    return {
      url: this.community.absolute(`/api/files/${encodeURIComponent(fileId)}/download`)!,
      fileName: f.fileName,
      sizeBytes: f.sizeBytes,
      checksum: f.sha256 ? { algorithm: 'sha256', value: f.sha256 } : null,
      headers: await this.community.authHeader(),
      sourceScan: 'validated',
      containsExecutable: false
    };
  }
}
/* Made by Crumbs + 21kid */
