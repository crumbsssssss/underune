/**
 * Community hub: connect to a server, sign in, see announcements, activity,
 * creators and guidelines; moderators get the review queue and reports.
 */
import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Check, Flag, Globe, LogIn, LogOut, Megaphone, Server, ShieldCheck, Sparkles, UserPlus, Users, X } from 'lucide-react';
import { GAMES } from '@shared/games';
import { formatDate, formatRelative } from '@shared/format';
import type { CommunityFeed, CommunityUser, ModerationItem, ReportItem } from '@shared/types';
import { api, errorText } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, EmptyState, Field, Modal, Notice, Segmented, Spinner } from '../components/ui';

export function CommunityPage() {
  const status = useApp((s) => s.community);
  const [tab, setTab] = useState<'hub' | 'moderation'>('hub');
  useEffect(() => {
    void api('community.status').then((community) => useApp.setState({ community })).catch(() => undefined);
  }, []);
  if (!status) return <div className="page"><Spinner /></div>;
  if (!status.configured) return <div className="page"><ConnectPanel /></div>;
  if (!status.reachable) {
    return (
      <div className="page">
        <Notice tone="bad" title="The community server cannot be reached">{status.error ?? 'Check your connection or the server address.'}</Notice>
        <div style={{ marginTop: 18 }}><ConnectPanel /></div>
      </div>
    );
  }
  const staff = status.user?.role === 'moderator' || status.user?.role === 'admin';
  return (
    <div className="page">
      <div className="toolbar">
        <Badge tone="ok" icon={<Server size={12} />}>{status.serverName}</Badge>
        <span className="muted mono" style={{ fontSize: 12 }}>{status.serverUrl}</span>
        <div className="spacer" />
        {staff && <Segmented value={tab} onChange={setTab} options={[{ value: 'hub', label: 'Community' }, { value: 'moderation', label: 'Moderation', icon: <ShieldCheck size={14} /> }]} />}
        {status.user ? <AccountChip user={status.user} /> : null}
      </div>
      {!status.user && <div style={{ marginBottom: 20 }}><AuthPanel /></div>}
      {tab === 'moderation' && staff ? <ModerationPanel /> : <Hub />}
    </div>
  );
}

export function ConnectPanel() {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <div className="card-head"><div className="icon-tile"><Globe size={16} /></div><h3>Connect to an Underune community server</h3></div>
      <p className="muted" style={{ marginBottom: 14 }}>
        The community (publishing, creator profiles, moderation and community modpacks) runs on an Underune community server. Anyone can host one: it is
        included with Underune in the <span className="mono">server</span> folder and documented in the Obsidian vault. Browsing GameBanana and Game Jolt mods works without it.
      </p>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="grow"><Field label="Server address" help="Use https:// for public servers. http:// is allowed only for a server on this PC (localhost)."><input className="input" placeholder="https://community.example.org" value={url} onChange={(e) => setUrl(e.target.value)} data-testid="server-url" /></Field></div>
        <Button variant="primary" busy={busy} disabled={!url.trim()} onClick={async () => { setBusy(true); await act(() => api('community.setServer', url.trim()), 'Connected'); setBusy(false); }}>Connect</Button>
      </div>
    </div>
  );
}

function AuthPanel() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    await act(() => (mode === 'login' ? api('community.login', { username, password }) : api('community.register', { username, password, displayName: displayName || username })), mode === 'login' ? 'Signed in' : 'Account created');
    setBusy(false);
  };
  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <div className="row between" style={{ marginBottom: 14 }}>
        <div className="card-head" style={{ margin: 0 }}><div className="icon-tile">{mode === 'login' ? <LogIn size={16} /> : <UserPlus size={16} />}</div><h3>{mode === 'login' ? 'Sign in to publish and take part' : 'Create a creator account'}</h3></div>
        <Segmented value={mode} onChange={setMode} options={[{ value: 'login', label: 'Sign in' }, { value: 'register', label: 'Register' }]} />
      </div>
      <form className="col" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="row" style={{ gap: 12 }}>
          <div className="grow"><Field label="Username"><input className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></Field></div>
          {mode === 'register' && <div className="grow"><Field label="Display name"><input className="input" value={displayName} maxLength={40} onChange={(e) => setDisplayName(e.target.value)} /></Field></div>}
        </div>
        <Field label="Password" help={mode === 'register' ? 'At least 10 characters with a letter and a number. Stored only as a secure hash on the server.' : undefined}>
          <input className="input" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <div><Button variant="primary" type="submit" busy={busy} disabled={!username || !password}>{mode === 'login' ? 'Sign in' : 'Create account'}</Button></div>
      </form>
    </div>
  );
}

function AccountChip({ user }: { user: CommunityUser }) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <button className="chip" onClick={() => setEditing(true)} title="Edit your profile">
        {user.avatarUrl ? <img src={user.avatarUrl} alt="" style={{ width: 20, height: 20, borderRadius: 6 }} /> : <Users size={14} />}
        {user.displayName}
        {user.verified && <BadgeCheck size={14} className="accent-icon" aria-label="Verified creator" />}
        <Badge tone="neutral">{user.role}</Badge>
      </button>
      <Button size="sm" variant="ghost" icon={<LogOut size={14} />} onClick={() => act(() => api('community.logout'), 'Signed out')}>Sign out</Button>
      {editing && <ProfileEditor user={user} onClose={() => setEditing(false)} />}
    </>
  );
}

