/**
 * Left navigation: logo, three nav groups, the live Activity mini-list
 * (background tasks + running games + downloads) and the profile.
 */
import { CircleArrowUp as ArrowUpCircle, BadgeCheck, Boxes, Download, Gamepad2, House, Info, Layers, PanelLeftClose, PanelLeftOpen, Puzzle, Settings, Square, Upload, Users, Library, Activity } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { formatBytes, formatSpeed } from '@shared/format';
import { api } from '../api';
import { act, useApp, type PageId } from '../store';
import { Button, Logo, Progress } from './ui';

interface NavDef {
  id: PageId;
  label: string;
  icon: ReactNode;
}

const MAIN: NavDef[] = [
  { id: 'home', label: 'Home', icon: <House size={19} /> },
  { id: 'games', label: 'Games', icon: <Gamepad2 size={19} /> },
  { id: 'mods', label: 'Mods', icon: <Puzzle size={19} /> },
  { id: 'modpacks', label: 'Modpacks', icon: <Boxes size={19} /> },
  { id: 'my-mods', label: 'My Mods', icon: <Library size={19} /> },
  { id: 'instances', label: 'Instances', icon: <Layers size={19} /> },
  { id: 'downloads', label: 'Downloads', icon: <Download size={19} /> }
];
const COMMUNITY: NavDef[] = [
  { id: 'community', label: 'Community', icon: <Users size={19} /> },
  { id: 'publish', label: 'Publish', icon: <Upload size={19} /> },
  { id: 'creators', label: 'Creator Profiles', icon: <BadgeCheck size={19} /> }
];
const APPLICATION: NavDef[] = [
  { id: 'settings', label: 'Settings', icon: <Settings size={19} /> },
  { id: 'about', label: 'About Underune', icon: <Info size={19} /> }
];

export function Sidebar() {
  const route = useApp((s) => s.route);
  const navigate = useApp((s) => s.navigate);
  const settings = useApp((s) => s.settings);
  const downloads = useApp((s) => s.downloads);
  const community = useApp((s) => s.community);
  const collapsed = settings?.general.sidebarCollapsed ?? false;
  const activeDownloads = downloads.filter((d) => d.state === 'downloading' || d.state === 'queued' || d.state === 'verifying').length;

  const item = (n: NavDef, badge?: number) => (
    <button
      key={n.id}
      className={`nav-item ${route.page === n.id ? 'active' : ''}`}
      onClick={() => navigate(n.id)}
      title={collapsed ? n.label : undefined}
      data-nav={n.id}
    >
      {n.icon}
      <span className="nav-label">{n.label}</span>
      {badge ? <span className="nav-badge">{badge}</span> : null}
      {badge ? <span className="nav-dot" /> : null}
    </button>
  );

  const name = settings?.general.profileName ?? 'Player';
  const color = settings?.general.profileColor ?? '#8B5CF6';
  return (
    <aside className="sidebar">
      <div className="brand">
        <Logo size={collapsed ? 38 : 36} />
        <div className="brand-text">
          <div className="brand-name gradient-text">Underune</div>
          <div className="brand-tag">Undertale · Deltarune</div>
        </div>
        {!collapsed && (
          <Button
            className="collapse-btn"
            variant="ghost"
            size="sm"
            iconOnly
            aria-label="Collapse sidebar"
            icon={<PanelLeftClose size={17} />}
            onClick={() => act(() => api('settings.update', { general: { sidebarCollapsed: true } }))}
          />
        )}
      </div>
      {collapsed && (
        <button className="nav-item" title="Expand sidebar" onClick={() => act(() => api('settings.update', { general: { sidebarCollapsed: false } }))}>
          <PanelLeftOpen size={19} />
        </button>
      )}
      <nav className="nav-scroll" aria-label="Main navigation">
        <div className="nav-section-title">MAIN</div>
        {MAIN.map((n) => item(n, n.id === 'downloads' ? activeDownloads : undefined))}
        <div className="nav-section-title">COMMUNITY</div>
        {COMMUNITY.map((n) => item(n))}
        <div className="nav-section-title">APPLICATION</div>
        {APPLICATION.map((n) => item(n))}
      </nav>
      <ActivityPanel />
      <button className="profile" onClick={() => navigate('settings', { section: 'general' })} title="Profile & settings">
        <div className="avatar" style={{ background: `linear-gradient(135deg, ${color}, var(--c-primary-light))` }}>
          {name.slice(0, 1).toUpperCase()}
        </div>
        <div className="profile-text grow">
          <div className="profile-name truncate">{name}</div>
          <div className="profile-sub truncate">{community?.user ? `@${community.user.username}` : 'Local profile'}</div>
        </div>
      </button>
    </aside>
  );
}

