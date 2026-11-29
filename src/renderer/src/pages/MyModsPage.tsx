/**
 * My Mods: everything installed, per instance - load order, enable/disable,
 * updates, conflicts, restore points, original-file restore and history.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ChevronDown, ChevronUp, Ellipsis, ExternalLink, FileUp, FolderOpen, History, Library, Package, RefreshCw, RotateCcw, Save, Trash2, Undo2 } from 'lucide-react';
import { GAMES } from '@shared/games';
import { formatBytes, formatRelative } from '@shared/format';
import type { BackupInfo, InstalledMod, Instance, ModConflict, ModHistoryEntry, ModUpdateInfo } from '@shared/types';
import { api } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, Confirm, EmptyState, Field, Menu, Modal, Notice, Spinner, Toggle } from '../components/ui';
import { InstallFlow, type InstallRequest } from '../components/InstallFlow';

type SortKey = 'order' | 'name' | 'installed' | 'updated';

export function MyModsPage() {
  const route = useApp((s) => s.route);
  const instances = useApp((s) => s.instances);
  const [mods, setMods] = useState<InstalledMod[] | null>(null);
  const [instanceFilter, setInstanceFilter] = useState<string>(route.params.instance ?? 'all');
  const [sort, setSort] = useState<SortKey>('order');
  const [updates, setUpdates] = useState<Record<string, ModUpdateInfo>>({});
  const [checking, setChecking] = useState(false);
  const [install, setInstall] = useState<InstallRequest | null>(null);
  const [history, setHistory] = useState<ModHistoryEntry[]>([]);

  const reload = useCallback(async () => {
    const [m, h] = await Promise.all([api('mods.installed', {}), api('mods.history', instanceFilter === 'all' ? undefined : instanceFilter)]);
    setMods(m);
    setHistory(h);
  }, [instanceFilter]);
  useEffect(() => {
    void reload();
    const off = window.underune.on('mods.changed', () => void reload());
    return off;
  }, [reload]);

  const shown = instances.filter((i) => instanceFilter === 'all' || i.id === instanceFilter);
  const checkUpdates = async () => {
    setChecking(true);
    const r = await act(() => api('mods.checkUpdates', instanceFilter === 'all' ? undefined : instanceFilter));
    setChecking(false);
    if (r) {
      setUpdates(Object.fromEntries(r.map((u) => [u.installedModId, u])));
      const n = r.filter((u) => u.hasUpdate).length;
      useApp.getState().toast(n ? 'info' : 'success', n ? `${n} update(s) available` : 'All mods are up to date');
    }
  };

  return (
    <div className="page">
      <div className="toolbar">
        <select className="select" style={{ width: 240 }} value={instanceFilter} onChange={(e) => setInstanceFilter(e.target.value)} aria-label="Instance filter">
          <option value="all">All instances</option>
          {instances.map((i) => <option key={i.id} value={i.id}>{i.name} ({GAMES[i.gameId].title})</option>)}
        </select>
        <div className="row" style={{ gap: 6 }}>
          <ArrowUpDown size={15} className="muted" />
          <select className="select" style={{ width: 180 }} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort installed mods">
            <option value="order">Load order</option>
            <option value="name">Name (A–Z)</option>
            <option value="installed">Recently installed</option>
            <option value="updated">Recently updated</option>
          </select>
        </div>
        <div className="spacer" />
        <Button icon={<RefreshCw size={15} />} busy={checking} onClick={checkUpdates} disabled={!mods?.length}>Check for updates</Button>
      </div>

      {mods === null && <div className="skeleton" style={{ height: 200 }} />}
      {mods && instances.length === 0 && (
        <EmptyState icon={<Library size={24} />} title="No instances yet">Create an instance on the Instances page, then install mods into it from the Mods page.</EmptyState>
      )}
      <div className="col" style={{ gap: 22 }}>
        {mods &&
          shown.map((inst) => (
            <InstanceMods
              key={inst.id}
              instance={inst}
              mods={mods.filter((m) => m.instanceId === inst.id)}
              sort={sort}
              updates={updates}
              onInstallFile={() => setInstall({ kind: 'local', instanceId: inst.id, label: 'mod from file' })}
              onUpdate={(m) => setInstall({ kind: 'update', installedModId: m.id, label: m.name })}
              reload={reload}
            />
          ))}
      </div>

      <div className="section-title"><h2>Installation history</h2></div>
      <div className="card">
        {history.length === 0 ? (
          <div className="muted">Nothing installed yet.</div>
        ) : (
          <table className="table">
            <thead><tr><th>When</th><th>Instance</th><th>Mod</th><th>Action</th><th>Details</th></tr></thead>
            <tbody>
              {history.slice(0, 30).map((h) => (
                <tr key={h.id}>
                  <td className="nowrap">{formatRelative(h.at)}</td>
                  <td>{h.instanceName}</td>
                  <td>{h.modName}</td>
                  <td><Badge tone={h.action === 'uninstall' ? 'neutral' : h.action === 'install' || h.action === 'update' ? 'ok' : 'accent'}>{h.action}</Badge></td>
                  <td className="muted selectable" style={{ fontSize: 12.5 }}>{h.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {install && <InstallFlow request={install} onClose={() => { setInstall(null); void reload(); }} />}
    </div>
  );
}

function InstanceMods({ instance, mods, sort, updates, onInstallFile, onUpdate, reload }: {
  instance: Instance; mods: InstalledMod[]; sort: SortKey; updates: Record<string, ModUpdateInfo>; onInstallFile: () => void; onUpdate: (m: InstalledMod) => void; reload: () => Promise<void>;
}) {
  const navigate = useApp((s) => s.navigate);
  const running = useApp((s) => s.running.some((p) => p.instanceId === instance.id && p.state === 'running'));
  const [conflicts, setConflicts] = useState<ModConflict[]>([]);
  const [points, setPoints] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    void api('mods.conflicts', instance.id).then(setConflicts).catch(() => setConflicts([]));
  }, [mods, instance.id]);
  const ordered = useMemo(() => {
    const by: Record<SortKey, (a: InstalledMod, b: InstalledMod) => number> = {
      order: (a, b) => a.loadOrder - b.loadOrder,
      name: (a, b) => a.name.localeCompare(b.name),
      installed: (a, b) => b.installedAt.localeCompare(a.installedAt),
      updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt)
    };
    return [...mods].sort(by[sort]);
  }, [mods, sort]);

  const move = async (index: number, delta: number) => {
    const ids = ordered.map((m) => m.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved);
    setBusy('order');
    await act(() => api('mods.reorder', instance.id, ids), 'Load order updated');
    setBusy(null);
    await reload();
  };

  return (
    <section className="card" data-testid={`mymods-${instance.name}`}>
      <div className="card-head">
        <div className={`inst-icon ${GAMES[instance.gameId].family}`} style={{ width: 38, height: 38, fontSize: 15 }}>{GAMES[instance.gameId].title.slice(0, 1)}</div>
        <div className="grow">
          <h3>{instance.name}</h3>
          <div className="muted" style={{ fontSize: 12.5 }}>{GAMES[instance.gameId].title} · {mods.length} mod(s) · {mods.filter((m) => m.enabled).length} enabled{running ? ' · running' : ''}</div>
        </div>
        <Button size="sm" icon={<FileUp size={14} />} onClick={onInstallFile} disabled={running}>Install from file</Button>
        <Button size="sm" icon={<Package size={14} />} onClick={() => navigate('mods', { game: instance.gameId, instance: instance.id })}>Browse mods</Button>
        <Button size="sm" icon={<Save size={14} />} onClick={() => setPoints(true)}>Restore points</Button>
        <Button size="sm" icon={<Undo2 size={14} />} onClick={() => setConfirmRestore(true)} disabled={!mods.length || running}>Restore original files</Button>
      </div>
      {running && <div style={{ marginBottom: 12 }}><Notice tone="info">This instance is running. Mods can be changed after you close the game.</Notice></div>}
      {conflicts.map((c) => <div key={c.path} style={{ marginBottom: 10 }}><Notice tone={c.severity === 'error' ? 'bad' : 'warn'}>{c.message}</Notice></div>)}
      {mods.length === 0 ? (
        <div className="muted" style={{ padding: '10px 2px' }}>No mods installed in this instance.</div>
      ) : (
        <div className="col" style={{ gap: 8 }}>
          {ordered.map((m, i) => (
            <div key={m.id} className={`installed-row ${m.enabled ? '' : 'disabled'}`} data-testid={`installed-${m.name}`}>
              {sort === 'order' ? (
                <>
                  <div className="order-num" title="Load order: lower mods win when two change the same file">{i + 1}</div>
                  <div className="order-btns">
                    <button aria-label="Move up" disabled={i === 0 || !!busy || running} onClick={() => move(i, -1)}><ChevronUp size={13} /></button>
                    <button aria-label="Move down" disabled={i === ordered.length - 1 || !!busy || running} onClick={() => move(i, 1)}><ChevronDown size={13} /></button>
                  </div>
                </>
              ) : null}
              {m.thumbnailUrl ? <img className="thumb" src={m.thumbnailUrl} alt="" /> : <div className="thumb"><Package size={18} /></div>}
              <div className="grow">
                <div className="row" style={{ gap: 8 }}>
                  <strong className="truncate">{m.name}</strong>
                  {m.version && <Badge tone="neutral">{m.version}</Badge>}
                  {updates[m.id]?.hasUpdate && <Badge tone="solid">Update available</Badge>}
                  {m.modpackInstallId && <Badge tone="accent">Modpack</Badge>}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {m.source === 'gamebanana' ? 'GameBanana' : m.source === 'gamejolt' ? 'Game Jolt' : m.source === 'underune' ? 'Underune community' : 'From a file'} · {m.files.length} file(s) · installed {formatRelative(m.installedAt)}
                  {m.author ? ` · by ${m.author}` : ''}
                </div>
              </div>
              {busy === m.id ? <Spinner /> : null}
              <Toggle
                on={m.enabled}
                disabled={!!busy || running}
                label={m.enabled ? 'Disable mod' : 'Enable mod'}
                onChange={async (v) => {
                  setBusy(m.id);
                  await act(() => api('mods.setEnabled', m.id, v), v ? `${m.name} enabled` : `${m.name} disabled`);
                  setBusy(null);
                  await reload();
                }}
              />
              <Menu
                trigger={(t) => <Button variant="ghost" size="sm" iconOnly aria-label="Mod actions" icon={<Ellipsis size={16} />} onClick={t} />}
                items={[
                  { label: updates[m.id]?.hasUpdate ? 'Update now' : 'Update', icon: <RefreshCw size={15} />, onClick: () => onUpdate(m), disabled: m.source === 'local' || running },
                  { label: 'Reinstall', icon: <RotateCcw size={15} />, disabled: running, onClick: async () => { await act(() => api('mods.reinstall', m.id), `${m.name} reinstalled`); await reload(); } },
                  { label: 'Show files', icon: <FolderOpen size={15} />, onClick: () => act(() => api('mods.openStoreFolder', m.id)) },
                  { label: 'Open mod page', icon: <ExternalLink size={15} />, disabled: !m.pageUrl, onClick: () => m.pageUrl && act(() => api('app.openExternal', m.pageUrl!)) },
                  { divider: true, label: '' },
                  { label: 'Uninstall', icon: <Trash2 size={15} />, danger: true, disabled: running, onClick: async () => { setBusy(m.id); await act(() => api('mods.uninstall', m.id), `${m.name} uninstalled`); setBusy(null); await reload(); } }
                ]}
              />
            </div>
          ))}
        </div>
      )}
      {points && <RestorePoints instance={instance} onClose={() => { setPoints(false); void reload(); }} />}
      {confirmRestore && (
        <Confirm
          title="Restore the original game files?"
          message="All mods in this instance are disabled and every changed file is put back exactly as it was (from Underune's backups). The mods stay in the list, so you can enable them again later."
          confirmLabel="Restore originals"
          onConfirm={async () => { await act(() => api('backups.restoreOriginalFiles', instance.id), 'Original files restored'); await reload(); }}
          onClose={() => setConfirmRestore(false)}
        />
      )}
    </section>
  );
}

function RestorePoints({ instance, onClose }: { instance: Instance; onClose: () => void }) {
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => api('backups.list', instance.id).then(setList), [instance.id]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Modal wide title={`Restore points · ${instance.name}`} subtitle="A restore point saves this instance's mod setup (and its separate saves). Restoring rebuilds it exactly." icon={<History size={18} />} onClose={onClose}>
      <div className="row" style={{ alignItems: 'flex-end', marginBottom: 16 }}>
        <div className="grow"><Field label="New restore point"><input className="input" placeholder="e.g. Before trying the difficulty mod" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} /></Field></div>
        <Button variant="primary" busy={busy === 'create'} icon={<Save size={15} />} onClick={async () => { setBusy('create'); await act(() => api('backups.createRestorePoint', instance.id, label), 'Restore point created'); setLabel(''); setBusy(null); await load(); }}>
          Create
        </Button>
      </div>
      {!list && <Spinner />}
      {list && list.length === 0 && <div className="muted">No backups yet. Original files are backed up automatically the first time a mod changes them.</div>}
      <div className="col" style={{ gap: 8 }}>
        {list?.map((b) => (
          <div key={b.id} className="file-row">
            {b.kind === 'originals' ? <Undo2 size={18} className="muted" /> : <Save size={18} className="muted" />}
            <div className="grow">
              <strong>{b.label}</strong>
              <div className="muted" style={{ fontSize: 12 }}>
                {b.kind === 'originals' ? `${b.fileCount} original file(s) · ${formatBytes(b.sizeBytes)} · kept automatically` : `${b.modCount} mod(s) · ${b.fileCount} save file(s) · ${formatRelative(b.createdAt)}`}
              </div>
            </div>
            <Button size="sm" busy={busy === b.id} onClick={async () => { setBusy(b.id); await act(() => api('backups.restore', b.id), 'Restored'); setBusy(null); await load(); }}>Restore</Button>
            {b.kind !== 'originals' && <Button size="sm" variant="ghost" iconOnly aria-label="Delete restore point" icon={<Trash2 size={14} />} onClick={async () => { await act(() => api('backups.delete', b.id)); await load(); }} />}
          </div>
        ))}
      </div>
    </Modal>
  );
}
/* Made by Crumbs + 21kid */
