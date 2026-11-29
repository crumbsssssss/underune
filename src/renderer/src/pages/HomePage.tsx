/**
 * Home: welcome banner, the two game cards and dashboard panels.
 * Every number on this page comes from real application state.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { BookOpen, Clock, Download, Gift, Layers, Play, Puzzle, Settings2, Sparkles } from 'lucide-react';
import { formatRelative } from '@shared/format';
import type { GameState, RecentLaunch } from '@shared/types';
import { api } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, EmptyState, StatusBadge } from '../components/ui';
import { ChapterModal, GameArt, GameLogo, LaunchButton, TargetSelect, chapterFor, chapterLabel, useLaunchTarget } from '../components/GameControls';

export function HomePage({ extraPanels }: { extraPanels?: ReactNode }) {
  const info = useApp((s) => s.info);
  const settings = useApp((s) => s.settings);
  const games = useApp((s) => s.games);
  const instances = useApp((s) => s.instances);
  const running = useApp((s) => s.running);
  const [recent, setRecent] = useState<RecentLaunch[] | null>(null);

  useEffect(() => {
    void api('launch.recent', 8).then(setRecent).catch(() => setRecent([]));
  }, [running.length]);

  const undertale = games.find((g) => g.definition.id === 'undertale');
  const full = games.find((g) => g.definition.id === 'deltarune');
  const demo = games.find((g) => g.definition.id === 'deltarune-demo');
  // Deltarune slot: the full game when installed, otherwise the demo when installed, otherwise the (locked) full game.
  const deltaruneSlot = full && !full.locked ? full : demo && !demo.locked ? demo : full;
  const ready = games.filter((g) => !g.locked).length;
  const modCount = games.reduce((n, g) => n + g.installedModCount, 0);
  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="page">
      <section className="welcome">
        <div style={{ zIndex: 1 }}>
          <div className="row" style={{ gap: 8, marginBottom: 10 }}>
            <Badge tone="solid" icon={<Sparkles size={12} />}>Underune v{info?.version ?? '—'}</Badge>
            {games.some((g) => g.installation.status === 'scanning') && <Badge tone="info">Scanning Steam…</Badge>}
          </div>
          <h1>
            {greeting}, <span className="gradient-text">{settings?.general.profileName ?? 'Player'}</span>
          </h1>
          <p className="sub">Pick a game, choose your instance and chapter, and jump right in.</p>
        </div>
        <div className="welcome-stats">
          <div className="mini-stat"><div className="n">{ready}</div><div className="l">Games ready</div></div>
          <div className="mini-stat"><div className="n">{instances.length}</div><div className="l">Instances</div></div>
          <div className="mini-stat"><div className="n">{modCount}</div><div className="l">Mods installed</div></div>
        </div>
      </section>

      <div className="game-grid">
        {undertale && <GameCard game={undertale} />}
        {deltaruneSlot && <GameCard game={deltaruneSlot} demoFallback={deltaruneSlot.definition.id === 'deltarune' && deltaruneSlot.locked ? demo : undefined} />}
      </div>

      <div className="section-title"><h2>Your activity</h2></div>
      <div className="dash-grid">
        <div className="card">
          <div className="card-head"><div className="icon-tile"><Clock size={16} /></div><h3>Recently played</h3></div>
          {recent === null && <div className="skeleton" style={{ height: 120 }} />}
          {recent && recent.length === 0 && <EmptyState icon={<Play size={22} />} title="Nothing played yet">Launch a game from the cards above and it will show up here.</EmptyState>}
          {recent?.slice(0, 5).map((r) => (
            <div className="list-row" key={r.id}>
              <div className="thumb"><Play size={16} /></div>
              <div className="grow">
                <div className="truncate" style={{ fontWeight: 600 }}>{r.instanceName}</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {r.gameId === 'undertale' ? 'Undertale' : r.gameId === 'deltarune-demo' ? 'Deltarune Demo' : 'Deltarune'}
                  {r.chapter ? ` · Chapter ${r.chapter}` : ''} · {formatRelative(r.launchedAt)}
                </div>
              </div>
              {r.exitedAt === null && <Badge tone="ok">Playing</Badge>}
            </div>
          ))}
        </div>
        {extraPanels}
        <UpdatesPanel />
      </div>
    </div>
  );
}

function GameCard({ game, demoFallback }: { game: GameState; demoFallback?: GameState }) {
  const navigate = useApp((s) => s.navigate);
  const { targetId, instances, setTarget } = useLaunchTarget(game);
  const [chapterOpen, setChapterOpen] = useState(false);
  const isDemo = game.definition.edition === 'demo';
  const v = game.installation.version;
  const chapter = chapterFor(game, targetId, instances);
  const instanceMods = targetId === 'vanilla' ? 0 : instances.find((i) => i.id === targetId)?.modCount ?? 0;

  return (
    <article className={`game-card ${game.locked ? 'locked' : ''}`} data-testid={`game-card-${game.definition.id}`}>
      <GameArt game={game} />
      <div className="shade" />
      <div className="game-card-top">
        <StatusBadge status={game.installation.status} />
        {isDemo && <Badge tone="solid">DEMO</Badge>}
        {v.displayVersion && <Badge tone="neutral">v{v.displayVersion}</Badge>}
        {v.steamBuildId && <Badge tone="neutral">Build {v.steamBuildId}</Badge>}
        <div className="spacer" />
        <Button variant="ghost" size="sm" iconOnly aria-label="Game settings" icon={<Settings2 size={17} />} onClick={() => navigate('games', { game: game.definition.id })} style={{ color: 'white' }} />
      </div>
      <div className="game-card-body">
        <GameLogo game={game} />
        {game.locked ? (
          <div className="lock-panel">
            <div className="grow">
              <div style={{ fontWeight: 650, color: 'white', marginBottom: 3 }}>{game.installation.status === 'not-installed' ? 'Not installed' : 'Needs attention'}</div>
              {game.installation.problems[0] ?? game.definition.missingMessage}
              <div className="row wrap" style={{ marginTop: 10 }}>
                <Button size="sm" onClick={() => act(() => api('games.browseForGame', game.definition.id))}>Locate manually</Button>
                <Button size="sm" onClick={() => act(() => api('games.openSteam', game.definition.id, 'store'))}>Steam store page</Button>
                {demoFallback && (
                  <Button size="sm" variant="white" icon={<Gift size={14} />} onClick={() => act(() => api('games.openSteam', 'deltarune-demo', 'install'), 'Opening Steam to install the free demo')}>
                    Get the free demo
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="game-meta">
            <div className="stat"><span className="label">Instance</span><span className="value">{targetId === 'vanilla' ? 'Vanilla' : instances.find((i) => i.id === targetId)?.name}</span></div>
            {game.definition.hasChapters && <div className="stat"><span className="label">Chapter</span><span className="value">{chapterLabel(game, chapter)}</span></div>}
            <div className="stat"><span className="label">Mods</span><span className="value">{instanceMods} in this instance · {game.installedModCount} total</span></div>
          </div>
        )}
        <div className="game-actions">
          <LaunchButton game={game} targetId={targetId} />
          <TargetSelect game={game} targetId={targetId} instances={instances} onChange={setTarget} />
          {game.definition.hasChapters && (
            <Button size="lg" disabled={game.locked} icon={<BookOpen size={17} />} onClick={() => setChapterOpen(true)} data-testid={`select-chapter-${game.definition.id}`}>
              Select Chapter
            </Button>
          )}
        </div>
      </div>
      {chapterOpen && <ChapterModal game={game} targetId={targetId} onClose={() => setChapterOpen(false)} />}
    </article>
  );
}

/** Release notes of this Underune build (shipped with the app, not fetched). */
function UpdatesPanel() {
  const info = useApp((s) => s.info);
  const navigate = useApp((s) => s.navigate);
  const items = [
    { icon: <Layers size={15} />, text: 'Independent instances with separate saves for both games' },
    { icon: <BookOpen size={15} />, text: 'Direct Deltarune chapter launching, verified against the real game' },
    { icon: <Puzzle size={15} />, text: 'One-click mods from GameBanana, Game Jolt and the community' },
    { icon: <Download size={15} />, text: 'Download manager with resume and checksum verification' }
  ];
  return (
    <div className="card">
      <div className="card-head"><div className="icon-tile"><Sparkles size={16} /></div><h3>What's new in v{info?.version}</h3></div>
      {items.map((it, i) => (
        <div className="list-row" key={i}>
          <div className="thumb" style={{ width: 34, height: 34 }}>{it.icon}</div>
          <div className="grow" style={{ fontSize: 13 }}>{it.text}</div>
        </div>
      ))}
      <Button size="sm" variant="ghost" style={{ marginTop: 8 }} onClick={() => navigate('about')}>Release notes</Button>
    </div>
  );
}
/* Made by Crumbs + 21kid */