function ProfileEditor({ user, onClose }: { user: CommunityUser; onClose: () => void }) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio);
  const [links, setLinks] = useState(user.links.map((l) => `${l.label} ${l.url}`).join('\n'));
  return (
    <Modal title="Your creator profile" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => {
      const parsed = links.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const parts = l.split(/\s+/); const url = parts.pop() ?? ''; return { label: parts.join(' '), url }; });
      if (await act(() => api('community.updateProfile', { displayName, bio, links: parsed }), 'Profile saved')) onClose();
    }}>Save</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <div className="row"><Button size="sm" onClick={() => act(() => api('community.uploadAvatar'), 'Profile picture updated')}>Change profile picture…</Button></div>
        <Field label="Display name"><input className="input" value={displayName} maxLength={40} onChange={(e) => setDisplayName(e.target.value)} /></Field>
        <Field label="About you"><textarea className="textarea" value={bio} maxLength={600} onChange={(e) => setBio(e.target.value)} /></Field>
        <Field label="Links (one per line: label https://…)"><textarea className="textarea" value={links} onChange={(e) => setLinks(e.target.value)} placeholder="YouTube https://youtube.com/@me" /></Field>
      </div>
    </Modal>
  );
}

function Hub() {
  const navigate = useApp((s) => s.navigate);
  const [feed, setFeed] = useState<CommunityFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api('community.feed').then(setFeed).catch((e) => setError(errorText(e).title));
  }, []);
  if (error) return <Notice tone="bad" title={error}>The community feed could not be loaded.</Notice>;
  if (!feed) return <div className="skeleton" style={{ height: 300 }} />;
  return (
    <div className="dash-grid">
      <div className="card span-2">
        <div className="card-head"><div className="icon-tile"><Megaphone size={16} /></div><h3>Announcements</h3></div>
        {feed.announcements.length === 0 ? <div className="muted">No announcements yet.</div> : feed.announcements.map((a) => (
          <div key={a.id} className="list-row" style={{ alignItems: 'flex-start' }}>
            <div className="thumb" style={{ width: 36, height: 36 }}><Megaphone size={15} /></div>
            <div className="grow"><strong>{a.title}</strong><div className="description" style={{ fontSize: 13 }}>{a.body}</div><div className="faint" style={{ fontSize: 11.5 }}>{a.author} · {formatDate(a.createdAt)}</div></div>
          </div>
        ))}
      </div>
      <div className="card">
        <div className="card-head"><div className="icon-tile"><Sparkles size={16} /></div><h3>Recent activity</h3></div>
        {feed.activity.length === 0 ? <div className="muted">Nothing has happened yet - be the first to publish a mod!</div> : feed.activity.slice(0, 10).map((a) => (
          <div key={a.id} className="list-row" style={{ cursor: 'pointer' }} onClick={() => a.targetType === 'creator' ? navigate('creators', { username: a.targetId }) : navigate(a.targetType === 'mod' ? 'mods' : 'modpacks', { source: 'underune' })}>
            <div className="grow"><strong className="truncate">{a.title}</strong><div className="muted" style={{ fontSize: 12 }}>{a.subtitle} · {formatRelative(a.at)}</div></div>
          </div>
        ))}
      </div>
      <CreatorList title="Featured creators" users={feed.featuredCreators} empty="Verified creators appear here." />
      <CreatorList title="Popular creators" users={feed.popularCreators} empty="Creators with downloaded mods appear here." />
      <CreatorList title="New creators" users={feed.newCreators} empty="No creators yet." />
      <div className="card span-2">
        <div className="card-head"><div className="icon-tile"><ShieldCheck size={16} /></div><h3>Community guidelines</h3></div>
        <div className="description">{feed.guidelines}</div>
      </div>
      <div className="card">
        <div className="card-head"><div className="icon-tile"><Users size={16} /></div><h3>Explore</h3></div>
        <div className="col">
          <Button onClick={() => navigate('mods', { source: 'underune' })}>Browse community mods</Button>
          <Button onClick={() => navigate('modpacks')}>Browse modpacks</Button>
          <Button onClick={() => navigate('publish')}>Publish your mod</Button>
        </div>
      </div>
    </div>
  );
}

