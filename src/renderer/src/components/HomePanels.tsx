/**
 * Extra Home dashboard panels. Each one loads real data on its own and shows
 * a friendly empty or error state - never invented numbers.
 */
import { useEffect, useMemo, useState } from 'react';
import { Boxes, Download, Flame, Megaphone, Package, Puzzle } from 'lucide-react';
import { formatBytes, formatCount, formatRelative, formatSpeed } from '@shared/format';
import type { Announcement, InstalledMod, ModpackListing, RemoteMod } from '@shared/types';
import type { GameId } from '@shared/games';
import { api, errorText } from '../api';
import { useApp } from '../store';
import { Button, EmptyState, Progress } from './ui';

export function PopularModsPanel() {
  const games = useApp((s) => s.games);
  const navigate = useApp((s) => s.navigate);
  const gameId: GameId = games.find((g) => g.definition.id === 'deltarune' && !g.locked) ? 'deltarune' : games.find((g) => g.definition.id === 'undertale' && !g.locked) ? 'undertale' : 'deltarune';
  const [items, setItems] = useState<RemoteMod[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api('mods.browse', { source: 'gamebanana', gameId, sort: 'Generic_MostDownloaded', page: 1, perPage: 5 })
      .then((r) => setItems(r.items.filter((m) => !m.hasContentWarning).slice(0, 4)))
      .catch((e) => setError(errorText(e).title));
  }, [gameId]);
  return (
    <div className="card">
      <div className="card-head"><div className="icon-tile"><Flame size={16} /></div><h3>Popular mods</h3><span className="spacer" /><Button size="sm" variant="ghost" onClick={() => navigate('mods', { game: gameId })}>See all</Button></div>
      {error && <div className="muted" style={{ fontSize: 13 }}>Could not load GameBanana: {error}</div>}
      {!items && !error && <div className="skeleton" style={{ height: 180 }} />}
      {items?.map((m) => (
        <div key={m.id} className="list-row" style={{ cursor: 'pointer' }} onClick={() => navigate('mods', { game: gameId, search: m.name })}>
          {m.thumbnailUrl ? <img className="thumb" src={m.thumbnailUrl} alt="" style={{ objectFit: 'cover' }} /> : <div className="thumb"><Puzzle size={16} /></div>}
          <div className="grow">
            <div className="truncate" style={{ fontWeight: 600 }}>{m.name}</div>
            <div className="muted" style={{ fontSize: 12 }}>by {m.author.name}{m.stats.likes !== null ? ` · ${formatCount(m.stats.likes)} likes` : ''} · GameBanana</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function RecentModsPanel() {
  const navigate = useApp((s) => s.navigate);
  const instances = useApp((s) => s.instances);
  const [mods, setMods] = useState<InstalledMod[] | null>(null);
  useEffect(() => {
    void api('mods.installed', {}).then(setMods).catch(() => setMods([]));
  }, [instances]);
  const recent = useMemo(() => [...(mods ?? [])].sort((a, b) => b.installedAt.localeCompare(a.installedAt)).slice(0, 4), [mods]);
  return (
    <div className="card">
      <div className="card-head"><div className="icon-tile"><Package size={16} /></div><h3>Recently installed</h3></div>
      {mods === null && <div className="skeleton" style={{ height: 120 }} />}
      {mods && recent.length === 0 && <EmptyState icon={<Puzzle size={20} />} title="No mods yet" action={<Button size="sm" onClick={() => navigate('mods')}>Browse mods</Button>} />}
      {recent.map((m) => (
        <div key={m.id} className="list-row" style={{ cursor: 'pointer' }} onClick={() => navigate('my-mods', { instance: m.instanceId })}>
          {m.thumbnailUrl ? <img className="thumb" src={m.thumbnailUrl} alt="" style={{ objectFit: 'cover' }} /> : <div className="thumb"><Package size={16} /></div>}
          <div className="grow">
            <div className="truncate" style={{ fontWeight: 600 }}>{m.name}</div>
            <div className="muted" style={{ fontSize: 12 }}>{instances.find((i) => i.id === m.instanceId)?.name} · {formatRelative(m.installedAt)}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function FeaturedModpacksPanel() {
  const navigate = useApp((s) => s.navigate);
  const reachable = useApp((s) => s.community?.reachable ?? false);
  const [packs, setPacks] = useState<ModpackListing[] | null>(null);
  useEffect(() => {
    void api('modpacks.browse', { sort: 'downloads' }).then((r) => setPacks(r.items.slice(0, 3))).catch(() => setPacks([]));
  }, [reachable]);
  return (
    <div className="card">
      <div className="card-head"><div className="icon-tile"><Boxes size={16} /></div><h3>Modpacks</h3><span className="spacer" /><Button size="sm" variant="ghost" onClick={() => navigate('modpacks')}>Open</Button></div>
      {packs === null && <div className="skeleton" style={{ height: 120 }} />}
      {packs && packs.length === 0 && <div className="muted" style={{ fontSize: 13 }}>No modpacks yet. Import a .underunepack, export one of your instances, or connect to a community server.</div>}
      {packs?.map((p) => (
        <div key={`${p.source}-${p.id}`} className="list-row" style={{ cursor: 'pointer' }} onClick={() => navigate('modpacks')}>
          <div className="thumb"><Boxes size={16} /></div>
          <div className="grow"><div className="truncate" style={{ fontWeight: 600 }}>{p.name}</div><div className="muted" style={{ fontSize: 12 }}>{p.modCount} mods · {p.source === 'local' ? 'your library' : `by ${p.author.name}`}</div></div>
        </div>
      ))}
    </div>
  );
}

export function DownloadsPanel() {
  const downloads = useApp((s) => s.downloads);
  const navigate = useApp((s) => s.navigate);
  const active = downloads.filter((d) => ['downloading', 'verifying', 'queued', 'paused'].includes(d.state)).slice(0, 3);
  return (
    <div className="card">
      <div className="card-head"><div className="icon-tile"><Download size={16} /></div><h3>Downloads</h3><span className="spacer" /><Button size="sm" variant="ghost" onClick={() => navigate('downloads')}>Open</Button></div>
      {active.length === 0 ? <div className="muted" style={{ fontSize: 13 }}>No downloads running. {downloads.filter((d) => d.state === 'completed').length} completed in your history.</div> : active.map((d) => (
        <div key={d.id} className="col" style={{ gap: 6, padding: '8px 0' }}>
          <div className="row between" style={{ fontSize: 13 }}><strong className="truncate">{d.label}</strong><span className="muted">{d.state === 'downloading' ? formatSpeed(d.speedBps) : d.state}</span></div>
          <Progress value={d.totalBytes ? d.receivedBytes / d.totalBytes : null} active={d.state === 'downloading'} />
          <div className="faint" style={{ fontSize: 11.5 }}>{formatBytes(d.receivedBytes)}{d.totalBytes ? ` of ${formatBytes(d.totalBytes)}` : ''}</div>
        </div>
      ))}
    </div>
  );
}

export function AnnouncementsPanel() {
  const community = useApp((s) => s.community);
  const navigate = useApp((s) => s.navigate);
  const [items, setItems] = useState<Announcement[] | null>(null);
  // Reload when the server, its reachability or the signed-in account changes.
  useEffect(() => {
    if (community?.reachable) void api('community.feed').then((f) => setItems(f.announcements.slice(0, 2))).catch(() => setItems([]));
  }, [community?.reachable, community?.serverUrl, community?.user?.username]);
  return (
    <div className="card">
      <div className="card-head"><div className="icon-tile"><Megaphone size={16} /></div><h3>Announcements</h3></div>
      {!community?.configured ? (
        <div className="muted" style={{ fontSize: 13 }}>Connect to an Underune community server to see announcements. <Button size="sm" variant="ghost" onClick={() => navigate('community')}>Connect</Button></div>
      ) : items === null ? (
        <div className="skeleton" style={{ height: 80 }} />
      ) : items.length === 0 ? (
        <div className="muted" style={{ fontSize: 13 }}>No announcements yet.</div>
      ) : (
        items.map((a) => <div key={a.id} className="list-row" style={{ alignItems: 'flex-start' }}><div className="grow"><strong>{a.title}</strong><div className="muted clamp-2" style={{ fontSize: 12.5 }}>{a.body}</div></div></div>)
      )}
    </div>
  );
}
/* Made by Crumbs + 21kid */
