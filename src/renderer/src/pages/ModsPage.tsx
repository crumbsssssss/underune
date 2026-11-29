/**
 * Mods: browse GameBanana, Game Jolt and the Underune community, search,
 * filter by category, sort, and install into an instance with one click.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown, Download, ExternalLink, Eye, FileUp, Flag, Heart, Layers, Package, Plus, RefreshCw, Search, ShieldCheck, TriangleAlert, Users } from 'lucide-react';
import { GAMES, type GameId } from '@shared/games';
import { formatBytes, formatCount, formatDate, formatRelative } from '@shared/format';
import type { BrowseResult, ModCategory, ModSourceId, ModSourceInfo, RemoteMod, RemoteModDetails } from '@shared/types';
import { api, errorText } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, EmptyState, Modal, Notice, Segmented, Spinner } from '../components/ui';
import { InstallFlow, type InstallRequest } from '../components/InstallFlow';
import { CreateInstanceModal } from './InstancesPage';

export function useInstallTarget(gameId: GameId) {
  const instances = useApp((s) => s.instances);
  const settings = useApp((s) => s.settings);
  const games = useApp((s) => s.games);
  const options = useMemo(() => instances.filter((i) => i.gameId === gameId && i.status !== 'creating'), [instances, gameId]);
  const remembered = settings?.games.lastTarget[gameId];
  const def = games.find((g) => g.definition.id === gameId)?.defaultInstanceId;
  const [picked, setPicked] = useState<string | null>(null);
  const id = picked && options.some((o) => o.id === picked) ? picked : remembered && options.some((o) => o.id === remembered) ? remembered : def && options.some((o) => o.id === def) ? def : options[0]?.id ?? null;
  return { options, instanceId: id, setInstanceId: setPicked };
}

export function ModsPage() {
  const route = useApp((s) => s.route);
  const games = useApp((s) => s.games);
  const settings = useApp((s) => s.settings);
  const [sources, setSources] = useState<ModSourceInfo[]>([]);
  const [source, setSource] = useState<ModSourceId>((route.params.source as ModSourceId) || settings?.mods.defaultSource || 'gamebanana');
  const [gameId, setGameId] = useState<GameId>((route.params.game as GameId) || (games.find((g) => !g.locked)?.definition.id ?? 'deltarune'));
  const [search, setSearch] = useState(route.params.search ?? '');
  const [query, setQuery] = useState(route.params.search ?? '');
  const [category, setCategory] = useState<string | null>(null);
  const [categories, setCategories] = useState<ModCategory[]>([]);
  const [sort, setSort] = useState<string>('');
  const [result, setResult] = useState<BrowseResult | null>(null);
  const [items, setItems] = useState<RemoteMod[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ title: string; hint?: string } | null>(null);
  const [selected, setSelected] = useState<RemoteMod | null>(null);
  const [install, setInstall] = useState<InstallRequest | null>(null);
  const [creating, setCreating] = useState(false);
  const target = useInstallTarget(gameId);
  const info = sources.find((s) => s.id === source);
  const game = games.find((g) => g.definition.id === gameId);

  useEffect(() => {
    void api('mods.sources').then(setSources).catch(() => setSources([]));
  }, []);
  useEffect(() => {
    if (route.params.instance) target.setInstanceId(route.params.instance);
  }, [route.params.instance]);
  useEffect(() => {
    setCategory(null);
    setCategories([]);
    if (info?.supportsCategories && info.available) void api('mods.categories', source, gameId).then(setCategories).catch(() => setCategories([]));
  }, [source, gameId, info?.available]);
  useEffect(() => {
    if (info && !info.sorts.some((s) => s.id === sort)) setSort(info.sorts[0]?.id ?? '');
  }, [info]);

  // Every request gets a number; a response is only shown if no newer request
  // was started meanwhile (a slow GameBanana reply must not overwrite the
  // results of the source the user switched to).
  const requestSeq = useRef(0);
  const load = useCallback(
    async (page: number) => {
      if (!info || !info.available || source === 'local') return;
      const seq = ++requestSeq.current;
      setLoading(true);
      setError(null);
      try {
        const r = await api('mods.browse', { source, gameId, search: query, categoryId: category, sort, page, perPage: settings?.mods.perPage ?? 24 });
        if (seq !== requestSeq.current) return;
        setResult(r);
        setItems((prev) => (page === 1 ? r.items : [...prev, ...r.items.filter((x) => !prev.some((p) => p.id === x.id))]));
      } catch (err) {
        if (seq !== requestSeq.current) return;
        setError(errorText(err));
        if (page === 1) setItems([]);
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [info, source, gameId, query, category, sort, settings?.mods.perPage]
  );

  // Switching source or game starts from an empty list.
  useEffect(() => {
    requestSeq.current++;
    setItems([]);
    setResult(null);
  }, [source, gameId]);

  useEffect(() => {
    if (!info) return;
    // wait until the sort belongs to the selected source (it is reset just above)
    if (!info.sorts.length || info.sorts.some((s) => s.id === sort)) void load(1);
  }, [load, sort]);

  const showContentWarnings = settings?.mods.showContentWarnings ?? false;
  const visible = items.filter((m) => showContentWarnings || !m.hasContentWarning);
  const hidden = items.length - visible.length;

  const startInstall = (req: InstallRequest) => setInstall(req);

  return (
    <div className="page">
      <div className="toolbar">
        <Segmented
          value={source}
          onChange={(v) => setSource(v)}
          options={sources.map((s) => ({ value: s.id, label: s.name, icon: s.id === 'local' ? <FileUp size={14} /> : s.id === 'underune' ? <Users size={14} /> : undefined }))}
        />
        <div className="spacer" />
        {games.filter((g) => g.definition.id !== 'deltarune-demo' || settings?.games.showDemo || !g.locked).map((g) => (
          <button key={g.definition.id} className={`chip ${gameId === g.definition.id ? 'active' : ''}`} onClick={() => setGameId(g.definition.id)} data-testid={`mods-game-${g.definition.id}`}>
            {g.definition.title}
          </button>
        ))}
      </div>

      <div className="toolbar">
        <form className="topbar-search" style={{ margin: 0, width: 320 }} onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); }}>
          <Search size={16} />
          <input placeholder={`Search ${info?.name ?? 'mods'}…`} value={search} onChange={(e) => setSearch(e.target.value)} disabled={!info?.supportsSearch} data-testid="mods-search" />
        </form>
        {info?.supportsCategories && (
          <select className="select" style={{ width: 200 }} value={category ?? ''} onChange={(e) => setCategory(e.target.value || null)} aria-label="Category">
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.itemCount !== null ? ` (${c.itemCount})` : ''}</option>)}
          </select>
        )}
        {info && info.sorts.length > 0 && (
          <div className="row" style={{ gap: 6 }}>
            <ArrowUpDown size={15} className="muted" />
            <select className="select" style={{ width: 190 }} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort mods" data-testid="mods-sort">
              {info.sorts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
        )}
        <div className="spacer" />
        <InstallTargetPicker gameId={gameId} target={target} onCreate={() => setCreating(true)} />
      </div>

      {!game?.locked ? null : (
        <div style={{ marginBottom: 16 }}><Notice tone="warn" title={`${GAMES[gameId].title} is not installed`}>You can browse mods, but installing needs the game and an instance.</Notice></div>
      )}

      {source === 'local' ? (
        <EmptyState
          icon={<FileUp size={24} />}
          title="Install a mod you already downloaded"
          action={<Button variant="primary" icon={<FileUp size={16} />} disabled={!target.instanceId} onClick={() => target.instanceId && startInstall({ kind: 'local', instanceId: target.instanceId, label: 'mod from file' })}>Choose a file…</Button>}
        >
          Supports .zip, .7z and .rar archives and .xdelta patches. Underune checks every file, never runs programs from the archive and backs up the files it changes.
        </EmptyState>
      ) : info && !info.available ? (
        <EmptyState icon={<Users size={24} />} title={`${info.name} is not connected`}>{info.unavailableReason}</EmptyState>
      ) : (
        <>
          {result?.notice && <div style={{ marginBottom: 14 }}><Notice tone="info">{result.notice}</Notice></div>}
          {error && (
            <Notice tone="bad" title={error.title}>
              {error.hint ?? 'Please try again in a moment.'} <Button size="sm" style={{ marginLeft: 8 }} icon={<RefreshCw size={13} />} onClick={() => load(1)}>Retry</Button>
            </Notice>
          )}
          {!error && !loading && visible.length === 0 && (
            <EmptyState icon={<Package size={24} />} title="No mods found">Try another search, category or sort order.</EmptyState>
          )}
          <div className="mod-grid" data-testid="mod-grid">
            {visible.map((m) => (
              <ModCard key={`${m.source}-${m.id}`} mod={m} onOpen={() => setSelected(m)} />
            ))}
            {loading && Array.from({ length: items.length ? 3 : 8 }).map((_, i) => <div key={`s${i}`} className="skeleton" style={{ height: 300 }} />)}
          </div>
          <div className="row" style={{ justifyContent: 'center', marginTop: 20, gap: 14 }}>
            {result && (
              <span className="muted" style={{ fontSize: 12.5 }}>
                Showing {visible.length}{result.total !== null ? ` of ${result.total.toLocaleString()}` : ''} mods{hidden ? ` · ${hidden} with content warnings hidden (Settings → Mods)` : ''}
              </span>
            )}
            {result?.hasMore && <Button onClick={() => load(result.page + 1)} busy={loading}>Load more</Button>}
          </div>
        </>
      )}

      {selected && (
        <ModDetailsModal
          mod={selected}
          gameId={gameId}
          instanceId={target.instanceId}
          onClose={() => setSelected(null)}
          onInstall={(fileId, label) => {
            if (!target.instanceId) return setCreating(true);
            startInstall({ kind: 'remote', source: selected.source as 'gamebanana', modId: selected.id, fileId, instanceId: target.instanceId, gameId, label });
          }}
        />
      )}
      {install && <InstallFlow request={install} onClose={() => setInstall(null)} />}
      {creating && <CreateInstanceModal defaultGame={gameId} onClose={() => setCreating(false)} />}
    </div>
  );
}

function InstallTargetPicker({ target, onCreate }: { gameId: GameId; target: ReturnType<typeof useInstallTarget>; onCreate: () => void }) {
  if (target.options.length === 0) {
    return (
      <Button icon={<Plus size={15} />} onClick={onCreate} title="Mods are installed into instances, never into your original game">
        Create an instance to install mods
      </Button>
    );
  }
  return (
    <div className="row" style={{ gap: 8 }}>
      <Layers size={15} className="muted" />
      <span className="muted" style={{ fontSize: 13 }}>Install into</span>
      <select className="select" style={{ width: 200 }} value={target.instanceId ?? ''} onChange={(e) => target.setInstanceId(e.target.value)} aria-label="Install into instance" data-testid="install-target">
        {target.options.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
      </select>
    </div>
  );
}

export function ModCard({ mod, onOpen }: { mod: RemoteMod; onOpen: () => void }) {
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <article className="mod-card" onClick={onOpen} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()} data-testid="mod-card">
      <div className="mod-thumb">
        {mod.thumbnailUrl && !imgFailed ? <img src={mod.thumbnailUrl} alt="" loading="lazy" onError={() => setImgFailed(true)} /> : <div className="mod-thumb-fallback"><Package size={34} /></div>}
        <div className="mod-badges">
          {mod.category && <Badge tone="neutral">{mod.category}</Badge>}
          {mod.isObsolete && <Badge tone="warn">Obsolete</Badge>}
          {mod.hasContentWarning && <Badge tone="warn">Content warning</Badge>}
        </div>
      </div>
      <div className="mod-body">
        <h3 className="clamp-2">{mod.name}</h3>
        <div className="mod-author truncate">by {mod.author.name}</div>
        <div className="mod-stats">
          {mod.stats.downloads !== null && <span title="Downloads (reported by the source)"><Download size={13} /> {formatCount(mod.stats.downloads)}</span>}
          {mod.stats.likes !== null && <span title="Likes"><Heart size={13} /> {formatCount(mod.stats.likes)}</span>}
          {mod.stats.views !== null && <span title="Views"><Eye size={13} /> {formatCount(mod.stats.views)}</span>}
          <span className="spacer" />
          <span className="faint" title={mod.updatedAt ?? ''}>{formatRelative(mod.updatedAt)}</span>
        </div>
      </div>
    </article>
  );
}

function ModDetailsModal({ mod, gameId, instanceId, onClose, onInstall }: { mod: RemoteMod; gameId: GameId; instanceId: string | null; onClose: () => void; onInstall: (fileId: string, label: string) => void }) {
  const [details, setDetails] = useState<RemoteModDetails | null>(null);
  const [error, setError] = useState<{ title: string; hint?: string } | null>(null);
  const [image, setImage] = useState(0);
  const instances = useApp((s) => s.instances);
  useEffect(() => {
    api('mods.details', mod.source, mod.id, gameId).then(setDetails).catch((e) => setError(errorText(e)));
  }, [mod.id]);
  const d = details;
  const files = d ? [...d.files].sort((a, b) => (b.addedAt ?? '').localeCompare(a.addedAt ?? '')) : [];
  const target = instances.find((i) => i.id === instanceId);
  return (
    <Modal wide title={mod.name} subtitle={`by ${mod.author.name} · ${mod.source === 'gamebanana' ? 'GameBanana' : mod.source === 'gamejolt' ? 'Game Jolt' : 'Underune community'}`} onClose={onClose}>
      {error && <Notice tone="bad" title={error.title}>{error.hint}</Notice>}
      {!d && !error && <div className="row" style={{ justifyContent: 'center', padding: 40 }}><Spinner size={26} /></div>}
      {d && (
        <div className="mod-details" data-testid="mod-details">
          {d.images.length > 0 && (
            <div className="gallery">
              <img className="gallery-main" src={d.images[image]} alt="" />
              {d.images.length > 1 && (
                <div className="gallery-strip">
                  {d.images.map((src, i) => (
                    <button key={src} className={i === image ? 'active' : ''} onClick={() => setImage(i)} aria-label={`Screenshot ${i + 1}`}><img src={src} alt="" /></button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="row wrap" style={{ gap: 8, margin: '14px 0' }}>
            {d.category && <Badge tone="accent">{d.category}</Badge>}
            {d.version && <Badge tone="neutral">Version {d.version}</Badge>}
            {d.stats.downloads !== null && <Badge tone="neutral" icon={<Download size={12} />}>{d.stats.downloads.toLocaleString()} downloads</Badge>}
            {d.stats.likes !== null && <Badge tone="neutral" icon={<Heart size={12} />}>{d.stats.likes.toLocaleString()}</Badge>}
            <Badge tone="neutral">Updated {formatDate(d.updatedAt)}</Badge>
            <span className="spacer" />
            {d.pageUrl && <Button size="sm" icon={<ExternalLink size={13} />} onClick={() => act(() => api('app.openExternal', d.pageUrl!))}>Open page</Button>}
            {d.pageUrl && mod.source !== 'underune' && <Button size="sm" variant="ghost" icon={<Flag size={13} />} onClick={() => act(() => api('app.openExternal', d.pageUrl!))} title="Report it on the source website">Report</Button>}
          </div>

          <div className="section-title" style={{ marginTop: 6 }}><h2>Files</h2><span className="muted">{target ? `installs into "${target.name}"` : 'create an instance to install'}</span></div>
          {files.length === 0 && <Notice tone="warn">This mod has no downloadable files.</Notice>}
          <div className="col" style={{ gap: 10 }}>
            {files.map((f) => (
              <div key={f.id} className="file-row">
                <Package size={18} className="muted" />
                <div className="grow">
                  <div style={{ fontWeight: 600 }} className="truncate">{f.fileName}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {[f.sizeBytes !== null ? formatBytes(f.sizeBytes) : null, f.addedAt ? formatDate(f.addedAt) : null, f.downloads !== null ? `${f.downloads.toLocaleString()} downloads` : null, f.description || null].filter(Boolean).join(' · ')}
                  </div>
                </div>
                {f.md5 ? <Badge tone="ok" icon={<ShieldCheck size={12} />}>Checksum</Badge> : <Badge tone="neutral">No checksum</Badge>}
                {f.sourceScan && <Badge tone={/^(ok|clean)$/i.test(f.sourceScan) ? 'ok' : 'warn'}>Scan: {f.sourceScan}</Badge>}
                {f.containsExecutable && <Badge tone="warn" icon={<TriangleAlert size={12} />}>Contains a program</Badge>}
                <Button variant="primary" size="sm" icon={<Download size={14} />} onClick={() => onInstall(f.id, `${d.name} · ${f.fileName}`)} data-testid="install-file">
                  Install
                </Button>
              </div>
            ))}
          </div>

          {d.description && (
            <>
              <div className="section-title"><h2>Description</h2></div>
              <div className="description selectable">{d.description}</div>
            </>
          )}
          {d.changelog.length > 0 && (
            <>
              <div className="section-title"><h2>Changelog</h2></div>
              <div className="col" style={{ gap: 10 }}>
                {d.changelog.map((c, i) => (
                  <div key={i} className="card flat" style={{ padding: 14 }}>
                    <div className="row"><strong>{c.version}</strong><span className="faint">{formatDate(c.date)}</span></div>
                    <div className="description" style={{ marginTop: 6 }}>{c.text}</div>
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="detail-grid" style={{ marginTop: 18 }}>
            <div className="card flat">
              <div className="card-head"><h3>Compatibility & requirements</h3></div>
              <dl className="kv">
                <dt>Game</dt><dd>{GAMES[gameId].title}</dd>
                <dt>Game versions</dt><dd>{d.compatibleVersions.length ? d.compatibleVersions.join(', ') : 'Not specified by the source'}</dd>
                <dt>Requirements</dt><dd>{d.requirements.length ? d.requirements.join(', ') : 'None listed'}</dd>
                <dt>Known issues</dt><dd>{d.knownIssues.length ? d.knownIssues.join('; ') : 'None listed'}</dd>
              </dl>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Underune checks patches against your actual game files before installing.</div>
            </div>
            <div className="card flat">
              <div className="card-head"><h3>Credits & license</h3></div>
              {d.credits.length === 0 && <div className="muted">No credits listed.</div>}
              {d.credits.map((c, i) => <div key={i} style={{ fontSize: 13, marginBottom: 6 }}><strong>{c.group}:</strong> {c.names.join(', ')}</div>)}
              {d.license && <div className="description muted" style={{ fontSize: 12.5, marginTop: 8 }}>{d.license}</div>}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
/* Made by Crumbs + 21kid */
