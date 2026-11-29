/**
 * About Underune: version, credits, what's new, legal notes and licenses.
 */
import { FolderOpen, Heart, Scale, ShieldCheck, Sparkles } from 'lucide-react';
import { api } from '../api';
import { act, useApp } from '../store';
import { Badge, Button, Logo } from '../components/ui';

const LICENSES: [string, string][] = [
  ['Electron', 'MIT'], ['React', 'MIT'], ['Zustand', 'MIT'], ['lucide-react', 'ISC'], ['yauzl / yazl', 'MIT'],
  ['7-Zip (7z-wasm)', 'LGPL-2.1 with unRAR restriction'], ['Inter & Outfit fonts', 'SIL Open Font License 1.1'], ['electron-vite / Vite', 'MIT']
];

const RELEASE_NOTES = [
  'Steam detection across every library and drive, with manual locations and verification of the real game files.',
  'Vanilla play plus independent instances, each with its own copy of the game, mods and (optionally) separate saves.',
  'Direct Deltarune chapter launching using the game’s own chapter-switch mechanism, plus the official demo as a separate game.',
  'One-click mods from GameBanana, Game Jolt and Underune community servers: verified downloads, safe archive handling, xdelta patches, backups and rollback.',
  'Modpacks (community and .underunepack files), restore points, a download manager and a full community server with publishing and moderation.'
];

export function AboutPage() {
  const info = useApp((s) => s.info);
  return (
    <div className="page">
      <section className="welcome about-hero" style={{ flexDirection: 'column', textAlign: 'center' }}>
        <Logo size={104} glow />
        <h1 className="gradient-text" style={{ fontSize: 44, marginTop: 8 }}>Underune</h1>
        <p className="sub">The launcher, mod manager and community hub for Undertale and Deltarune.</p>
        <div className="row" style={{ justifyContent: 'center', marginTop: 10 }}>
          <Badge tone="solid">Version {info?.version}</Badge>
          <Badge tone="neutral">Electron {info?.electron}</Badge>
          <Badge tone="neutral">{info?.platform} {info?.arch}</Badge>
        </div>
        <div className="row" style={{ justifyContent: 'center', marginTop: 16, fontWeight: 650 }}>
          <Heart size={16} fill="currentColor" className="accent-icon" /> Made By Crumbs And 21kid <Heart size={16} fill="currentColor" className="accent-icon" />
        </div>
      </section>
      <div className="dash-grid" style={{ marginTop: 22 }}>
        <div className="card span-2">
          <div className="card-head"><div className="icon-tile"><Sparkles size={16} /></div><h3>Release notes · v{info?.version}</h3></div>
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>{RELEASE_NOTES.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
        <div className="card">
          <div className="card-head"><div className="icon-tile"><ShieldCheck size={16} /></div><h3>Your data</h3></div>
          <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Everything Underune stores lives in one folder on this PC. Your Steam installation is only ever read, never modified.</p>
          <Button icon={<FolderOpen size={15} />} onClick={() => act(() => api('app.openPath', 'data'))}>Open data folder</Button>
        </div>
        <div className="card span-2">
          <div className="card-head"><div className="icon-tile"><Scale size={16} /></div><h3>Legal</h3></div>
          <p className="muted" style={{ fontSize: 13, lineHeight: 1.7 }}>
            Underune is an unofficial fan project and is not affiliated with or endorsed by Toby Fox, Fangamer or Valve. UNDERTALE and DELTARUNE are trademarks
            of their owners. Underune does not include or distribute any game files or game artwork: it works with your own legitimate installation and shows
            artwork from your own Steam client's cache. Mods belong to their creators; check each mod's license before sharing it.
          </p>
        </div>
        <div className="card">
          <div className="card-head"><h3>Open-source software</h3></div>
          {LICENSES.map(([n, l]) => <div key={n} className="row between" style={{ fontSize: 13, padding: '4px 0' }}><span>{n}</span><span className="muted">{l}</span></div>)}
        </div>
      </div>
    </div>
  );
}
/* Made by Crumbs + 21kid */
