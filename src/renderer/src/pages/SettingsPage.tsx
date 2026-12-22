/**
 * Settings: every option persists in the database and applies immediately.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Archive, Brush, CircleArrowUp, Copy, Download, FileDown, FileUp, FolderOpen, Gamepad2, Globe, HardDrive, History, Puzzle, RefreshCw, RotateCcw, Settings2, Terminal, Trash2 } from 'lucide-react';
import { GAMES, type GameId } from '@shared/games';
import { formatBytes, formatRelative } from '@shared/format';
import { THEME_IDS, THEMES, type DeepPartial, type Settings } from '@shared/settings';
import { DOWNLOAD_PAGE_URL, type LogEntry, type ReleaseInfo, type StorageUsage } from '@shared/types';
import { api } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, Confirm, Field, logoFor, Notice, Progress, Spinner, StatusBadge, Toggle } from '../components/ui';
import { customPalette } from '@shared/themePalette';
import { ConnectPanel } from './CommunityPage';

type Section = 'general' | 'updates' | 'games' | 'downloads' | 'storage' | 'mods' | 'appearance' | 'community' | 'advanced';
const SECTIONS: { id: Section; label: string; icon: ReactNode }[] = [
  { id: 'general', label: 'General', icon: <Settings2 size={16} /> },
  { id: 'updates', label: 'Updates', icon: <CircleArrowUp size={16} /> },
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
        {section === 'updates' && <Updates s={s} />}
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
      <Row title="Start Underune when I sign in" help={window.underune.platform === 'linux' ? 'Not available on Linux yet: add Underune to the startup applications of your desktop instead.' : 'Only applies to the installed app.'}><Toggle on={s.general.launchAtStartup} onChange={(v) => update({ general: { launchAtStartup: v } })} /></Row>
      <Row title="Desktop notifications" help="Show a desktop notification for finished downloads and installs while Underune is in the background."><Toggle on={s.general.notifications} onChange={(v) => update({ general: { notifications: v } })} /></Row>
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

function Updates({ s }: { s: Settings }) {
  const st = useApp((x) => x.updates);
  const [releases, setReleases] = useState<ReleaseInfo[] | null>(null);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [pick, setPick] = useState<ReleaseInfo | null>(null);
  const loadReleases = () => {
    setReleaseError(null);
    api('updates.releases').then(setReleases).catch((err) => setReleaseError(err instanceof Error ? err.message : String(err)));
  };
  useEffect(loadReleases, []);
  if (!st) return <Spinner />;
  const busy = st.state === 'checking' || st.state === 'downloading' || st.state === 'installing';
  const statusLine = (() => {
    switch (st.state) {
      case 'checking': return st.downgrade ? `Preparing Underune ${st.version}…` : 'Checking for updates…';
      case 'available': return `Underune ${st.version} is available.`;
      case 'not-available': return 'You have the latest version.';
      case 'downloading': return `Downloading Underune ${st.version}… ${st.percent ?? 0}%`;
      case 'downloaded': return st.downgrade ? `Underune ${st.version} is downloaded.` : `Underune ${st.version} is ready to install.`;
      case 'installing': return `Installing Underune ${st.version}… Underune restarts by itself.`;
      case 'error': return st.error ?? 'Something went wrong.';
      default: return 'Not checked yet.';
    }
  })();
  const list = releases ? (showAll ? releases : releases.slice(0, 6)) : [];
  return (
    <>
      <div className="card">
        <div className="card-head"><h3>Updates</h3><span className="spacer" /><Badge tone="accent">Version {st.currentVersion}</Badge></div>
        <Row title="Update Underune automatically" help="Checks GitHub for new versions shortly after start-up and every 6 hours, downloads them in the background and installs them the next time Underune restarts.">
          <Toggle on={s.general.autoUpdate} onChange={(v) => update({ general: { autoUpdate: v } })} />
        </Row>
        <div className="setting-row" data-testid="update-status">
          <div className="grow">
            <div className="setting-title" style={{ color: st.state === 'error' ? 'var(--c-danger)' : undefined }}>{statusLine}</div>
            <div className="setting-help">
              {st.checkedAt ? `Last checked ${formatRelative(st.checkedAt)}.` : 'Underune checks GitHub Releases for new versions.'}
              {st.note ? ` ${st.note}` : ''}
            </div>
            {st.state === 'downloading' && <div style={{ marginTop: 8 }}><Progress value={(st.percent ?? 0) / 100} active /></div>}
          </div>
          <div className="setting-control row">
            {st.state === 'downloaded' && !st.downgrade && <Button variant="primary" icon={<RotateCcw size={14} />} onClick={() => act(() => api('updates.install'))}>Restart and update</Button>}
            {st.state === 'available' && st.canInstall && !s.general.autoUpdate && <Button variant="primary" icon={<Download size={14} />} onClick={() => act(() => api('updates.download'))}>Download</Button>}
            {st.state === 'available' && !st.canInstall && <Button variant="primary" icon={<Globe size={14} />} onClick={() => act(() => api('app.openExternal', DOWNLOAD_PAGE_URL))}>Get it from the website</Button>}
            <Button icon={<RefreshCw size={14} />} busy={st.state === 'checking'} disabled={busy} onClick={() => act(() => api('updates.check'))}>Check for updates</Button>
          </div>
        </div>
        {st.releaseNotes && (st.state === 'available' || st.state === 'downloading' || st.state === 'downloaded') && (
          <div className="setting-row"><div className="grow"><div className="setting-title">What's new in {st.version}</div><div className="setting-help" style={{ whiteSpace: 'pre-wrap' }}>{st.releaseNotes}</div></div></div>
        )}
      </div>
      <div className="card">
        <div className="card-head"><h3>Versions</h3><span className="spacer" /><Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} onClick={loadReleases}>Refresh</Button></div>
        <p className="muted" style={{ marginBottom: 12, fontSize: 13 }}>
          Every published Underune version. Install an older one to go back if a new version causes problems (downgrading). Your instances, mods and settings are kept.
        </p>
        {releaseError && <Notice tone="warn" title="Couldn't load the versions">{releaseError}</Notice>}
        {!releases && !releaseError && <Spinner />}
        {list.map((r) => (
          <div className="setting-row" key={r.version} data-version={r.version}>
            <div className="grow">
              <div className="setting-title row" style={{ gap: 8 }}>
                Underune {r.version}
                {r.current && <Badge tone="ok">Installed</Badge>}
                {r.newer && <Badge tone="accent">Newer</Badge>}
                {releases && r.version === releases[0].version && <Badge tone="neutral">Latest</Badge>}
              </div>
              <div className="setting-help">{r.publishedAt ? `Released ${new Date(r.publishedAt).toLocaleDateString()}` : ''}</div>
            </div>
            <div className="setting-control row">
              <Button size="sm" variant="ghost" icon={<Globe size={14} />} onClick={() => act(() => api('app.openExternal', r.url))}>Release page</Button>
              {!r.current && r.installable && (
                <Button size="sm" variant={r.newer ? 'primary' : 'default'} disabled={busy} icon={r.newer ? <Download size={14} /> : <History size={14} />} onClick={() => setPick(r)}>
                  {r.newer ? 'Install' : 'Downgrade'}
                </Button>
              )}
            </div>
          </div>
        ))}
        {releases && releases.length > 6 && <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${releases.length} versions`}</Button>}
        {releases && releases.length > 0 && !st.canInstall && <div className="setting-help" style={{ marginTop: 8 }}>{st.note} Use a version's release page to download its setup.</div>}
      </div>
      {pick && (
        <Confirm
          title={pick.newer ? `Install Underune ${pick.version}?` : `Downgrade to Underune ${pick.version}?`}
          confirmLabel={pick.newer ? 'Install and restart' : 'Downgrade and restart'}
          danger={!pick.newer}
          message={
            <>
              Underune downloads version {pick.version}, closes, installs it and starts again. Your instances, mods, backups and settings are kept.
              {!pick.newer && <><br /><br /><b>Automatic updates will be turned off</b>, so Underune doesn't update itself straight back. Turn them on again in this section when you want the newest version.</>}
              {!pick.newer && compareVersions(pick.version, '0.1.2') < 0 && <><br /><br />Versions before 0.1.2 have no updater: to come back to the newest version later, download it from the website.</>}
            </>
          }
          onConfirm={() => act(() => api('updates.installVersion', pick.version))}
          onClose={() => setPick(null)}
        />
      )}
    </>
  );
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0) ? 1 : -1;
  return 0;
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
          <div className="row"><Button size="sm" onClick={async () => { const p = await act(() => api('settings.chooseFile', window.underune.platform === 'win32' ? 'Choose xdelta3.exe' : 'Choose the xdelta3 program', window.underune.platform === 'win32' ? ['exe'] : [])); if (p) await update({ mods: { xdelta3Path: p } }); }}>Choose…</Button>{s.mods.xdelta3Path && <Button size="sm" variant="ghost" onClick={() => update({ mods: { xdelta3Path: null } })}>Clear</Button>}</div>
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

const ACCENTS = ['#8B5CF6', '#EC4899', '#F472B6', '#DC2626', '#6366F1', '#14B8A6', '#0EA5E9', '#10B981', '#F97316', '#EAB308', '#A855F7'];
const THEME_LIST = THEME_IDS.map((id) => ({ id, label: THEMES[id].label }));

/** Accepts "cf7724", "#CF7724" or the short "#c72"; returns "#CF7724" or null. */
function parseHex(input: string): string | null {
  let v = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(v)) v = v.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(v) ? `#${v.toUpperCase()}` : null;
}

