/**
 * Game-related building blocks shared by Home, Games and Instances:
 * artwork backgrounds, launch target selection, the chapter selector and
 * the Launch button (which turns into "Running · Stop" while playing).
 */
import { useMemo, useState } from 'react';
import { Check, Lock, MonitorPlay, Play, Square } from 'lucide-react';
import type { GameId } from '@shared/games';
import type { GameState, Instance } from '@shared/types';
import { api } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, Modal, Notice } from './ui';

/** Background art: the user's Steam cache artwork, custom art, or generated art. */
export function GameArt({ game, className = 'art' }: { game: GameState; className?: string }) {
  const url = game.artwork.hero ?? game.artwork.portrait;
  if (url) return <div className={className} style={{ backgroundImage: `url("${url}")` }} />;
  return <div className={`${className} art-fallback ${game.definition.family}`} />;
}

export function GameLogo({ game }: { game: GameState }) {
  const [failed, setFailed] = useState(false);
  if (game.artwork.logo && !failed) return <img className="game-logo" src={game.artwork.logo} alt={game.definition.title} onError={() => setFailed(true)} />;
  return <div className="game-title-text">{game.definition.title}</div>;
}

/** Resolves what a game card launches: a remembered target, the default instance, or vanilla. */
export function useLaunchTarget(game: GameState | undefined): { targetId: string; instances: Instance[]; setTarget: (id: string) => void } {
  const all = useApp((s) => s.instances);
  const settings = useApp((s) => s.settings);
  const gameId = game?.definition.id;
  const instances = useMemo(() => all.filter((i) => i.gameId === gameId && i.status !== 'creating'), [all, gameId]);
  const remembered = gameId ? settings?.games.lastTarget[gameId] : null;
  let targetId = 'vanilla';
  if (remembered === 'vanilla') targetId = 'vanilla';
  else if (remembered && instances.some((i) => i.id === remembered)) targetId = remembered;
  else if (game?.defaultInstanceId && instances.some((i) => i.id === game.defaultInstanceId)) targetId = game.defaultInstanceId;
  const setTarget = (id: string) => {
    if (gameId) void act(() => api('settings.update', { games: { lastTarget: { [gameId]: id } } }));
  };
  return { targetId, instances, setTarget };
}

export function chapterFor(game: GameState, targetId: string, instances: Instance[]): number | null {
  if (!game.definition.hasChapters) return null;
  if (targetId === 'vanilla') return game.vanillaChapter;
  return instances.find((i) => i.id === targetId)?.selectedChapter ?? null;
}

export function chapterLabel(game: GameState, chapter: number | null): string {
  if (chapter === null) return 'Chapter select screen';
  const c = game.installation.chapters.find((x) => x.number === chapter);
  return c?.title ? `Chapter ${chapter} · ${c.title}` : `Chapter ${chapter}`;
}

export function LaunchButton({ game, targetId, size = 'lg' }: { game: GameState; targetId: string; size?: 'lg' | 'md' }) {
  const running = useApp((s) => s.running.find((p) => p.gameId === game.definition.id && p.instanceId === targetId && p.state === 'running'));
  const settings = useApp((s) => s.settings);
  const instances = useApp((s) => s.instances);
  const [busy, setBusy] = useState(false);
  if (game.locked) {
    return (
      <Button variant="primary" size={size} disabled icon={<Lock size={17} />} title={game.definition.missingMessage}>
        Locked
      </Button>
    );
  }
  if (running) {
    return (
      <Button size={size} variant="white" icon={<Square size={16} />} onClick={() => act(() => api('launch.stop', running.runId), 'Game stopped')}>
        Running · Stop
      </Button>
    );
  }
  const viaSteam = targetId === 'vanilla' && !!settings?.games.vanillaViaSteam;
  const chapter = viaSteam ? null : chapterFor(game, targetId, instances);
  return (
    <Button
      variant="primary"
      size={size}
      busy={busy}
      icon={<Play size={17} fill="currentColor" />}
      data-testid={`launch-${game.definition.id}`}
      onClick={async () => {
        setBusy(true);
        await act(() => api('launch.start', { gameId: game.definition.id, instanceId: targetId, chapter, viaSteam }), viaSteam ? 'Starting through Steam…' : 'Game launched');
        setBusy(false);
      }}
    >
      Launch
    </Button>
  );
}

