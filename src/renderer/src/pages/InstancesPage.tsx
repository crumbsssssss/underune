/**
 * Instances: create, launch and manage independent game environments.
 */
import { useMemo, useState } from 'react';
import { ArrowUpDown, BookOpen, Copy, Ellipsis, FolderOpen, Layers, Pencil, Plus, Save, ShieldCheck, Star, Trash2 } from 'lucide-react';
import { GAMES, type GameId } from '@shared/games';
import { formatBytes, formatRelative } from '@shared/format';
import type { Instance, SaveMode } from '@shared/types';
import { api } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, Confirm, EmptyState, Field, Menu, Modal, Notice } from '../components/ui';
import { ChapterModal, LaunchButton, chapterLabel } from '../components/GameControls';

type SortKey = 'name' | 'played' | 'created' | 'size' | 'mods';
const SORTS: { id: SortKey; label: string }[] = [
  { id: 'name', label: 'Name (A–Z)' },
  { id: 'played', label: 'Last played' },
  { id: 'created', label: 'Newest first' },
  { id: 'size', label: 'Largest first' },
  { id: 'mods', label: 'Most mods' }
];

export function InstancesPage() {
  const route = useApp((s) => s.route);
  const instances = useApp((s) => s.instances);
  const games = useApp((s) => s.games);
  const [filter, setFilter] = useState<GameId | 'all'>((route.params.game as GameId) || 'all');
  const [sort, setSort] = useState<SortKey>('name');
  const [creating, setCreating] = useState(false);

  const list = useMemo(() => {
    const filtered = instances.filter((i) => filter === 'all' || i.gameId === filter);
    const by: Record<SortKey, (a: Instance, b: Instance) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      played: (a, b) => (b.lastPlayedAt ?? '').localeCompare(a.lastPlayedAt ?? ''),
      created: (a, b) => b.createdAt.localeCompare(a.createdAt),
      size: (a, b) => b.sizeBytes - a.sizeBytes,
      mods: (a, b) => b.modCount - a.modCount
    };
    return [...filtered].sort(by[sort]);
  }, [instances, filter, sort]);

  const anyInstalled = games.some((g) => !g.locked);

  return (
    <div className="page">
      <div className="toolbar">
        <button className={`chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>All games</button>
        {games.map((g) => (
          <button key={g.definition.id} className={`chip ${filter === g.definition.id ? 'active' : ''}`} onClick={() => setFilter(g.definition.id)}>
            {g.definition.title}
          </button>
        ))}
        <div className="spacer" />
        <div className="row" style={{ gap: 6 }}>
          <ArrowUpDown size={15} className="muted" />
          <select className="select" style={{ width: 170 }} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort instances">
            {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </div>
        <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)} disabled={!anyInstalled} data-testid="create-instance">
          Create Instance
        </Button>
      </div>

      {!anyInstalled && (
        <Notice tone="warn" title="No game detected yet">Instances are copies of an installed game. Install Undertale or Deltarune through Steam (or locate them on the Games page) first.</Notice>
      )}

      {list.length === 0 ? (
        <EmptyState
          icon={<Layers size={24} />}
          title={instances.length ? 'No instances for this game' : 'No instances yet'}
          action={anyInstalled ? <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>Create your first instance</Button> : undefined}
        >
          An instance is a separate copy of a game with its own mods, chapter choice and (optionally) its own saves. Your original game always stays untouched as "Vanilla".
        </EmptyState>
      ) : (
        <div className="instance-grid">
          {list.map((i) => <InstanceCard key={i.id} instance={i} />)}
        </div>
      )}
      {creating && <CreateInstanceModal onClose={() => setCreating(false)} defaultGame={filter === 'all' ? undefined : filter} />}
    </div>
  );
}

function InstanceCard({ instance: i }: { instance: Instance }) {
  const game = useApp((s) => s.games.find((g) => g.definition.id === i.gameId));
  const running = useApp((s) => s.running.some((p) => p.instanceId === i.id && p.state === 'running'));
  const navigate = useApp((s) => s.navigate);
  const [renaming, setRenaming] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [chapterOpen, setChapterOpen] = useState(false);
  if (!game) return null;
  const def = GAMES[i.gameId];
  return (
    <div className="card instance-card" data-testid={`instance-${i.name}`}>
      <div className="inst-top">
        <div className={`inst-icon ${def.family}`}>{def.title.slice(0, 1)}</div>
        <div className="grow">
          <div className="row" style={{ gap: 8 }}>
            <span className="inst-name truncate">{i.name}</span>
            {i.isDefault && <Star size={15} fill="currentColor" className="accent-icon" aria-label="Default instance" />}
          </div>
          <div className="row wrap" style={{ gap: 6, marginTop: 5 }}>
            <Badge tone="accent">{def.title}</Badge>
            <Badge tone={i.saveMode === 'isolated' ? 'info' : 'neutral'} icon={<Save size={11} />}>{i.saveMode === 'isolated' ? 'Separate saves' : 'Shared saves'}</Badge>
            {running && <Badge tone="ok">Running</Badge>}
            {i.status === 'busy' && <Badge tone="warn">Busy</Badge>}
            {i.modpack && <Badge tone="solid">{i.modpack.name}</Badge>}
          </div>
        </div>
        <Menu
          trigger={(toggle) => <Button variant="ghost" size="sm" iconOnly aria-label="Instance actions" icon={<Ellipsis size={17} />} onClick={toggle} />}
          items={[
            { label: 'Rename', icon: <Pencil size={15} />, onClick: () => setRenaming(true) },
            { label: 'Duplicate', icon: <Copy size={15} />, onClick: () => setDuplicating(true), disabled: running },
            { label: 'Set as default', icon: <Star size={15} />, onClick: () => act(() => api('instances.setDefault', i.id), `"${i.name}" is now the default`), disabled: i.isDefault },
            { label: 'Manage mods', icon: <Layers size={15} />, onClick: () => navigate('my-mods', { instance: i.id }) },
            { divider: true, label: '' },
            { label: 'Open game folder', icon: <FolderOpen size={15} />, onClick: () => act(() => api('instances.openFolder', i.id, 'game')) },
            { label: 'Open saves folder', icon: <FolderOpen size={15} />, onClick: () => act(() => api('instances.openFolder', i.id, 'saves')) },
            {
              label: 'Verify instance', icon: <ShieldCheck size={15} />, onClick: async () => {
                const r = await act(() => api('instances.verify', i.id));
                if (r) useApp.getState().toast(r.ok ? 'success' : 'warning', r.ok ? 'Instance verified' : 'Instance has problems', r.problems.join(' ') || undefined);
              }
            },
            { divider: true, label: '' },
            { label: 'Delete instance', icon: <Trash2 size={15} />, danger: true, onClick: () => setDeleting(true), disabled: running }
          ]}
        />
      </div>
      <div className="inst-stats">
        <div className="stat"><span className="label">Mods</span><span className="value">{i.enabledModCount}/{i.modCount}</span></div>
        <div className="stat"><span className="label">Size</span><span className="value">{formatBytes(i.sizeBytes)}</span></div>
        <div className="stat"><span className="label">Played</span><span className="value">{formatRelative(i.lastPlayedAt)}</span></div>
      </div>
      {def.hasChapters && (
        <div className="row between">
          <span className="muted" style={{ fontSize: 13 }}><BookOpen size={14} style={{ verticalAlign: -2 }} /> {chapterLabel(game, i.selectedChapter)}</span>
          <Button size="sm" onClick={() => setChapterOpen(true)} disabled={game.locked}>Change</Button>
        </div>
      )}
      <div className="row">
        <LaunchButton game={game} targetId={i.id} size="md" />
        <Button onClick={() => navigate('mods', { game: i.gameId, instance: i.id })}>Add mods</Button>
      </div>
      {renaming && <RenameModal instance={i} onClose={() => setRenaming(false)} />}
      {duplicating && <DuplicateModal instance={i} onClose={() => setDuplicating(false)} />}
      {chapterOpen && <ChapterModal game={game} targetId={i.id} onClose={() => setChapterOpen(false)} />}
      {deleting && (
        <Confirm
          danger
          title={`Delete "${i.name}"?`}
          message={<>This permanently removes the instance's copy of the game, its {i.modCount} installed mod(s), its backups{i.saveMode === 'isolated' ? ' and its separate saves' : ''}. Your original game and other instances are not affected. This cannot be undone.</>}
          confirmLabel="Delete instance"
          onConfirm={() => act(() => api('instances.delete', i.id), 'Instance deleted')}
          onClose={() => setDeleting(false)}
        />
      )}
    </div>
  );
}

function RenameModal({ instance, onClose }: { instance: Instance; onClose: () => void }) {
  const [name, setName] = useState(instance.name);
  return (
    <Modal title="Rename instance" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { if (await act(() => api('instances.rename', instance.id, name), 'Instance renamed')) onClose(); }}>Save</Button></>}>
      <Field label="Name"><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

function DuplicateModal({ instance, onClose }: { instance: Instance; onClose: () => void }) {
  const [name, setName] = useState(`${instance.name} (copy)`);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Duplicate instance" subtitle="Copies the game files, mods, mod settings and separate saves." onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} onClick={async () => { setBusy(true); const ok = await act(() => api('instances.duplicate', instance.id, name), 'Instance duplicated'); setBusy(false); if (ok) onClose(); }}>Duplicate</Button></>}>
      <Field label="New name"><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

export function CreateInstanceModal({ onClose, defaultGame }: { onClose: () => void; defaultGame?: GameId }) {
  const games = useApp((s) => s.games);
  const installed = games.filter((g) => !g.locked);
  const [gameId, setGameId] = useState<GameId>(defaultGame && installed.some((g) => g.definition.id === defaultGame) ? defaultGame : installed[0]?.definition.id ?? 'undertale');
  const [name, setName] = useState('Modded');
  const [saveMode, setSaveMode] = useState<SaveMode>('isolated');
  const [chapter, setChapter] = useState<number | null>(null);
  const [makeDefault, setMakeDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const game = games.find((g) => g.definition.id === gameId);
  const def = GAMES[gameId];
  const create = async () => {
    setBusy(true);
    const r = await act(() => api('instances.create', { name, gameId, saveMode, selectedChapter: chapter, makeDefault }), `Instance "${name}" created`);
    setBusy(false);
    if (r) onClose();
  };
  return (
    <Modal
      wide
      title="Create Instance"
      subtitle="A private copy of the game with its own mods and settings. Your original game is never modified."
      icon={<Layers size={18} />}
      onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!game || game.locked} onClick={create} data-testid="confirm-create-instance">Create Instance</Button></>}
    >
      <div className="col" style={{ gap: 16 }}>
        <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
          <div className="grow"><Field label="Name"><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} data-testid="instance-name" /></Field></div>
          <div style={{ width: 260 }}>
            <Field label="Game">
              <select className="select" value={gameId} onChange={(e) => { setGameId(e.target.value as GameId); setChapter(null); }} data-testid="instance-game">
                {games.map((g) => <option key={g.definition.id} value={g.definition.id} disabled={g.locked}>{g.definition.title}{g.locked ? ' (not installed)' : ''}</option>)}
              </select>
            </Field>
          </div>
        </div>
        {def.hasChapters && game && !game.locked && (
          <Field label="Start in" help="You can change this later at any time.">
            <select className="select" value={chapter ?? ''} onChange={(e) => setChapter(e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">Chapter select screen</option>
              {game.installation.chapters.filter((c) => c.available).map((c) => <option key={c.number} value={c.number}>Chapter {c.number}{c.title ? ` · ${c.title}` : ''}</option>)}
            </select>
          </Field>
        )}
        <div>
          <div className="field-label" style={{ marginBottom: 8 }}>Saves</div>
          <div className="row" style={{ alignItems: 'stretch', gap: 12 }}>
            <button type="button" className={`radio-card grow ${saveMode === 'isolated' ? 'selected' : ''}`} onClick={() => setSaveMode('isolated')}>
              <span className="dot" />
              <div>
                <div style={{ fontWeight: 650 }}>Separate saves (recommended)</div>
                <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>
                  {def.saveIsolation === 'environment'
                    ? 'This instance gets its own save folder and can run alongside other instances.'
                    : 'Undertale always uses one save folder, so Underune swaps this instance’s saves in while it runs and puts your normal saves back afterwards. Only one such Undertale can run at a time.'}
                </div>
              </div>
            </button>
            <button type="button" className={`radio-card grow ${saveMode === 'shared' ? 'selected' : ''}`} onClick={() => setSaveMode('shared')}>
              <span className="dot" />
              <div>
                <div style={{ fontWeight: 650 }}>Shared saves</div>
                <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>Uses your normal saves. Mods may change save files your vanilla game also reads.</div>
              </div>
            </button>
          </div>
        </div>
        <label className="row" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} /> Make this the default instance for {def.title}
        </label>
        {def.needsSteamAppIdFile && <Notice tone="info">Undertale instances start through your own Steam login: Steam must be running and checks that you own the game.</Notice>}
      </div>
    </Modal>
  );
}
/* Made by Crumbs + 21kid */