/** A colour picker plus a hex-code box that stay in step. */
function HexField({ label, help, value, onChange }: { label: string; help: string; value: string; onChange: (hex: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const hex = parseHex(text);
    if (hex) onChange(hex);
    else setText(value);
  };
  const bad = parseHex(text) === null;
  return (
    <div className="hex-field">
      <div className="setting-title">{label}</div>
      <div className="setting-help">{help}</div>
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <input type="color" className="color-input" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} aria-label={`${label} colour picker`} />
        <input
          className={`input hex-input ${bad ? 'invalid' : ''}`}
          value={text}
          spellCheck={false}
          maxLength={7}
          placeholder="#CF7724"
          aria-label={`${label} hex code`}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
      </div>
    </div>
  );
}

function CustomColors({ s }: { s: Settings }) {
  const c = s.appearance.customColors;
  const set = (patch: Partial<Settings['appearance']['customColors']>) => update({ appearance: { theme: 'custom', customColors: { ...c, ...patch } } });
  const palette = customPalette(c.main, c.side);
  return (
    <div className="custom-colors">
      <div className="custom-colors-head">
        <img src={logoFor('custom', c)} width={44} height={44} alt="" draggable={false} />
        <div className="grow">
          <div className="setting-title">Your own colours</div>
          <div className="setting-help">Type two hex codes. The whole app, the logo and the app icon are made from them ({palette.tone === 'light' ? 'light' : 'dark'} theme, because the side colour is {palette.tone}).</div>
        </div>
        {s.appearance.theme !== 'custom' && <Button size="sm" variant="primary" onClick={() => update({ appearance: { theme: 'custom' } })}>Use my colours</Button>}
      </div>
      <div className="custom-colors-fields">
        <HexField label="Main colour" help="Buttons, highlights and the logo." value={c.main} onChange={(main) => set({ main })} />
        <HexField label="Side colour" help="Backgrounds and cards." value={c.side} onChange={(side) => set({ side })} />
      </div>
      {s.appearance.accent !== null && s.appearance.theme === 'custom' && (
        <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>An accent colour is set below and overrides your main colour on buttons. Pick "Theme colour" there to use your main colour.</p>
      )}
    </div>
  );
}

