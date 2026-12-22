/**
 * Root component: applies theme settings, renders the shell and the page
 * for the current route.
 */
import { useEffect, type ReactNode } from 'react';
import { useApp, type PageId } from './store';
import { Sidebar } from './components/Sidebar';
import { CreditFooter, Toasts, TopBar } from './components/Chrome';
import { Logo, Spinner } from './components/ui';
import { THEMES } from '@shared/settings';
import { CUSTOM_TOKEN_NAMES, customLogoSvg, customPalette } from '@shared/themePalette';
import { api } from './api';

/** Draws the Custom theme's logo into a 256 px PNG (data: URL) for the app icon. */
function renderCustomIcon(main: string, side: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      canvas.getContext('2d')!.drawImage(img, 0, 0, 256, 256);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('icon render failed'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(customLogoSvg(main, side))}`;
  });
}
import { HomePage } from './pages/HomePage';
import { GamesPage } from './pages/GamesPage';
import { InstancesPage } from './pages/InstancesPage';
import { ModsPage } from './pages/ModsPage';
import { MyModsPage } from './pages/MyModsPage';
import { DownloadsPage } from './pages/DownloadsPage';
import { ModpacksPage } from './pages/ModpacksPage';
import { CommunityPage } from './pages/CommunityPage';
import { PublishPage } from './pages/PublishPage';
import { CreatorsPage } from './pages/CreatorsPage';
import { SettingsPage } from './pages/SettingsPage';
import { AboutPage } from './pages/AboutPage';
import { AnnouncementsPanel, DownloadsPanel, FeaturedModpacksPanel, PopularModsPanel, RecentModsPanel } from './components/HomePanels';

const PAGES: Record<PageId, () => ReactNode> = {
  home: () => (
    <HomePage
      extraPanels={
        <>
          <PopularModsPanel />
          <RecentModsPanel />
          <FeaturedModpacksPanel />
          <DownloadsPanel />
          <AnnouncementsPanel />
        </>
      }
    />
  ),
  games: () => <GamesPage />,
  mods: () => <ModsPage />,
  modpacks: () => <ModpacksPage />,
  'my-mods': () => <MyModsPage />,
  instances: () => <InstancesPage />,
  downloads: () => <DownloadsPage />,
  community: () => <CommunityPage />,
  publish: () => <PublishPage />,
  creators: () => <CreatorsPage />,
  settings: () => <SettingsPage />,
  about: () => <AboutPage />
};

export function App() {
  const ready = useApp((s) => s.ready);
  const settings = useApp((s) => s.settings);
  const route = useApp((s) => s.route);

  useEffect(() => {
    if (!settings) return;
    const root = document.documentElement;
    root.dataset.theme = settings.appearance.theme;
    root.dataset.platform = window.underune.platform;
    const info = THEMES[settings.appearance.theme] ?? THEMES.purple;
    root.dataset.blossoms = info.blossoms ? 'on' : 'off';
    // Custom theme: every colour token is derived from the user's main + side colour.
    for (const name of CUSTOM_TOKEN_NAMES) root.style.removeProperty(name);
    root.style.removeProperty('color-scheme');
    if (settings.appearance.theme === 'custom') {
      const palette = customPalette(settings.appearance.customColors.main, settings.appearance.customColors.side);
      for (const [name, value] of Object.entries(palette.tokens)) root.style.setProperty(name, value);
      root.style.setProperty('color-scheme', palette.tone);
      root.dataset.tone = palette.tone;
    } else {
      root.dataset.tone = info.tone;
    }
    root.dataset.animations = settings.appearance.animations ? 'on' : 'off';
    // A picked accent overrides the theme's own colour; null keeps the theme's.
    // (--c-primary was already reset above, and set again for the Custom theme.)
    if (settings.appearance.accent) root.style.setProperty('--c-primary', settings.appearance.accent);
  }, [settings]);

  // The Custom theme's logo also becomes the app icon (taskbar / Dock / tray).
  const custom = settings?.appearance.theme === 'custom' ? settings.appearance.customColors : null;
  useEffect(() => {
    if (!custom) return;
    const timer = setTimeout(() => void renderCustomIcon(custom.main, custom.side).then((png) => api('app.setCustomIcon', png)).catch(() => undefined), 300);
    return () => clearTimeout(timer);
  }, [custom?.main, custom?.side]);

  if (!ready || !settings) {
    return (
      <div style={{ height: '100%', display: 'grid', placeItems: 'center' }}>
        <div className="col" style={{ alignItems: 'center', gap: 16 }}>
          <Logo size={84} glow />
          <div className="brand-name gradient-text" style={{ fontSize: 30 }}>Underune</div>
          <Spinner size={22} />
        </div>
      </div>
    );
  }

  return (
    <div className={`app ${settings.general.sidebarCollapsed ? 'collapsed' : ''}`} data-glow={settings.appearance.backgroundGlow ? 'on' : 'off'}>
      <Sidebar />
      <main className="main">
        <TopBar />
        <div className="content" key={route.visit}>
          {PAGES[route.page]()}
        </div>
      </main>
      <CreditFooter />
      <Toasts />
    </div>
  );
}
/* Made by Crumbs + 21kid */
