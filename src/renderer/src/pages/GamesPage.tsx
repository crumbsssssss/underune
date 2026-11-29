/**
 * Games: one detail view per game (Undertale, Deltarune, Deltarune Demo)
 * with installation info, all installation actions, the chapter selector
 * and the Steam scan report.
 */
import { useEffect, useState } from 'react';
import { BookOpen, FileSearch, FolderOpen, Gift, HardDrive, Image, Lock, RefreshCw, ScanSearch, ShieldCheck, Undo2 } from 'lucide-react';
import { GAMES, type GameId } from '@shared/games';
import { formatDate, formatRelative } from '@shared/format';
import type { GameState, ScanReport } from '@shared/types';
import { api } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, EmptyState, Notice, Segmented, StatusBadge } from '../components/ui';
import { ChapterGrid, GameArt, GameLogo, LaunchButton, TargetSelect, chapterFor, useLaunchTarget } from '../components/GameControls';

export function GamesPage() {
  const route = useApp((s) => s.route);
  const games = useApp((s) => s.games);
  const settings = useApp((s) => s.settings);
  const [selected, setSelected] = useState<GameId>((route.params.game as GameId) || 'undertale');
  useEffect(() => {
    if (route.params.game) setSelected(route.params.game as GameId);
  }, [route.params.game]);
  const game = games.find((g) => g.definition.id === selected);
  const visible = games.filter((g) => g.definition.id !== 'deltarune-demo' || settings?.games.showDemo || !g.locked);

  return (
    <div className="page">
      <div className="toolbar">
        <Segmented
          value={selected}
          onChange={setSelected}
          options={visible.map((g) => ({
            value: g.definition.id,
            label: g.definition.title,
            icon: g.locked ? <Lock size={13} /> : undefined
          }))}
        />
        <div className="spacer" />
        <RescanButton />
      </div>
      {game && <GameDetail game={game} />}
      <ScanReportCard />
    </div>
  );
}

function RescanButton() {
  const scanning = useApp((s) => s.games.some((g) => g.installation.status === 'scanning'));
  return (
    <Button
      variant="primary"
      busy={scanning}
      icon={<ScanSearch size={16} />}
      data-testid="rescan-steam"
      onClick={async () => {
        const report = await act(() => api('games.rescanSteam'));
        if (report) {
          const ok = report.found.filter((f) => f.status === 'installed').length;
          useApp.getState().toast('success', `Steam scan finished in ${report.durationMs} ms`, `${ok} game(s) verified · ${report.libraries.length} library folder(s) checked${report.warnings.length ? ` · ${report.warnings.length} warning(s)` : ''}`);
        }
      }}
    >
      Rescan Steam
    </Button>
  );
}

