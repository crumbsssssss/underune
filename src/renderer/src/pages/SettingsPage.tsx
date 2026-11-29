/**
 * Settings: every option persists in the database and applies immediately.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Archive, Brush, Copy, Download, FileDown, FileUp, FolderOpen, Gamepad2, Globe, HardDrive, Puzzle, RefreshCw, RotateCcw, Settings2, Terminal, Trash2 } from 'lucide-react';
import { GAMES, type GameId } from '@shared/games';
import { formatBytes, formatRelative } from '@shared/format';
import type { DeepPartial, Settings, ThemeId } from '@shared/settings';
import type { LogEntry, StorageUsage } from '@shared/types';
import { api } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, Confirm, Field, Notice, Spinner, StatusBadge, Toggle } from '../components/ui';
import { ConnectPanel } from './CommunityPage';

type Section = 'general' | 'games' | 'downloads' | 'storage' | 'mods' | 'appearance' | 'community' | 'advanced';
const SECTIONS: { id: Section; label: string; icon: ReactNode }[] = [
  { id: 'general', label: 'General', icon: <Settings2 size={16} /> },
  { id: 'games', label: 'Games', icon: <Gamepad2 size={16} /> },
  { id: 'downloads', label: 'Downloads', icon: <Download size={16} /> },
  { id: 'storage', label: 'Storage', icon: <HardDrive size={16} /> },
  { id: 'mods', label: 'Mods & backups', icon: <Puzzle size={16} /> },
  { id: 'appearance', label: 'Appearance', icon: <Brush size={16} /> },
  { id: 'community', label: 'Community', icon: <Globe size={16} /> },
  { id: 'advanced', label: 'Advanced', icon: <Terminal size={16} /> }
];

const update = (patch: DeepPartial<Settings>) => act(() => api('settings.update', patch));

function Row({ title, help, children }: { title: string; help?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="grow">
        <div className="setting-title">{title}</div>
        {help && <div className="setting-help">{help}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

export function SettingsPage() {
  const route = useApp((s) => s.route);
  const [section, setSection] = useState<Section>((route.params.section as Section) || 'general');
  const s = useApp((st) => st.settings);
  if (!s) return <Spinner />;
  return (
    <div className="page settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        {SECTIONS.map((x) => (
          <button key={x.id} className={`nav-item ${section === x.id ? 'active' : ''}`} onClick={() => setSection(x.id)} data-settings={x.id}>
            {x.icon}
            <span className="nav-label">{x.label}</span>
          </button>
        ))}
      </nav>
      <div className="settings-body">
        {section === 'general' && <General s={s} />}
        {section === 'games' && <Games s={s} />}
        {section === 'downloads' && <Downloads s={s} />}
        {section === 'storage' && <Storage />}
        {section === 'mods' && <Mods s={s} />}
        {section === 'appearance' && <Appearance s={s} />}
        {section === 'community' && <Community />}
        {section === 'advanced' && <Advanced s={s} />}
      </div>
    </div>
  );
}

function General({ s }: { s: Settings }) {
  const [name, setName] = useState(s.general.profileName);
  return (
    <div className="card">
      <div className="card-head"><h3>General</h3></div>
      <Row title="Profile name" help="Shown on Home and in the sidebar.">
        <div className="row"><input className="input" style={{ width: 200 }} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={() => name !== s.general.profileName && update({ general: { profileName: name } })} />
          <input type="color" value={s.general.profileColor} onChange={(e) => update({ general: { profileColor: e.target.value.toUpperCase() } })} aria-label="Profile color" className="color-input" /></div>
      </Row>
      <Row title="Language" help="Underune is currently available in English only."><select className="select" style={{ width: 160 }} value="en" disabled><option value="en">English</option></select></Row>
      <Row title="Start Underune when I sign in to Windows" help="Only applies to the installed app."><Toggle on={s.general.launchAtStartup} onChange={(v) => update({ general: { launchAtStartup: v } })} /></Row>
      <Row title="Desktop notifications" help="Show a Windows notification for finished downloads and installs while Underune is in the background."><Toggle on={s.general.notifications} onChange={(v) => update({ general: { notifications: v } })} /></Row>
      <Row title="Minimize to the system tray"><Toggle on={s.general.minimizeToTray} onChange={(v) => update({ general: { minimizeToTray: v } })} /></Row>
      <Row title="When I close the window">
        <select className="select" style={{ width: 220 }} value={s.general.closeBehavior} onChange={(e) => update({ general: { closeBehavior: e.target.value as Settings['general']['closeBehavior'] } })}>
          <option value="quit">Quit Underune</option>
          <option value="minimize-to-tray">Keep running in the tray</option>
        </select>
      </Row>
    </div>
  );
}

function Games({ s }: { s: Settings }) {
  const games = useApp((st) => st.games);
  const instances = useApp((st) => st.instances);
  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="card">
        <div className="card-head"><h3>Game locations</h3><span className="spacer" /><Button size="sm" icon={<RefreshCw size={14} />} onClick={() => act(() => api('games.rescanSteam'), 'Steam scan finished')}>Rescan Steam</Button></div>
        {games.map((g) => (
          <Row key={g.definition.id} title={g.definition.title} help={<span className="mono">{g.installation.path ?? 'Not found'}</span>}>
            <div className="row">
              <StatusBadge status={g.installation.status} />
              <Badge tone="neutral">{g.installation.source === 'manual' ? 'Manual' : g.installation.source === 'steam' ? 'Steam' : '—'}</Badge>
              <Button size="sm" onClick={() => act(() => api('games.browseForGame', g.definition.id))}>Change…</Button>
              {g.installation.source === 'manual' && <Button size="sm" variant="ghost" onClick={() => act(() => api('games.clearManualPath', g.definition.id))}>Use Steam</Button>}
              <Button size="sm" variant="ghost" disabled={!g.installation.path} onClick={() => act(() => api('games.verify', g.definition.id), 'Verified')}>Verify</Button>
            </div>
          </Row>
        ))}
        <Row title="Scan Steam when Underune starts"><Toggle on={s.games.autoScanOnStartup} onChange={(v) => update({ games: { autoScanOnStartup: v } })} /></Row>
      </div>
      <div className="card">
        <div className="card-head"><h3>Deltarune Demo</h3></div>
        <Row title="Show the Deltarune Demo" help="The official free demo is kept separate from the full game: its own instances, mods and settings."><Toggle on={s.games.showDemo} onChange={(v) => update({ games: { showDemo: v } })} /></Row>
        <Row title="Use the demo when the full game is missing" help="Home shows the demo in the Deltarune slot (clearly labelled) until the full game is installed."><Toggle on={s.games.preferDemoWhenFullMissing} onChange={(v) => update({ games: { preferDemoWhenFullMissing: v } })} /></Row>
        <Row title="Get the demo">
          <div className="row"><Button size="sm" variant="primary" onClick={() => act(() => api('games.openSteam', 'deltarune-demo', 'install'), 'Opening Steam…')}>Install via Steam</Button><Button size="sm" onClick={() => act(() => api('games.browseForGame', 'deltarune-demo'))}>Locate demo…</Button></div>
        </Row>
      </div>
      <div className="card">
        <div className="card-head"><h3>Launching</h3></div>
        <Row title="Start Vanilla through Steam" help="Steam then tracks playtime and shows its overlay. Chapter selection needs a direct start, so with this on, Vanilla Deltarune opens the in-game chapter select.">
          <Toggle on={s.games.vanillaViaSteam} onChange={(v) => update({ games: { vanillaViaSteam: v } })} />
        </Row>
        <Row title="Warn about shared saves" help="Shows a reminder when an instance that uses your normal saves is started."><Toggle on={s.games.warnSharedSaves} onChange={(v) => update({ games: { warnSharedSaves: v } })} /></Row>
        {games.filter((g) => !g.locked).map((g) => (
          <Row key={g.definition.id} title={`Default instance for ${g.definition.title}`}>
            <select className="select" style={{ width: 220 }} value={g.defaultInstanceId ?? ''} onChange={(e) => e.target.value && act(() => api('instances.setDefault', e.target.value))}>
              <option value="">None</option>
              {instances.filter((i) => i.gameId === g.definition.id).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </Row>
        ))}
      </div>
    </div>
  );
}

function Downloads({ s }: { s: Settings }) {
  return (
    <div className="card">
      <div className="card-head"><h3>Downloads</h3></div>
      <Row title="Download folder" help={<span className="mono">{s.downloads.directory ?? 'Default (inside Underune’s data folder)'}</span>}>
        <div className="row">
          <Button size="sm" onClick={async () => { const d = await act(() => api('settings.chooseDirectory', 'Choose a download folder')); if (d) await update({ downloads: { directory: d } }); }}>Change…</Button>
          {s.downloads.directory && <Button size="sm" variant="ghost" onClick={() => update({ downloads: { directory: null } })}>Reset</Button>}
          <Button size="sm" variant="ghost" icon={<FolderOpen size={14} />} onClick={() => act(() => api('app.openPath', 'downloads'))}>Open</Button>
        </div>
      </Row>
      <Row title="Downloads at the same time"><select className="select" style={{ width: 100 }} value={s.downloads.maxConcurrent} onChange={(e) => update({ downloads: { maxConcurrent: Number(e.target.value) } })}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}</select></Row>
      <Row title="Automatic retries" help="Failed downloads are retried with increasing waits."><select className="select" style={{ width: 100 }} value={s.downloads.retryAttempts} onChange={(e) => update({ downloads: { retryAttempts: Number(e.target.value) } })}>{[0, 1, 2, 3, 5, 8].map((n) => <option key={n}>{n}</option>)}</select></Row>
      <Row title="Keep downloaded archives" help="Lets Underune reuse a verified download instead of fetching it again."><Toggle on={s.downloads.keepArchives} onChange={(v) => update({ downloads: { keepArchives: v } })} /></Row>
      <Row title="Download cache & temporary files">
        <div className="row">
          <Button size="sm" icon={<Trash2 size={14} />} onClick={async () => { const r = await act(() => api('app.clearCache')); if (r) useApp.getState().toast('success', `Cache cleared: ${formatBytes(r.freedBytes)} freed`); }}>Clear image cache</Button>
          <Button size="sm" icon={<Trash2 size={14} />} onClick={async () => { const r = await act(() => api('app.clearTemp')); if (r) useApp.getState().toast('success', `Temporary files cleared: ${formatBytes(r.freedBytes)}`); }}>Clear temp</Button>
        </div>
      </Row>
    </div>
  );
}

function Storage() {
  const [u, setU] = useState<StorageUsage | null>(null);
  useEffect(() => {
    void api('app.getStorageUsage').then(setU);
  }, []);
  if (!u) return <div className="card"><Spinner /></div>;
  const parts: { label: string; bytes: number; kind: Parameters<typeof api<'app.openPath'>>[1] | null }[] = [
    { label: 'Instances (game copies)', bytes: u.instancesBytes, kind: 'instances' },
    { label: 'Mod storage', bytes: u.modStoreBytes, kind: 'mods' },
    { label: 'Downloads', bytes: u.downloadsBytes, kind: 'downloads' },
    { label: 'Backups', bytes: u.backupsBytes, kind: 'backups' },
    { label: 'Cache & temporary files', bytes: u.cacheBytes, kind: null },
    { label: 'Logs', bytes: u.logsBytes, kind: 'logs' },
    { label: 'Database', bytes: u.databaseBytes, kind: 'data' }
  ];
  const max = Math.max(1, ...parts.map((p) => p.bytes));
  return (
    <div className="card">
      <div className="card-head"><h3>Storage</h3><span className="spacer" /><Badge tone="accent">{formatBytes(u.totalBytes)} used</Badge>{u.freeBytes !== null && <Badge tone="neutral">{formatBytes(u.freeBytes)} free on this drive</Badge>}</div>
      <div className="col" style={{ gap: 12 }}>
        {parts.map((p) => (
          <div key={p.label} className="row">
            <div style={{ width: 220 }}>{p.label}</div>
            <div className="grow progress lg"><span style={{ width: `${(p.bytes / max) * 100}%` }} /></div>
            <div style={{ width: 90, textAlign: 'right' }} className="mono">{formatBytes(p.bytes)}</div>
            {p.kind ? <Button size="sm" variant="ghost" iconOnly aria-label={`Open ${p.label}`} icon={<FolderOpen size={14} />} onClick={() => act(() => api('app.openPath', p.kind!))} /> : <span style={{ width: 30 }} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function Mods({ s }: { s: Settings }) {
  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="card">
        <div className="card-head"><h3>Mod management</h3></div>
        <Row title="Default mod source"><select className="select" style={{ width: 200 }} value={s.mods.defaultSource} onChange={(e) => update({ mods: { defaultSource: e.target.value as Settings['mods']['defaultSource'] } })}><option value="gamebanana">GameBanana</option><option value="gamejolt">Game Jolt</option><option value="underune">Underune Community</option></select></Row>
        <Row title="Check installed mods for updates" help="Checks the mod pages when you open My Mods."><Toggle on={s.mods.autoCheckUpdates} onChange={(v) => update({ mods: { autoCheckUpdates: v } })} /></Row>
        <Row title="Always review before installing" help="Off = one-click installs whenever the plan needs no decisions."><Toggle on={s.mods.confirmBeforeInstall} onChange={(v) => update({ mods: { confirmBeforeInstall: v } })} /></Row>
        <Row title="Show mods with content warnings"><Toggle on={s.mods.showContentWarnings} onChange={(v) => update({ mods: { showContentWarnings: v } })} /></Row>
        <Row title="Mods per page"><select className="select" style={{ width: 100 }} value={s.mods.perPage} onChange={(e) => update({ mods: { perPage: Number(e.target.value) } })}>{[12, 24, 36, 50].map((n) => <option key={n}>{n}</option>)}</select></Row>
        <Row title="Never install or run programs from mods" help="Always on: .exe, .dll, scripts and installers inside mod downloads are skipped and never executed."><Toggle on disabled onChange={() => undefined} /></Row>
        <Row title="xdelta3 for special patches (optional)" help={<>Only needed for patches made with xdelta3's secondary compression. <span className="mono">{s.mods.xdelta3Path ?? 'Not set'}</span></>}>
          <div className="row"><Button size="sm" onClick={async () => { const p = await act(() => api('settings.chooseFile', 'Choose xdelta3.exe', ['exe'])); if (p) await update({ mods: { xdelta3Path: p } }); }}>Choose…</Button>{s.mods.xdelta3Path && <Button size="sm" variant="ghost" onClick={() => update({ mods: { xdelta3Path: null } })}>Clear</Button>}</div>
        </Row>
      </div>
      <div className="card">
        <div className="card-head"><h3>Backups</h3></div>
        <Row title="Restore point before installing a modpack"><Toggle on={s.backups.restorePointBeforeModpack} onChange={(v) => update({ backups: { restorePointBeforeModpack: v } })} /></Row>
        <Row title="Restore point before updating mods"><Toggle on={s.backups.restorePointBeforeUpdate} onChange={(v) => update({ backups: { restorePointBeforeUpdate: v } })} /></Row>
        <Row title="Restore points kept per instance"><select className="select" style={{ width: 100 }} value={s.backups.maxRestorePoints} onChange={(e) => update({ backups: { maxRestorePoints: Number(e.target.value) } })}>{[5, 10, 20, 50].map((n) => <option key={n}>{n}</option>)}</select></Row>
        <Row title="Original game files" help="Backed up automatically the first time a mod changes them, and kept as long as the instance exists."><Badge tone="ok" icon={<Archive size={12} />}>Always on</Badge></Row>
      </div>
    </div>
  );
}

const ACCENTS = ['#8B5CF6', '#EC4899', '#F472B6', '#DC2626', '#6366F1', '#14B8A6'];
const THEMES: { id: ThemeId; label: string }[] = [
  { id: 'purple', label: 'Purple' },
  { id: 'blossom', label: 'Cherry Blossom' },
  { id: 'dark', label: 'Night Blossom' },
  { id: 'white', label: 'Pure White' },
  { id: 'crimson', label: 'Crimson' }
];

function Appearance({ s }: { s: Settings }) {
  const games = useApp((st) => st.games);
  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="card">
        <div className="card-head"><h3>Theme</h3></div>
        <div className="row" style={{ gap: 14, alignItems: 'stretch' }}>
          {THEMES.map(({ id: t, label }) => (
            <button key={t} className={`theme-card ${s.appearance.theme === t ? 'selected' : ''} theme-${t}`} onClick={() => update({ appearance: { theme: t } })} data-theme-option={t}>
              <div className="theme-preview"><span /><span /><span /></div>
              <strong>{label}</strong>
            </button>
          ))}
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h3>Accent & effects</h3></div>
        <Row title="Accent color" help="Theme colour uses each theme's own accent.">
          <div className="row">
            <button className={`swatch swatch-theme ${s.appearance.accent === null ? 'active' : ''}`} onClick={() => update({ appearance: { accent: null } })} aria-label="Use the theme's colour" title="Theme colour" />
            {ACCENTS.map((c) => <button key={c} className={`swatch ${s.appearance.accent?.toUpperCase() === c ? 'active' : ''}`} style={{ background: c }} onClick={() => update({ appearance: { accent: c } })} aria-label={`Accent ${c}`} />)}
            <input type="color" className="color-input" value={s.appearance.accent ?? '#8B5CF6'} onChange={(e) => update({ appearance: { accent: e.target.value.toUpperCase() } })} aria-label="Custom accent" /></div>
        </Row>
        <Row title="Animations" help="Smooth transitions and hover effects."><Toggle on={s.appearance.animations} onChange={(v) => update({ appearance: { animations: v } })} /></Row>
        <Row title="Background glow"><Toggle on={s.appearance.backgroundGlow} onChange={(v) => update({ appearance: { backgroundGlow: v } })} /></Row>
      </div>
      <div className="card">
        <div className="card-head"><h3>Game artwork</h3></div>
        <p className="muted" style={{ marginBottom: 10, fontSize: 13 }}>By default Underune shows artwork from your own Steam client's cache (never bundled or downloaded). You can pick your own images instead.</p>
        {games.map((g) => (
          <Row key={g.definition.id} title={g.definition.title} help={g.artwork.origin === 'steam-cache' ? 'From your Steam cache' : g.artwork.origin === 'custom' ? 'Custom image' : 'Generated artwork'}>
            <div className="row"><Button size="sm" onClick={() => act(() => api('games.chooseArtwork', g.definition.id as GameId))}>Choose image…</Button>{g.artwork.origin === 'custom' && <Button size="sm" variant="ghost" onClick={() => act(() => api('games.clearArtwork', g.definition.id))}>Reset</Button>}</div>
          </Row>
        ))}
      </div>
    </div>
  );
}

function Community() {
  const status = useApp((st) => st.community);
  return (
    <div className="col" style={{ gap: 18 }}>
      {status?.configured ? (
        <div className="card">
          <div className="card-head"><h3>Community server</h3></div>
          <Row title={status.serverName ?? 'Server'} help={<span className="mono">{status.serverUrl}</span>}>
            <div className="row">{status.reachable ? <Badge tone="ok">Connected</Badge> : <Badge tone="bad">Unreachable</Badge>}<Button size="sm" variant="danger" onClick={() => act(() => api('community.setServer', null), 'Disconnected')}>Disconnect</Button></div>
          </Row>
          <Row title="Account" help={status.user ? `Signed in as @${status.user.username} (${status.user.role})` : 'Not signed in'}>
            {status.user ? <Button size="sm" onClick={() => act(() => api('community.logout'), 'Signed out')}>Sign out</Button> : <Badge tone="neutral">Sign in on the Community page</Badge>}
          </Row>
          <Notice tone="info">Your sign-in token is encrypted with Windows' data protection and never written to logs.</Notice>
        </div>
      ) : (
        <ConnectPanel />
      )}
    </div>
  );
}

function Advanced({ s }: { s: Settings }) {
  const info = useApp((st) => st.info);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [level, setLevel] = useState<'all' | 'warn' | 'error'>('all');
  const [resetting, setResetting] = useState(false);
  const load = () => api('app.getLogs', 400).then(setLogs);
  useEffect(() => {
    void load();
  }, []);
  const shown = logs.filter((l) => level === 'all' || (level === 'warn' ? l.level === 'warn' || l.level === 'error' : l.level === 'error')).slice(-200).reverse();
  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="card">
        <div className="card-head"><h3>Logs & diagnostics</h3><span className="spacer" />
          <select className="select" style={{ width: 140 }} value={level} onChange={(e) => setLevel(e.target.value as typeof level)} aria-label="Log filter"><option value="all">All</option><option value="warn">Warnings</option><option value="error">Errors</option></select>
          <Button size="sm" icon={<RefreshCw size={14} />} onClick={load}>Refresh</Button>
          <Button size="sm" icon={<Copy size={14} />} onClick={() => act(() => api('app.copyText', shown.map((l) => `${l.at} ${l.message}`).join('\n')), 'Logs copied')}>Copy</Button>
          <Button size="sm" icon={<FolderOpen size={14} />} onClick={() => act(() => api('app.openPath', 'logs'))}>Open folder</Button>
          <Button size="sm" icon={<FileDown size={14} />} onClick={async () => { const r = await act(() => api('app.exportDiagnostics')); if (r) useApp.getState().toast('success', 'Diagnostics exported', r.path); }}>Export diagnostics</Button>
        </div>
        <div className="log-view selectable" data-testid="log-view">
          {shown.length === 0 && <div className="muted">No log entries.</div>}
          {shown.map((l, i) => <div key={i} className={`log-line ${l.level}`}><span className="faint">{formatRelative(l.at)}</span> {l.message}</div>)}
        </div>
        <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>Passwords and sign-in tokens are removed from logs before they are written.</div>
      </div>
      <div className="card">
        <div className="card-head"><h3>Developer</h3></div>
        <Row title="Developer mode" help="Shows extra technical details."><Toggle on={s.advanced.developerMode} onChange={(v) => update({ advanced: { developerMode: v } })} /></Row>
        <Row title="Log detail"><select className="select" style={{ width: 140 }} value={s.advanced.logLevel} onChange={(e) => update({ advanced: { logLevel: e.target.value as Settings['advanced']['logLevel'] } })}><option value="debug">Debug</option><option value="info">Info</option><option value="warn">Warnings</option><option value="error">Errors</option></select></Row>
        <Row title="Data folder" help={<span className="mono">{info?.dataDir}</span>}><Button size="sm" icon={<FolderOpen size={14} />} onClick={() => act(() => api('app.openPath', 'data'))}>Open</Button></Row>
        {s.advanced.developerMode && info && (
          <pre className="log-view mono selectable" style={{ maxHeight: 160 }}>{JSON.stringify(info, null, 2)}</pre>
        )}
      </div>
      <div className="card">
        <div className="card-head"><h3>Settings file</h3></div>
        <div className="row wrap">
          <Button icon={<FileDown size={15} />} onClick={async () => { const r = await act(() => api('settings.export')); if (r) useApp.getState().toast('success', 'Settings exported', r.path); }}>Export settings…</Button>
          <Button icon={<FileUp size={15} />} onClick={() => act(() => api('settings.import'), 'Settings imported')}>Import settings…</Button>
          <Button variant="danger" icon={<RotateCcw size={15} />} onClick={() => setResetting(true)}>Reset preferences</Button>
        </div>
      </div>
      {resetting && <Confirm danger title="Reset all preferences?" message="All settings go back to their defaults. Your game locations, instances, mods and saves are kept." confirmLabel="Reset" onConfirm={() => act(() => api('settings.reset'), 'Preferences reset')} onClose={() => setResetting(false)} />}
    </div>
  );
}
/* Made by Crumbs + 21kid */
