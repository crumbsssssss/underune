/**
 * Root component: applies theme settings, renders the shell and the page
 * for the current route.
 */
import { useEffect, type ReactNode } from 'react';
import { useApp, type PageId } from './store';
import { Sidebar } from './components/Sidebar';
import { CreditFooter, Toasts, TopBar } from './components/Chrome';
import { Logo, Spinner } from './components/ui';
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
    root.dataset.animations = settings.appearance.animations ? 'on' : 'off';
    // a custom accent overrides the theme's own colour; null keeps the theme's
    if (settings.appearance.accent) root.style.setProperty('--c-primary', settings.appearance.accent);
    else root.style.removeProperty('--c-primary');
  }, [settings]);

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