function GameDetail({ game }: { game: GameState }) {
  const def = game.definition;
  const inst = game.installation;
  const { targetId, instances, setTarget } = useLaunchTarget(game);
  const navigate = useApp((s) => s.navigate);
  const [hashing, setHashing] = useState(false);
  const chapter = chapterFor(game, targetId, instances);
  const isDemo = def.edition === 'demo';
  const fullGame = useApp((s) => s.games.find((g) => g.definition.id === 'deltarune'));

  const setChapter = async (c: number | null) => {
    if (targetId === 'vanilla') await act(() => api('games.setVanillaChapter', def.id, c));
    else await act(() => api('instances.update', targetId, { selectedChapter: c }));
  };

  return (
    <>
      <section className={`game-hero ${game.locked ? 'locked' : ''}`} data-testid={`game-detail-${def.id}`}>
        <GameArt game={game} />
        <div className="shade" />
        <div className="game-hero-info">
          <div className="row wrap" style={{ gap: 8 }}>
            <StatusBadge status={inst.status} />
            {isDemo && <Badge tone="solid">DEMO</Badge>}
            {inst.source && <Badge tone="accent">{inst.source === 'steam' ? 'Detected through Steam' : 'Selected manually'}</Badge>}
            {game.artwork.origin === 'steam-cache' && <Badge tone="neutral" icon={<Image size={12} />}>Artwork from your Steam cache</Badge>}
          </div>
          <GameLogo game={game} />
          {game.locked ? (
            <p className="muted">{inst.problems[0] ?? def.missingMessage}</p>
          ) : (
            <div className="row wrap" style={{ gap: 10 }}>
              <LaunchButton game={game} targetId={targetId} />
              <TargetSelect game={game} targetId={targetId} instances={instances} onChange={setTarget} className="select game-actions-select" />
              <Button size="lg" onClick={() => navigate('instances', { game: def.id })}>Manage instances</Button>
            </div>
          )}
        </div>
      </section>

      {isDemo && fullGame && !fullGame.locked && (
        <div style={{ marginTop: 16 }}>
          <Notice tone="ok" title="The full game is installed">Deltarune (full game) is detected, so all chapters are available under the Deltarune tab. The demo stays separate with its own instances and mods.</Notice>
        </div>
      )}

      <div className="detail-grid">
        <div className="card">
          <div className="card-head"><div className="icon-tile"><HardDrive size={16} /></div><h3>Installation</h3></div>
          <dl className="kv selectable">
            <dt>Status</dt><dd><StatusBadge status={inst.status} /></dd>
            <dt>Game version</dt><dd>{inst.version.displayVersion ? `${inst.version.displayVersion} (read from the game's data)` : 'Not detectable'}</dd>
            <dt>Steam build</dt><dd>{inst.version.steamBuildId ?? '—'}</dd>
            <dt>Data built</dt><dd>{formatDate(inst.version.dataBuiltAt)}</dd>
            <dt>Location</dt><dd className="mono">{inst.path ?? '—'}</dd>
            <dt>Steam library</dt><dd className="mono">{inst.steamLibrary ?? '—'}</dd>
            <dt>Data fingerprint</dt>
            <dd className="mono">
              {inst.version.dataSha256 ? `SHA-256 ${inst.version.dataSha256.slice(0, 20)}…` : (
                <Button size="sm" busy={hashing} disabled={game.locked} onClick={async () => { setHashing(true); await act(() => api('games.computeDataHash', def.id), 'Fingerprint computed'); setHashing(false); }}>
                  Compute
                </Button>
              )}
            </dd>
            <dt>Verified</dt><dd>{inst.verifiedAt ? formatRelative(inst.verifiedAt) : 'Never'}</dd>
          </dl>
          {inst.problems.length > 0 && inst.status !== 'not-installed' && (
            <div className="col" style={{ marginTop: 14 }}>
              {inst.problems.map((p, i) => <Notice key={i} tone={inst.status === 'installed' ? 'warn' : 'bad'}>{p}</Notice>)}
            </div>
          )}
          <div className="divider" />
          <div className="row wrap">
            <Button icon={<ShieldCheck size={15} />} disabled={!inst.path} onClick={() => act(() => api('games.verify', def.id), 'Installation verified')}>Verify installation</Button>
            <Button icon={<FolderOpen size={15} />} disabled={!inst.path} onClick={() => act(() => api('games.openFolder', def.id))}>Open game folder</Button>
            <Button icon={<FileSearch size={15} />} onClick={() => act(() => api('games.browseForGame', def.id))} data-testid={`browse-${def.id}`}>Change location…</Button>
            {inst.source === 'manual' && <Button icon={<Undo2 size={15} />} onClick={() => act(() => api('games.clearManualPath', def.id), 'Using Steam detection again')}>Use Steam detection</Button>}
            <Button icon={<Image size={15} />} onClick={() => act(() => api('games.chooseArtwork', def.id))}>Custom artwork…</Button>
            {game.artwork.origin === 'custom' && <Button variant="ghost" onClick={() => act(() => api('games.clearArtwork', def.id))}>Reset artwork</Button>}
          </div>
        </div>

        <div className="col" style={{ gap: 22 }}>
          {game.locked && (
            <div className="card">
              <div className="card-head"><div className="icon-tile"><Lock size={16} /></div><h3>{isDemo ? 'Get the official demo' : `${def.title} is locked`}</h3></div>
              <p className="muted" style={{ marginBottom: 14 }}>{def.missingMessage}</p>
              <div className="row wrap">
                <Button variant="primary" icon={<Gift size={15} />} onClick={() => act(() => api('games.openSteam', def.id, 'install'), 'Opening Steam…')}>
                  {isDemo ? 'Install free demo via Steam' : 'Install via Steam'}
                </Button>
                <Button onClick={() => act(() => api('games.openSteam', def.id, 'store'))}>Steam store page</Button>
                <Button onClick={() => act(() => api('games.browseForGame', def.id))}>Locate manually…</Button>
              </div>
              {def.id === 'deltarune' && (
                <div style={{ marginTop: 14 }}>
                  <Notice tone="info" title="No full game? Try the demo">
                    The free official Deltarune Demo has its own tab, instances and mods. It never replaces or mixes with the full game.
                  </Notice>
                </div>
              )}
            </div>
          )}
          <div className="card">
            <div className="card-head"><div className="icon-tile"><RefreshCw size={16} /></div><h3>How Underune uses this game</h3></div>
            <div className="col" style={{ fontSize: 13, color: 'var(--c-text-2)' }}>
              <div>• <strong>Vanilla</strong> starts your original installation untouched, with your normal saves.</div>
              <div>• <strong>Instances</strong> are private copies, so mods never change the original game.</div>
              {def.needsSteamAppIdFile && <div>• Undertale instances need Steam running: Steam confirms you own the game when it starts.</div>}
              {def.saveIsolation === 'environment' && <div>• Instances with separate saves keep their progress apart and can run at the same time.</div>}
              {def.saveIsolation === 'swap' && <div>• Undertale always saves to one folder, so separate saves are swapped in while an instance runs (one at a time).</div>}
            </div>
          </div>
        </div>
      </div>

      {def.hasChapters && (
        <>
          <div className="section-title">
            <h2>Chapter selection</h2>
            <span className="muted">for {targetId === 'vanilla' ? 'Vanilla' : instances.find((i) => i.id === targetId)?.name} · {inst.chapters.length} chapter(s) found in your installed game</span>
          </div>
          {game.locked ? (
            <EmptyState icon={<BookOpen size={22} />} title="Chapters appear once the game is installed">
              Underune reads the available chapters directly from your installed {def.title} files.
            </EmptyState>
          ) : (
            <ChapterGrid game={game} selected={chapter} onSelect={setChapter} />
          )}
        </>
      )}
    </>
  );
}

