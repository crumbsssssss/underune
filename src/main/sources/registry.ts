/** Keeps the list of mod sources and answers "which source handles this?". */
import { UnderuneError } from '@shared/errors';
import type { GameId } from '@shared/games';
import type { ModSourceId, ModSourceInfo } from '@shared/types';
import type { ModProvider } from './types';

export class SourceRegistry {
  private providers = new Map<ModSourceId, ModProvider>();

  register(p: ModProvider): void {
    this.providers.set(p.id, p);
  }

  get(id: ModSourceId): ModProvider {
    const p = this.providers.get(id);
    if (!p) throw new UnderuneError('SOURCE_UNAVAILABLE', 'That mod source is not available.');
    const info = p.info();
    if (!info.available) throw new UnderuneError('SOURCE_UNAVAILABLE', info.unavailableReason ?? `${info.name} is not available.`);
    return p;
  }

  list(gameId?: GameId): ModSourceInfo[] {
    const infos = [...this.providers.values()].map((p) => p.info(gameId));
    infos.push({
      id: 'local',
      name: 'From a file',
      description: 'Install a mod archive (.zip, .7z, .rar) or patch (.xdelta) that you already downloaded.',
      available: true,
      unavailableReason: null,
      sorts: [],
      supportsCategories: false,
      supportsSearch: false,
      homepage: null
    });
    return infos;
  }
}
/* Made by Crumbs + 21kid */
