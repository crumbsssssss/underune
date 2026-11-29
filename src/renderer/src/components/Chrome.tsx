/**
 * Window chrome around the pages: top bar (title, search, notifications),
 * toast stack and the credit footer.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, CircleAlert, CircleCheck, Heart, Info, Search, Sparkles, TriangleAlert, X } from 'lucide-react';
import { formatRelative } from '@shared/format';
import { api } from '../api';
import { act, useApp } from '../store';
import { Button } from './ui';

const TITLES: Record<string, { title: string; crumb: string }> = {
  home: { title: 'Home', crumb: 'Your launcher at a glance' },
  games: { title: 'Games', crumb: 'Installations, chapters and verification' },
  mods: { title: 'Mods', crumb: 'Browse GameBanana, Game Jolt and the Underune community' },
  modpacks: { title: 'Modpacks', crumb: 'Install many mods together' },
  'my-mods': { title: 'My Mods', crumb: 'Everything installed in your instances' },
  instances: { title: 'Instances', crumb: 'Independent game environments' },
  downloads: { title: 'Downloads', crumb: 'Queue, progress and history' },
  community: { title: 'Community', crumb: 'Creators, activity and announcements' },
  publish: { title: 'Publish', crumb: 'Share your mods and modpacks' },
  creators: { title: 'Creator Profiles', crumb: 'People who make the mods' },
  settings: { title: 'Settings', crumb: 'Make Underune yours' },
  about: { title: 'About Underune', crumb: 'Version, credits and licenses' }
};

export function TopBar() {
  const route = useApp((s) => s.route);
  const history = useApp((s) => s.history);
  const back = useApp((s) => s.back);
  const navigate = useApp((s) => s.navigate);
  const [search, setSearch] = useState('');
  const t = TITLES[route.page] ?? TITLES.home;
  return (
    <header className="topbar">
      {history.length > 0 && route.page !== 'home' && (
        <Button variant="ghost" iconOnly size="sm" aria-label="Back" icon={<ArrowLeft size={17} />} onClick={back} />
      )}
      <div className="page-heading">
        <h1>{t.title}</h1>
        <div className="crumb">{t.crumb}</div>
      </div>
      <form
        className="topbar-search"
        onSubmit={(e) => {
          e.preventDefault();
          if (search.trim()) navigate('mods', { search: search.trim() });
        }}
      >
        <Search size={16} />
        <input placeholder="Search mods…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search mods" />
      </form>
      <Notifications />
    </header>
  );
}

function Notifications() {
  const list = useApp((s) => s.notifications);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = list.filter((n) => !n.read).length;
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const markAll = async () => {
    await act(() => api('notifications.markRead', 'all'));
    useApp.setState((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
  };
  return (
    <div className="menu-anchor" ref={ref}>
      <Button variant="ghost" iconOnly aria-label="Notifications" icon={<Bell size={19} />} onClick={() => setOpen((o) => !o)} />
      {unread > 0 && <span className="bell-dot" />}
      {open && (
        <div className="popover">
          <div className="row between" style={{ padding: '6px 8px 10px' }}>
            <strong>Notifications</strong>
            <div className="row">
              <Button size="sm" variant="ghost" onClick={markAll} disabled={unread === 0}>Mark all read</Button>
              <Button size="sm" variant="ghost" onClick={async () => { await act(() => api('notifications.clear')); useApp.setState({ notifications: [] }); }} disabled={list.length === 0}>Clear</Button>
            </div>
          </div>
          {list.length === 0 && <div className="muted" style={{ padding: '18px 10px', textAlign: 'center' }}>You're all caught up.</div>}
          {list.slice(0, 40).map((n) => {
            const Icon = n.level === 'error' ? CircleAlert : n.level === 'warning' ? TriangleAlert : n.level === 'success' ? CircleCheck : Info;
            return (
              <div key={n.id} className={`notif ${n.read ? '' : 'unread'}`}>
                <Icon size={17} style={{ flexShrink: 0, marginTop: 2, color: n.level === 'error' ? 'var(--c-danger)' : n.level === 'warning' ? 'var(--c-warning)' : n.level === 'success' ? 'var(--c-success)' : 'var(--c-primary-light)' }} />
                <div className="grow">
                  <div className="notif-title">{n.title}</div>
                  <div className="notif-msg selectable">{n.message}</div>
                  <div className="faint" style={{ fontSize: 11, marginTop: 3 }}>{formatRelative(n.createdAt)}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => {
        const Icon = t.kind === 'error' ? CircleAlert : t.kind === 'warning' ? TriangleAlert : t.kind === 'success' ? CircleCheck : Sparkles;
        return (
          <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
            <Icon className="lead" size={19} style={{ flexShrink: 0 }} />
            <div className="grow">
              <div className="toast-title">{t.title}</div>
              {t.hint && <div className="toast-hint">{t.hint}</div>}
            </div>
            <Button size="sm" variant="ghost" iconOnly aria-label="Dismiss" icon={<X size={14} />} onClick={() => dismiss(t.id)} />
          </div>
        );
      })}
    </div>
  );
}

/** "Made By Crumbs And 21kid" - pink-to-white gradient, 25% transparent. */
export function CreditFooter() {
  return (
    <footer className="credit-footer" data-testid="credit-footer">
      <Heart size={12} fill="currentColor" />
      <span>Made By Crumbs And 21kid</span>
      <Heart size={12} fill="currentColor" />
    </footer>
  );
}
/* Made by Crumbs + 21kid */
