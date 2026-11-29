/**
 * Modpacks: browse community packs and your local library, install with one
 * click (new instance or existing one), manage installed packs, import
 * .underunepack files and export an instance as a modpack.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpDown, Boxes, Download, FileDown, FileUp, Layers, Package, RefreshCw, Search, Trash2 } from 'lucide-react';
import { GAMES, type GameId } from '@shared/games';
import { formatCount, formatDate, formatRelative } from '@shared/format';
import type { InstalledModpack, ModpackDetails, ModpackListing } from '@shared/types';
import { api, errorText } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, Confirm, EmptyState, Field, Modal, Notice, Spinner } from '../components/ui';

export function ModpacksPage() {
  const games = useApp((s) => s.games);
  const settings = useApp((s) => s.settings);
  const [gameId, setGameId] = useState<GameId | 'all'>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('downloads');
  const [items, setItems] = useState<ModpackListing[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ModpackListing | null>(null);
  const [installed, setInstalled] = useState<InstalledModpack[]>([]);
  const [exporting, setExporting] = useState(false);

  const requestSeq = useRef(0); // only the newest browse request may update the list
  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setItems(null);
    setError(null);
    try {
      const r = await api('modpacks.browse', { gameId: gameId === 'all' ? undefined : gameId, search: query, sort });
      if (seq !== requestSeq.current) return;
      setItems(r.items);
      setNotice(r.notice);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(errorText(err).title);
      setItems([]);
    }
    const inst = await api('modpacks.installed').catch(() => []);
    if (seq === requestSeq.current) setInstalled(inst);
  }, [gameId, query, sort]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="page">
      <div className="toolbar">
        <button className={`chip ${gameId === 'all' ? 'active' : ''}`} onClick={() => setGameId('all')}>All games</button>
        {games.filter((g) => g.definition.id !== 'deltarune-demo' || settings?.games.showDemo || !g.locked).map((g) => (
          <button key={g.definition.id} className={`chip ${gameId === g.definition.id ? 'active' : ''}`} onClick={() => setGameId(g.definition.id)}>{g.definition.title}</button>
        ))}
        <div className="spacer" />
        <Button icon={<FileUp size={15} />} onClick={async () => { const r = await act(() => api('modpacks.importFile')); if (r) { useApp.getState().toast('success', `Imported "${r.name}"`); await load(); setSelected(r); } }}>Import .underunepack</Button>
        <Button icon={<FileDown size={15} />} onClick={() => setExporting(true)}>Export an instance</Button>
      </div>
      <div className="toolbar">
        <form className="topbar-search" style={{ margin: 0, width: 320 }} onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); }}>
          <Search size={16} />
          <input placeholder="Search modpacks…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
        <div className="row" style={{ gap: 6 }}>
          <ArrowUpDown size={15} className="muted" />
          <select className="select" style={{ width: 180 }} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort modpacks">
            <option value="downloads">Most downloaded</option>
            <option value="newest">Newest</option>
            <option value="mods">Most mods</option>
            <option value="name">Name (A–Z)</option>
          </select>
        </div>
      </div>
      {notice && <div style={{ marginBottom: 14 }}><Notice tone="info">{notice}</Notice></div>}
      {error && <Notice tone="bad" title={error}>Try again in a moment.</Notice>}
      {items === null ? (
        <div className="mod-grid">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 260 }} />)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon={<Boxes size={24} />} title="No modpacks yet">
          Import a .underunepack file, export one of your instances as a modpack, or connect to a community server to browse published packs.
        </EmptyState>
      ) : (
        <div className="mod-grid">
          {items.map((p) => (
            <article key={`${p.source}-${p.id}`} className="mod-card" onClick={() => setSelected(p)} tabIndex={0} data-testid="modpack-card">
              <div className="mod-thumb">
                {p.thumbnailUrl ? <img src={p.thumbnailUrl} alt="" /> : <div className="mod-thumb-fallback"><Boxes size={36} /></div>}
                <div className="mod-badges">
                  <Badge tone="neutral">{GAMES[p.gameId].title}</Badge>
                  <Badge tone={p.source === 'local' ? 'accent' : 'info'}>{p.source === 'local' ? 'Your library' : 'Community'}</Badge>
                </div>
              </div>
              <div className="mod-body">
                <h3 className="clamp-2">{p.name}</h3>
                <div className="mod-author truncate">by {p.author.name} · v{p.version}</div>
                <div className="mod-stats">
                  <span><Package size={13} /> {p.modCount} mods</span>
                  {p.downloads !== null && <span><Download size={13} /> {formatCount(p.downloads)}</span>}
                  <span className="spacer" />
                  <span className="faint">{formatRelative(p.updatedAt)}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="section-title"><h2>Installed modpacks</h2></div>
      {installed.length === 0 ? (
        <div className="card muted">No modpacks installed yet.</div>
      ) : (
        <div className="col" style={{ gap: 10 }}>
          {installed.map((p) => <InstalledPackRow key={p.id} pack={p} reload={load} />)}
        </div>
      )}
      {selected && <ModpackDetailsModal listing={selected} onClose={() => { setSelected(null); void load(); }} />}
      {exporting && <ExportModal onClose={() => setExporting(false)} />}
    </div>
  );
}

function InstalledPackRow({ pack, reload }: { pack: InstalledModpack; reload: () => Promise<void> }) {
  const navigate = useApp((s) => s.navigate);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="file-row">
      <Boxes size={20} className="muted" />
      <div className="grow">
        <strong>{pack.name}</strong> <Badge tone="neutral">v{pack.version}</Badge>
        <div className="muted" style={{ fontSize: 12.5 }}>In "{pack.instanceName}" · {pack.modIds.length} mod(s) · installed {formatRelative(pack.installedAt)}</div>
      </div>
      <Button size="sm" icon={<Layers size={14} />} onClick={() => navigate('my-mods', { instance: pack.instanceId })}>Manage mods</Button>
      <Button size="sm" busy={busy === 'update'} icon={<RefreshCw size={14} />} onClick={async () => { setBusy('update'); await act(() => api('modpacks.update', pack.id), 'Modpack updated'); setBusy(null); await reload(); }}>Update</Button>
      <Button size="sm" variant="danger" busy={busy === 'remove'} icon={<Trash2 size={14} />} onClick={() => setConfirm(true)}>Remove</Button>
      {confirm && (
        <Confirm danger title={`Remove "${pack.name}"?`} message="All mods installed by this modpack are uninstalled and the original files restored. The instance itself stays." confirmLabel="Remove modpack"
          onConfirm={async () => { setBusy('remove'); await act(() => api('modpacks.remove', pack.id), 'Modpack removed'); setBusy(null); await reload(); }} onClose={() => setConfirm(false)} />
      )}
    </div>
  );
}

function ModpackDetailsModal({ listing, onClose }: { listing: ModpackListing; onClose: () => void }) {
  const instances = useApp((s) => s.instances);
  const games = useApp((s) => s.games);
  const [d, setD] = useState<ModpackDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'new-instance' | 'existing-instance'>('new-instance');
  const [name, setName] = useState(listing.name.slice(0, 60));
  const [instanceId, setInstanceId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api('modpacks.details', listing.source, listing.id).then(setD).catch((e) => setError(errorText(e).title));
  }, [listing.id]);
  const targets = instances.filter((i) => i.gameId === listing.gameId);
  const game = games.find((g) => g.definition.id === listing.gameId);
  const install = async () => {
    setBusy(true);
    const r = await act(() => api('modpacks.install', listing.source, listing.id, mode === 'new-instance' ? { kind: 'new-instance', instanceName: name } : { kind: 'existing-instance', instanceId: instanceId || targets[0]?.id }), 'Modpack installed');
    setBusy(false);
    if (r) onClose();
  };
  return (
    <Modal wide title={listing.name} subtitle={`by ${listing.author.name} · ${GAMES[listing.gameId].title} · v${listing.version}`} icon={<Boxes size={18} />} onClose={onClose}
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" busy={busy} disabled={!d || !game || game.locked || (mode === 'existing-instance' && targets.length === 0)} onClick={install} data-testid="install-modpack">Install Modpack</Button></>}>
      {error && <Notice tone="bad" title={error}>The modpack could not be loaded.</Notice>}
      {!d && !error && <Spinner />}
      {d && (
        <div className="col" style={{ gap: 16 }}>
          {game?.locked && <Notice tone="warn">{GAMES[listing.gameId].title} is not installed, so this modpack cannot be installed yet.</Notice>}
          {d.description && <div className="description">{d.description}</div>}
          <div className="card flat">
            <div className="card-head"><h3>Included mods ({d.manifest.mods.length})</h3></div>
            <div className="col" style={{ gap: 6 }}>
              {d.manifest.mods.map((m, i) => (
                <div key={i} className="row" style={{ fontSize: 13 }}>
                  <span className="order-num">{i + 1}</span>
                  <strong className="grow truncate">{m.name}</strong>
                  <Badge tone="neutral">{m.source === 'embedded' ? 'Included in pack' : m.source === 'gamebanana' ? 'GameBanana' : m.source === 'gamejolt' ? 'Game Jolt' : 'Community'}</Badge>
                  {m.optional && <Badge tone="info">Optional</Badge>}
                </div>
              ))}
            </div>
            {d.manifest.chapter && <div className="muted" style={{ marginTop: 10, fontSize: 12.5 }}>Starts in chapter {d.manifest.chapter}.</div>}
          </div>
          <div className="row" style={{ gap: 12, alignItems: 'stretch' }}>
            <button type="button" className={`radio-card grow ${mode === 'new-instance' ? 'selected' : ''}`} onClick={() => setMode('new-instance')}>
              <span className="dot" />
              <div className="grow">
                <div style={{ fontWeight: 650 }}>Install into a new instance (recommended)</div>
                <div className="muted" style={{ fontSize: 12.5, margin: '3px 0 8px' }}>Your other instances stay exactly as they are.</div>
                <input className="input" value={name} maxLength={60} onClick={(e) => e.stopPropagation()} onChange={(e) => setName(e.target.value)} aria-label="New instance name" />
              </div>
            </button>
            <button type="button" className={`radio-card grow ${mode === 'existing-instance' ? 'selected' : ''}`} onClick={() => setMode('existing-instance')} disabled={targets.length === 0}>
              <span className="dot" />
              <div className="grow">
                <div style={{ fontWeight: 650 }}>Add to an existing instance</div>
                <div className="muted" style={{ fontSize: 12.5, margin: '3px 0 8px' }}>A restore point is created first, so you can undo it.</div>
                <select className="select" value={instanceId || targets[0]?.id || ''} onClick={(e) => e.stopPropagation()} onChange={(e) => setInstanceId(e.target.value)} disabled={targets.length === 0} aria-label="Existing instance">
                  {targets.length === 0 && <option>No {GAMES[listing.gameId].title} instances</option>}
                  {targets.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </div>
            </button>
          </div>
          <Notice tone="info">Every mod is downloaded, verified and installed in order. If a required mod fails, nothing is left half-installed.</Notice>
          {d.changelog.length > 0 && (
            <div className="card flat">
              <div className="card-head"><h3>Changelog</h3></div>
              {d.changelog.map((c, i) => <div key={i} style={{ fontSize: 13, marginBottom: 6 }}><strong>{c.version}</strong> <span className="faint">{formatDate(c.date)}</span><div className="description">{c.text}</div></div>)}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function ExportModal({ onClose }: { onClose: () => void }) {
  const instances = useApp((s) => s.instances);
  const settings = useApp((s) => s.settings);
  const [instanceId, setInstanceId] = useState(instances[0]?.id ?? '');
  const inst = instances.find((i) => i.id === instanceId);
  const [name, setName] = useState(inst?.name ?? '');
  const [version, setVersion] = useState('1.0');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Export an instance as a modpack" subtitle="Creates a .underunepack file that recreates this instance's mods. Published mods are referenced; mods from files are packed in." icon={<FileDown size={18} />} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!inst || inst.enabledModCount === 0} onClick={async () => {
        setBusy(true);
        const r = await act(() => api('modpacks.exportInstance', instanceId, { name, version, description, author: settings?.general.profileName ?? '' }));
        setBusy(false);
        if (r) { useApp.getState().toast('success', 'Modpack exported', r.path); onClose(); }
      }}>Export…</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <Field label="Instance">
          <select className="select" value={instanceId} onChange={(e) => { setInstanceId(e.target.value); setName(instances.find((i) => i.id === e.target.value)?.name ?? ''); }}>
            {instances.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.enabledModCount} enabled mods)</option>)}
          </select>
        </Field>
        <div className="row"><div className="grow"><Field label="Modpack name"><input className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field></div><div style={{ width: 120 }}><Field label="Version"><input className="input" value={version} maxLength={32} onChange={(e) => setVersion(e.target.value)} /></Field></div></div>
        <Field label="Description"><textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        {inst && inst.enabledModCount === 0 && <Notice tone="warn">This instance has no enabled mods to export.</Notice>}
      </div>
    </Modal>
  );
}
/* Made by Crumbs + 21kid */
