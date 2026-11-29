/**
 * Creator Profiles: find creators on the community server and view their
 * published mods and modpacks. Only genuine data is shown (no follower
 * counts; "verified" only when a moderator verified the creator).
 */
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpDown, BadgeCheck, Boxes, ExternalLink, Flag, Search, Users } from 'lucide-react';
import { formatDate } from '@shared/format';
import type { CommunityUser, ModpackListing, RemoteMod } from '@shared/types';
import { api, errorText } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, EmptyState, Field, Modal, Notice, Spinner } from '../components/ui';
import { ModCard } from './ModsPage';
import { ConnectPanel } from './CommunityPage';

export function CreatorsPage() {
  const route = useApp((s) => s.route);
  const status = useApp((s) => s.community);
  const [username, setUsername] = useState<string | null>(route.params.username ?? null);
  useEffect(() => setUsername(route.params.username ?? null), [route.params.username]);
  if (!status?.configured) {
    return (
      <div className="page">
        <EmptyState icon={<Users size={24} />} title="Creator profiles live on a community server">Connect to an Underune community server to see creators and their work.</EmptyState>
        <div style={{ marginTop: 18 }}><ConnectPanel /></div>
      </div>
    );
  }
  return <div className="page">{username ? <Profile username={username} onBack={() => setUsername(null)} /> : <Directory onOpen={setUsername} />}</div>;
}