/** Theme-card preview colours for the Custom theme (CSS variables read by pages.css). */
function customPreview(c: { main: string; side: string }): CSSProperties {
  const p = customPalette(c.main, c.side).tokens;
  return { '--pv-bg': p['--c-bg'], '--pv-card': p['--c-card-2'], '--pv-bar': `linear-gradient(90deg, ${p['--c-primary-dark']}, ${p['--c-primary']})` } as CSSProperties;
}

function Appearance({ s }: { s: Settings }) {
  const games = useApp((st) => st.games);
  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="card">
        <div className="card-head"><h3>Theme</h3></div>
        <p className="muted" style={{ marginBottom: 12, fontSize: 13 }}>Each theme has its own logo, and the app icon in your taskbar, Dock and tray switches with it.</p>
        <div className="theme-grid">
          {THEME_LIST.map(({ id: t, label }) => (
            <button key={t} className={`theme-card ${s.appearance.theme === t ? 'selected' : ''} theme-${t}`} onClick={() => update({ appearance: { theme: t } })} data-theme-option={t}>
              <div className="theme-preview" style={t === 'custom' ? customPreview(s.appearance.customColors) : undefined}><span /><span /><span /></div>
              <div className="theme-name"><img src={logoFor(t, s.appearance.customColors)} width={22} height={22} alt="" draggable={false} /><strong>{label}</strong></div>
            </button>
          ))}
        </div>
        <CustomColors s={s} />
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
          <Notice tone="info">Your sign-in token is encrypted with your system's secure storage (Windows data protection, macOS Keychain or the Linux keyring) and never written to logs.</Notice>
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
