/** Interface every mod source (GameBanana, Game Jolt, Underune community) implements. */
import type { GameId } from '@shared/games';
import type { BrowseQuery, BrowseResult, ModCategory, ModSourceId, ModSourceInfo, RemoteModDetails } from '@shared/types';

export interface ResolvedDownload {
  url: string;
  fileName: string;
  sizeBytes: number | null;
  checksum: { algorithm: 'md5' | 'sha256'; value: string } | null;
  headers?: Record<string, string>;
  sourceScan: string | null;
  containsExecutable: boolean | null;
}

export interface ModProvider {
  readonly id: ModSourceId;
  info(gameId?: GameId): ModSourceInfo;
  browse(q: BrowseQuery): Promise<BrowseResult>;
  details(id: string, gameId: GameId): Promise<RemoteModDetails>;
  categories(gameId: GameId): Promise<ModCategory[]>;
  resolveDownload(modId: string, fileId: string, gameId: GameId): Promise<ResolvedDownload>;
}

/** Remote images are shown through the cached underune-art://remote/ proxy (see main/system/imageProxy.ts). */
export const proxyImage = (url: string | null | undefined): string | null =>
  url && /^https:\/\//i.test(url) ? `underune-art://remote/${encodeURIComponent(url)}` : null;
/* Made by Crumbs + 21kid */