/** Live list of what Underune is doing right now. */
function ActivityPanel() {
  // Select stable store values; derive filtered lists with useMemo (Zustand
  // re-renders whenever a selector returns a *new* array, which would loop).
  const tasks = useApp((s) => s.tasks);
  const allRunning = useApp((s) => s.running);
  const allDownloads = useApp((s) => s.downloads);
  const running = useMemo(() => allRunning.filter((p) => p.state === 'running'), [allRunning]);
  const downloads = useMemo(() => allDownloads.filter((d) => d.state === 'downloading' || d.state === 'verifying'), [allDownloads]);
  const navigate = useApp((s) => s.navigate);
  const visibleTasks = tasks.slice(-3);
  const updates = useApp((s) => s.updates);
  const updateItem = updates && (updates.state === 'downloading' || updates.state === 'downloaded' || updates.state === 'installing') ? updates : null;
  const nothing = visibleTasks.length === 0 && running.length === 0 && downloads.length === 0 && !updateItem;
  return (
    <section className="activity" aria-label="Activity">
      <div className="activity-head">
        <Activity size={13} /> Activity
      </div>
      {nothing && <div className="activity-empty">Nothing running right now.</div>}
      {updateItem && (
        <div className="activity-item" data-testid="update-activity">
          <div className="activity-title">
            <ArrowUpCircle size={13} />
            <span className="truncate grow">{updateItem.downgrade ? 'Installing' : 'Update'} {updateItem.version}</span>
          </div>
          {updateItem.state === 'downloading' && <Progress value={(updateItem.percent ?? 0) / 100} active />}
          {updateItem.state === 'downloaded' && !updateItem.downgrade ? (
            <Button size="sm" variant="primary" style={{ marginTop: 6, width: '100%' }} onClick={() => act(() => api('updates.install'))}>Restart to update</Button>
          ) : (
            <div className="activity-detail">{updateItem.state === 'downloading' ? `Downloading… ${updateItem.percent ?? 0}%` : 'Restarting…'}</div>
          )}
        </div>
      )}
      {running.map((p) => (
        <div className="activity-item" key={p.runId}>
          <div className="activity-title">
            <span className="live-dot" />
            <span className="truncate grow">{p.instanceName}</span>
            <Button size="sm" variant="ghost" iconOnly aria-label="Stop game" icon={<Square size={13} />} onClick={() => act(() => api('launch.stop', p.runId), 'Game stopped')} />
          </div>
          <div className="activity-detail">
            {p.gameId === 'undertale' ? 'Undertale' : 'Deltarune'}
            {p.chapter ? ` · Chapter ${p.chapter}` : ''} · playing
          </div>
        </div>
      ))}
      {downloads.map((d) => (
        <div className="activity-item" key={d.id} onClick={() => navigate('downloads')} style={{ cursor: 'pointer' }}>
          <div className="activity-title">
            <Download size={13} />
            <span className="truncate">{d.label}</span>
          </div>
          <Progress value={d.totalBytes ? d.receivedBytes / d.totalBytes : null} active />
          <div className="activity-detail">
            {d.state === 'verifying' ? 'Verifying checksum…' : `${formatBytes(d.receivedBytes)} · ${formatSpeed(d.speedBps)}`}
          </div>
        </div>
      ))}
      {visibleTasks.map((t) => (
        <div className="activity-item" key={t.taskId}>
          <div className="activity-title">
            {!t.done && <span className="spinner" style={{ width: 12, height: 12 }} />}
            <span className="truncate">{t.label}</span>
          </div>
          {!t.done && <Progress value={t.progress} active />}
          <div className="activity-detail truncate" style={{ color: t.error ? 'var(--c-danger)' : undefined }}>
            {t.error ? `Failed: ${t.error}` : t.done ? `Done${t.detail ? ` · ${t.detail}` : ''}` : t.detail}
          </div>
        </div>
      ))}
    </section>
  );
}
/* Made by Crumbs + 21kid */