function Directory({ onOpen }: { onOpen: (u: string) => void }) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'popular' | 'new' | 'name'>('popular');
  const [list, setList] = useState<CommunityUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true; // ignore the reply if the search changed meanwhile
    setList(null);
    api('community.creators', { search: query, sort })
      .then((l) => current && setList(l))
      .catch((e) => {
        if (!current) return;
        setError(errorText(e).title);
        setList([]);
      });
    return () => {
      current = false;
    };
  }, [query, sort]);
  return (
    <>
      <div className="toolbar">
        <form className="topbar-search" style={{ margin: 0, width: 320 }} onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); }}>
          <Search size={16} />
          <input placeholder="Search creators…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </form>
        <div className="row" style={{ gap: 6 }}>
          <ArrowUpDown size={15} className="muted" />
          <select className="select" style={{ width: 170 }} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort creators">
            <option value="popular">Most downloaded</option>
            <option value="new">Newest</option>
            <option value="name">Name (A–Z)</option>
          </select>
        </div>
      </div>
      {error && <Notice tone="bad" title={error}>Try again in a moment.</Notice>}
      {list === null ? <Spinner /> : list.length === 0 ? <EmptyState icon={<Users size={24} />} title="No creators found" /> : (
        <div className="instance-grid">
          {list.map((u) => (
            <div key={u.id} className="card hoverable" onClick={() => onOpen(u.username)}>
              <div className="inst-top">
                {u.avatarUrl ? <img src={u.avatarUrl} alt="" className="inst-icon" style={{ objectFit: 'cover' }} /> : <div className="inst-icon">{u.displayName.slice(0, 1).toUpperCase()}</div>}
                <div className="grow">
                  <div className="row" style={{ gap: 6 }}><span className="inst-name truncate">{u.displayName}</span>{u.verified && <BadgeCheck size={16} className="accent-icon" aria-label="Verified creator" />}</div>
                  <div className="muted" style={{ fontSize: 12.5 }}>@{u.username} · joined {formatDate(u.createdAt)}</div>
                </div>
              </div>
              <div className="inst-stats" style={{ marginTop: 14 }}>
                <div className="stat"><span className="label">Mods</span><span className="value">{u.modCount}</span></div>
                <div className="stat"><span className="label">Modpacks</span><span className="value">{u.modpackCount}</span></div>
                <div className="stat"><span className="label">Role</span><span className="value">{u.role}</span></div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Profile({ username, onBack }: { username: string; onBack: () => void }) {
  const navigate = useApp((s) => s.navigate);
  const me = useApp((s) => s.community?.user);
  const [data, setData] = useState<{ user: CommunityUser; mods: RemoteMod[]; modpacks: ModpackListing[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  useEffect(() => {
    api('community.creator', username).then(setData).catch((e) => setError(errorText(e).title));
  }, [username]);
  if (error) return <Notice tone="bad" title={error}>This creator could not be loaded.</Notice>;
  if (!data) return <Spinner />;
  const u = data.user;
  return (
    <>
      <Button variant="ghost" icon={<ArrowLeft size={15} />} onClick={onBack}>All creators</Button>
      <section className="welcome" style={{ marginTop: 12 }}>
        {u.avatarUrl ? <img src={u.avatarUrl} alt="" style={{ width: 92, height: 92, borderRadius: 26, objectFit: 'cover', zIndex: 1 }} /> : <div className="inst-icon" style={{ width: 92, height: 92, fontSize: 38, zIndex: 1 }}>{u.displayName.slice(0, 1)}</div>}
        <div style={{ zIndex: 1 }}>
          <div className="row" style={{ gap: 10 }}><h1>{u.displayName}</h1>{u.verified && <Badge tone="solid" icon={<BadgeCheck size={13} />}>Verified creator</Badge>}{u.role !== 'user' && <Badge tone="neutral">{u.role}</Badge>}</div>
          <p className="sub">@{u.username} · joined {formatDate(u.createdAt)}</p>
          {u.bio && <p className="sub selectable" style={{ maxWidth: 640 }}>{u.bio}</p>}
          <div className="row wrap" style={{ marginTop: 10 }}>
            {u.links.map((l) => <Button key={l.url} size="sm" icon={<ExternalLink size={13} />} onClick={() => act(() => api('app.openExternal', l.url))}>{l.label}</Button>)}
            {me && me.username !== u.username && <Button size="sm" variant="ghost" icon={<Flag size={13} />} onClick={() => setReporting(true)}>Report</Button>}
          </div>
        </div>
        <div className="welcome-stats">
          <div className="mini-stat"><div className="n">{u.modCount}</div><div className="l">Mods</div></div>
          <div className="mini-stat"><div className="n">{u.modpackCount}</div><div className="l">Modpacks</div></div>
        </div>
      </section>
      <div className="section-title"><h2>Mods</h2></div>
      {data.mods.length === 0 ? <div className="muted">No published mods yet.</div> : (
        <div className="mod-grid">{data.mods.map((m) => <ModCard key={m.id} mod={m} onOpen={() => navigate('mods', { source: 'underune', search: m.name, game: m.gameId })} />)}</div>
      )}
      <div className="section-title"><h2>Modpacks</h2></div>
      {data.modpacks.length === 0 ? <div className="muted">No published modpacks yet.</div> : (
        <div className="col" style={{ gap: 8 }}>{data.modpacks.map((p) => <div key={p.id} className="file-row"><Boxes size={18} /><strong className="grow">{p.name}</strong><Badge tone="neutral">v{p.version}</Badge><Badge tone="neutral">{p.modCount} mods</Badge></div>)}</div>
      )}
      {reporting && <ReportModal target={{ targetType: 'creator', targetId: u.username, name: u.displayName }} onClose={() => setReporting(false)} />}
    </>
  );
}

export function ReportModal({ target, onClose }: { target: { targetType: 'mod' | 'modpack' | 'creator'; targetId: string; name: string }; onClose: () => void }) {
  const [reason, setReason] = useState('Inappropriate content');
  const [details, setDetails] = useState('');
  return (
    <Modal title={`Report "${target.name}"`} subtitle="Moderators review every report." icon={<Flag size={18} />} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" onClick={async () => { if ((await act(() => api('community.report', { targetType: target.targetType, targetId: target.targetId, reason, details }), 'Report sent')) !== undefined) onClose(); }}>Send report</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <Field label="Reason">
          <select className="select" value={reason} onChange={(e) => setReason(e.target.value)}>
            {['Inappropriate content', 'Malware or suspicious files', 'Stolen or uncredited work', 'Contains game files', 'Impersonation', 'Spam', 'Other'].map((r) => <option key={r}>{r}</option>)}
          </select>
        </Field>
        <Field label="Details (optional)"><textarea className="textarea" value={details} maxLength={2000} onChange={(e) => setDetails(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
/* Made by Crumbs + 21kid */