function ScanReportCard() {
  const games = useApp((s) => s.games);
  const [report, setReport] = useState<ScanReport | null>(null);
  useEffect(() => {
    void api('games.lastScan').then(setReport).catch(() => setReport(null));
  }, [games]);
  return (
    <>
      <div className="section-title"><h2>Steam detection</h2><span className="muted">{report ? `last scan ${formatRelative(report.scannedAt)} · ${report.durationMs} ms` : 'not scanned yet'}</span></div>
      <div className="card">
        {!report ? (
          <EmptyState icon={<ScanSearch size={22} />} title="No scan yet">Press "Rescan Steam" to look for Undertale and Deltarune in every Steam library.</EmptyState>
        ) : (
          <>
            <dl className="kv selectable" style={{ marginBottom: 14 }}>
              <dt>Steam folder</dt><dd className="mono">{report.steamRoot ?? 'Not found'}</dd>
              <dt>Found via</dt><dd>{report.steamRootSource ?? '—'}</dd>
            </dl>
            <table className="table">
              <thead><tr><th>Library folder</th><th>Label</th><th>Reachable</th><th>Supported games here</th></tr></thead>
              <tbody>
                {report.libraries.map((l) => (
                  <tr key={l.path}>
                    <td className="mono selectable">{l.path}</td>
                    <td>{l.label || '—'}</td>
                    <td>{l.exists ? <Badge tone="ok">Yes</Badge> : <Badge tone="bad">No</Badge>}</td>
                    <td>{l.appIds.map((id) => Object.values(GAMES).find((g) => g.steamAppId === id)?.title).filter(Boolean).join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="col" style={{ marginTop: 14 }}>
              {report.found.map((f) => <Notice key={f.gameId} tone={f.status === 'installed' ? 'ok' : f.status === 'not-installed' ? 'info' : 'warn'}>{f.message}</Notice>)}
              {report.warnings.map((w, i) => <Notice key={i} tone="warn">{w}</Notice>)}
            </div>
          </>
        )}
      </div>
    </>
  );
}
/* Made by Crumbs + 21kid */
