/**
 * UI state (Zustand). The store is a *cache* of main-process data: it is
 * filled once at start-up and then kept current by events the main process
 * pushes (games.changed, instances.changed, task.progress, ...).
 * Components read from it with useApp((s) => s.games) and never talk to
 * IPC for data they can get here.
 */
import { create } from 'zustand';
import type { Settings } from '@shared/settings';
import type { AppInfo, AppNotification, CommunityStatus, DownloadItem, GameState, Instance, RunningProcess, TaskProgress, UpdateStatus } from '@shared/types';
import type { GameId } from '@shared/games';
import { api, errorText, onEvent } from './api';

export type PageId =
  | 'home' | 'games' | 'mods' | 'modpacks' | 'my-mods' | 'instances' | 'downloads'
  | 'community' | 'publish' | 'creators' | 'settings' | 'about';

export interface Route {
  page: PageId;
  params: Record<string, string>;
  /** Increases on every navigation, so opening the current page again reloads it. */
  visit: number;
}

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info' | 'warning';
  title: string;
  hint?: string;
}

interface AppState {
  ready: boolean;
  info: AppInfo | null;
  settings: Settings | null;
  games: GameState[];
  instances: Instance[];
  running: RunningProcess[];
  tasks: TaskProgress[];
  downloads: DownloadItem[];
  notifications: AppNotification[];
  community: CommunityStatus | null;
  updates: UpdateStatus | null;
  route: Route;
  history: Route[];
  toasts: Toast[];
  navigate: (page: PageId, params?: Record<string, string>) => void;
  back: () => void;
  toast: (kind: Toast['kind'], title: string, hint?: string) => void;
  dismissToast: (id: number) => void;
  game: (id: GameId) => GameState | undefined;
}

let toastId = 0;

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  info: null,
  settings: null,
  games: [],
  instances: [],
  running: [],
  tasks: [],
  downloads: [],
  notifications: [],
  community: null,
  updates: null,
  route: { page: 'home', params: {}, visit: 0 },
  history: [],
  toasts: [],
  navigate: (page, params = {}) =>
    set((s) => ({ route: { page, params, visit: s.route.visit + 1 }, history: [...s.history.slice(-30), s.route] })),
  back: () =>
    set((s) =>
      s.history.length
        ? { route: { ...s.history[s.history.length - 1], visit: s.route.visit + 1 }, history: s.history.slice(0, -1) }
        : s
    ),
  toast: (kind, title, hint) => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, title, hint }] }));
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 5000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  game: (id) => get().games.find((g) => g.definition.id === id)
}));

/** Runs an action, shows success/error toasts, and returns the result (or undefined on error). */
export async function act<T>(action: () => Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const result = await action();
    if (success) useApp.getState().toast('success', success);
    return result;
  } catch (err) {
    const { title, hint } = errorText(err);
    useApp.getState().toast('error', title, hint);
    return undefined;
  }
}

let started = false;
export async function bootstrap(): Promise<void> {
  if (started) return;
  started = true;
  const set = useApp.setState;
  onEvent('games.changed', (games) => set({ games }));
  onEvent('instances.changed', (instances) => set({ instances }));
  onEvent('processes.changed', (running) => set({ running }));
  onEvent('settings.changed', (settings) => set({ settings }));
  onEvent('downloads.changed', (downloads) => set({ downloads }));
  onEvent('community.changed', (community) => set({ community }));
  onEvent('updates.changed', (updates) => set({ updates }));
  onEvent('notifications.added', (n) => {
    set((s) => ({ notifications: [n, ...s.notifications].slice(0, 200) }));
    const kind = n.level === 'error' ? 'error' : n.level === 'warning' ? 'warning' : n.level === 'success' ? 'success' : 'info';
    useApp.getState().toast(kind, n.title, n.message);
  });
  onEvent('task.progress', (t) => {
    set((s) => ({ tasks: [...s.tasks.filter((x) => x.taskId !== t.taskId), t] }));
    // Finished tasks stay visible briefly so the user sees the result.
    if (t.done) setTimeout(() => set((s) => ({ tasks: s.tasks.filter((x) => x.taskId !== t.taskId) })), 6000);
  });

  const [info, settings, games, instances, running, notifications, tasks] = await Promise.all([
    api('app.getInfo'),
    api('settings.get'),
    api('games.list'),
    api('instances.list'),
    api('launch.running'),
    api('notifications.list'),
    api('app.tasks')
  ]);
  set({ info, settings, games, instances, running, notifications, tasks, ready: true });
  // Optional subsystems are loaded separately so a failure there never blocks start-up.
  api('downloads.list').then((downloads) => set({ downloads })).catch(() => undefined);
  api('community.status').then((community) => set({ community })).catch(() => undefined);
  api('updates.status').then((updates) => set({ updates })).catch(() => undefined);
}
/* Made by Crumbs + 21kid */