export function TargetSelect({ game, targetId, instances, onChange, className = 'select' }: { game: GameState; targetId: string; instances: Instance[]; onChange: (id: string) => void; className?: string }) {
  return (
    <select className={className} value={targetId} onChange={(e) => onChange(e.target.value)} aria-label={`${game.definition.title} instance`} disabled={game.locked}>
      <option value="vanilla">Vanilla (original game)</option>
      {instances.map((i) => (
        <option key={i.id} value={i.id}>
          {i.name}
          {i.isDefault ? ' ★' : ''}
        </option>
      ))}
    </select>
  );
}

/** Grid of chapter cards. Only chapters found in the installed game can be chosen. */
export function ChapterGrid({ game, selected, onSelect, disabled }: { game: GameState; selected: number | null; onSelect: (chapter: number | null) => void; disabled?: boolean }) {
  const chapters = game.installation.chapters;
  return (
    <div className="chapter-grid" data-testid="chapter-grid">
      <button className={`chapter-card ${selected === null ? 'selected' : ''}`} onClick={() => onSelect(null)} disabled={disabled}>
        {selected === null && <span className="check"><Check size={14} /></span>}
        <MonitorPlay size={34} style={{ color: selected === null ? 'white' : 'var(--c-accent-fg)' }} />
        <div className="ch-label">In-game menu</div>
        <div className="ch-title">Chapter select screen</div>
        <div className="ch-foot"><Badge tone={selected === null ? 'neutral' : 'accent'}>Opens the game's own menu</Badge></div>
      </button>
      {chapters.map((c) => (
        <button
          key={c.number}
          className={`chapter-card ${selected === c.number ? 'selected' : ''}`}
          disabled={disabled || !c.available}
          onClick={() => onSelect(c.number)}
          title={c.available ? c.displayName ?? undefined : c.reason ?? 'Not available'}
          data-testid={`chapter-${c.number}`}
        >
          {selected === c.number && <span className="check"><Check size={14} /></span>}
          <div className="ch-label">Chapter</div>
          <div className="num">{c.number}</div>
          <div className="ch-title">{c.title ?? (c.available ? 'Title not named in game data' : '')}</div>
          <div className="ch-foot">
            {c.available ? <Badge tone={selected === c.number ? 'neutral' : 'ok'}>Available</Badge> : <Badge tone="bad">Unavailable</Badge>}
          </div>
        </button>
      ))}
    </div>
  );
}

/** Chapter selection dialog used from Home and Instances. */
export function ChapterModal({ game, targetId, onClose }: { game: GameState; targetId: string; onClose: () => void }) {
  const instances = useApp((s) => s.instances);
  const current = chapterFor(game, targetId, instances);
  const [choice, setChoice] = useState<number | null>(current);
  const targetName = targetId === 'vanilla' ? 'Vanilla' : instances.find((i) => i.id === targetId)?.name ?? 'instance';
  const save = async () => {
    const ok = targetId === 'vanilla'
      ? await act(() => api('games.setVanillaChapter', game.definition.id as GameId, choice))
      : await act(() => api('instances.update', targetId, { selectedChapter: choice }));
    if (ok) {
      useApp.getState().toast('success', `${targetName} will start: ${chapterLabel(game, choice)}`);
      onClose();
    }
  };
  return (
    <Modal
      wide
      title={`Choose a chapter · ${game.definition.title}`}
      subtitle={`For "${targetName}". Chapters come from your installed game (${game.installation.version.displayVersion ? `version ${game.installation.version.displayVersion}` : 'version unknown'}).`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} data-testid="save-chapter">Use this chapter</Button>
        </>
      }
    >
      <ChapterGrid game={game} selected={choice} onSelect={setChoice} />
      <div style={{ marginTop: 16 }}>
        <Notice tone="info" title="How chapter launching works">
          Underune starts the chapter exactly the way Deltarune's own chapter select does (the chapter's data with the game's "launcher" flag), so
          music, saves and returning to the chapter select all behave normally.
        </Notice>
      </div>
    </Modal>
  );
}
/* Made by Crumbs + 21kid */