function CreatorList({ title, users, empty }: { title: string; users: CommunityUser[]; empty: string }) {
  const navigate = useApp((s) => s.navigate);
  return (
    <div className="card">
      <div className="card-head"><div className="icon-tile"><Users size={16} /></div><h3>{title}</h3></div>
      {users.length === 0 ? <div className="muted">{empty}</div> : users.map((u) => (
        <div key={u.id} className="list-row" style={{ cursor: 'pointer' }} onClick={() => navigate('creators', { username: u.username })}>
          {u.avatarUrl ? <img className="thumb" src={u.avatarUrl} alt="" /> : <div className="thumb">{u.displayName.slice(0, 1)}</div>}
          <div className="grow">
            <div className="row" style={{ gap: 6 }}><strong className="truncate">{u.displayName}</strong>{u.verified && <BadgeCheck size={14} className="accent-icon" aria-label="Verified creator" />}</div>
            <div className="muted" style={{ fontSize: 12 }}>@{u.username} · {u.modCount} mod(s) · {u.modpackCount} modpack(s)</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ModerationPanel() {
  const [queue, setQueue] = useState<ModerationItem[] | null>(null);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [rejecting, setRejecting] = useState<ModerationItem | null>(null);
  const [announce, setAnnounce] = useState(false);
  const [verifyName, setVerifyName] = useState('');
  const load = useCallback(async () => {
    setQueue(await api('community.moderationQueue').catch(() => []));
    setReports(await api('community.reports').catch(() => []));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="col" style={{ gap: 22 }}>
      <div className="card">
        <div className="card-head"><div className="icon-tile"><ShieldCheck size={16} /></div><h3>Review queue</h3><span className="spacer" /><Button size="sm" icon={<Megaphone size={14} />} onClick={() => setAnnounce(true)}>Post announcement</Button></div>
        {queue === null ? <Spinner /> : queue.length === 0 ? <EmptyState icon={<Check size={22} />} title="Nothing to review">New mods, versions and modpacks appear here before anyone can download them.</EmptyState> : (
          <table className="table">
            <thead><tr><th>Item</th><th>Creator</th><th>Game</th><th>Checks</th><th /></tr></thead>
            <tbody>
              {queue.map((q) => (
                <tr key={q.id}>
                  <td><strong>{q.name}</strong> <Badge tone="neutral">{q.kind}</Badge>{q.version && <Badge tone="neutral">v{q.version}</Badge>}<div className="faint" style={{ fontSize: 11.5 }}>{formatRelative(q.submittedAt)}</div></td>
                  <td>{q.author}</td>
                  <td>{GAMES[q.gameId].title}</td>
                  <td className="muted" style={{ fontSize: 12 }}>{q.validation.join(' · ')}</td>
                  <td className="nowrap">
                    <Button size="sm" variant="primary" icon={<Check size={13} />} onClick={async () => { await act(() => api('community.moderate', { kind: q.kind, id: q.id, action: 'approve', reason: '' }), 'Approved'); await load(); }}>Approve</Button>{' '}
                    <Button size="sm" variant="danger" icon={<X size={13} />} onClick={() => setRejecting(q)}>Reject</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="card">
        <div className="card-head"><div className="icon-tile"><Flag size={16} /></div><h3>Reports</h3></div>
        {reports.length === 0 ? <div className="muted">No reports.</div> : (
          <table className="table">
            <thead><tr><th>Reported</th><th>Reason</th><th>By</th><th>Status</th><th /></tr></thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.targetName}</strong> <Badge tone="neutral">{r.targetType}</Badge></td>
                  <td>{r.reason}<div className="muted selectable" style={{ fontSize: 12 }}>{r.details}</div></td>
                  <td>{r.reporter}</td>
                  <td><Badge tone={r.status === 'open' ? 'warn' : 'ok'}>{r.status}</Badge></td>
                  <td>{r.status === 'open' && <Button size="sm" onClick={async () => { await act(() => api('community.resolveReport', r.id, 'Reviewed'), 'Report resolved'); await load(); }}>Resolve</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="card">
        <div className="card-head"><div className="icon-tile"><BadgeCheck size={16} /></div><h3>Verify a creator</h3></div>
        <div className="row"><input className="input" style={{ maxWidth: 280 }} placeholder="username" value={verifyName} onChange={(e) => setVerifyName(e.target.value)} />
          <Button disabled={!verifyName} onClick={() => act(() => api('community.setVerified', verifyName, true), 'Creator verified')}>Verify</Button>
          <Button variant="ghost" disabled={!verifyName} onClick={() => act(() => api('community.setVerified', verifyName, false), 'Verification removed')}>Remove verification</Button></div>
        <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>Verification is only shown when a moderator has confirmed a creator's identity.</div>
      </div>
      {rejecting && <RejectModal item={rejecting} onClose={async () => { setRejecting(null); await load(); }} />}
      {announce && <AnnounceModal onClose={() => setAnnounce(false)} />}
    </div>
  );
}

function RejectModal({ item, onClose }: { item: ModerationItem; onClose: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title={`Reject "${item.name}"?`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 3} onClick={async () => { await act(() => api('community.moderate', { kind: item.kind, id: item.id, action: 'reject', reason }), 'Rejected'); onClose(); }}>Reject</Button></>}>
      <Field label="Reason (shown to the creator)"><textarea className="textarea" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}

function AnnounceModal({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  return (
    <Modal title="Post an announcement" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={title.length < 3 || body.length < 3} onClick={async () => { if (await act(() => api('community.postAnnouncement', { title, body }), 'Announcement posted')) onClose(); }}>Post</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <Field label="Title"><input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Text"><textarea className="textarea" value={body} maxLength={5000} onChange={(e) => setBody(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
/* Made by Crumbs + 21kid */
