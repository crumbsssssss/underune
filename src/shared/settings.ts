/**
 * Application settings: the shape, the defaults and a sanitizer.
 *
 * Settings are stored as one JSON document in the SQLite "settings" table.
 * `sanitizeSettings` merges whatever was stored with the defaults and drops
 * invalid values, so a hand-edited or corrupted value can never crash the
 * launcher - it simply falls back to the default for that field.
 */
import { GAME_IDS, type GameId } from './games';
import type { ModSourceId } from './types';

/**
 * purple = Purple (default), blossom = Cherry Blossom, dark = Night Blossom, white = Pure White,
 * crimson = Crimson (red, black, white), white-purple = White Purple, ocean, emerald, sunset, golden, sky,
 * caramel (#CF7724 on cream #FFEEC5), custom = the user's own main + side colour (shared/themePalette.ts).
 * Every theme has its own logo (src/renderer/src/assets/logos/<id>.svg, generated for custom) and app icon.
 */
export type ThemeId =
  | 'purple' | 'blossom' | 'dark' | 'white' | 'crimson'
  | 'white-purple' | 'ocean' | 'emerald' | 'sunset' | 'golden' | 'sky' | 'caramel'
  | 'custom';
export const THEME_IDS: readonly ThemeId[] = [
  'purple', 'blossom', 'dark', 'white', 'crimson', 'white-purple', 'ocean', 'emerald', 'sunset', 'golden', 'sky', 'caramel', 'custom'
];

export interface ThemeInfo {
  label: string;
  /** Light or dark surfaces (CSS: :root[data-tone]). */
  tone: 'light' | 'dark';
  /** Shows the cherry-blossom branch decoration (CSS: :root[data-blossoms]). */
  blossoms: boolean;
  /** Window colours before the UI paints, and the Windows/Linux caption-button symbols. */
  window: { background: string; symbols: string };
}

export const THEMES: Record<ThemeId, ThemeInfo> = {
  purple: { label: 'Purple', tone: 'dark', blossoms: false, window: { background: '#100D19', symbols: '#C4B5FD' } },
  blossom: { label: 'Cherry Blossom', tone: 'light', blossoms: true, window: { background: '#FFF6F9', symbols: '#9D174D' } },
  dark: { label: 'Night Blossom', tone: 'dark', blossoms: true, window: { background: '#130D11', symbols: '#F9A8D4' } },
  white: { label: 'Pure White', tone: 'light', blossoms: true, window: { background: '#FBFAFB', symbols: '#9D174D' } },
  crimson: { label: 'Crimson', tone: 'dark', blossoms: false, window: { background: '#0A0A0A', symbols: '#FCA5A5' } },
  'white-purple': { label: 'White Purple', tone: 'light', blossoms: false, window: { background: '#FAF9FE', symbols: '#5B21B6' } },
  ocean: { label: 'Ocean', tone: 'dark', blossoms: false, window: { background: '#07111F', symbols: '#7DD3FC' } },
  emerald: { label: 'Emerald', tone: 'dark', blossoms: false, window: { background: '#06110D', symbols: '#6EE7B7' } },
  sunset: { label: 'Sunset', tone: 'dark', blossoms: false, window: { background: '#140C08', symbols: '#FDBA74' } },
  golden: { label: 'Golden', tone: 'dark', blossoms: false, window: { background: '#0E0C06', symbols: '#FDE68A' } },
  sky: { label: 'Sky', tone: 'light', blossoms: false, window: { background: '#F5FAFF', symbols: '#075985' } },
  caramel: { label: 'Caramel', tone: 'light', blossoms: false, window: { background: '#FFF8E9', symbols: '#9A5214' } },
  // tone and window colours of "custom" are computed from the user's colours (customPalette()).
  custom: { label: 'Custom', tone: 'dark', blossoms: false, window: { background: '#100D19', symbols: '#C4B5FD' } }
};
export type CloseBehavior = 'quit' | 'minimize-to-tray';

export interface Settings {
  general: {
    language: 'en';
    launchAtStartup: boolean;
    notifications: boolean;
    minimizeToTray: boolean;
    closeBehavior: CloseBehavior;
    sidebarCollapsed: boolean;
    profileName: string;
    profileColor: string;
    /** Check for new Underune versions and download them in the background. */
    autoUpdate: boolean;
  };
  games: {
    /** Manual install paths. null = use Steam detection. */
    manualPaths: Record<GameId, string | null>;
    /** Remembered chapter for vanilla Deltarune launches (null = chapter select). */
    vanillaChapter: Record<GameId, number | null>;
    /** What the game card launches: "vanilla", an instance id, or null = default instance. */
    lastTarget: Record<GameId, string | null>;
    autoScanOnStartup: boolean;
    preferDemoWhenFullMissing: boolean;
    showDemo: boolean;
    vanillaViaSteam: boolean;
    warnSharedSaves: boolean;
  };
  downloads: {
    directory: string | null;
    maxConcurrent: number;
    keepArchives: boolean;
    retryAttempts: number;
  };
  mods: {
    defaultSource: ModSourceId;
    autoCheckUpdates: boolean;
    showContentWarnings: boolean;
    confirmBeforeInstall: boolean;
    blockExecutables: boolean;
    xdelta3Path: string | null;
    perPage: number;
  };
  backups: {
    restorePointBeforeModpack: boolean;
    restorePointBeforeUpdate: boolean;
    maxRestorePoints: number;
  };
  appearance: {
    theme: ThemeId;
    /** Custom accent colour, or null to use the theme's own colour. */
    accent: string | null;
    /** The Custom theme's two colours: main = accent / logo, side = surfaces. */
    customColors: { main: string; side: string };
    animations: boolean;
    backgroundGlow: boolean;
    customArtwork: Record<GameId, string | null>;
    /** Which colour palette these settings were saved with (see PALETTE_VERSION). */
    paletteVersion: number;
  };
  community: {
    serverUrl: string | null;
  };
  advanced: {
    developerMode: boolean;
    logLevel: 'debug' | 'info' | 'warn' | 'error';
  };
}

const perGame = <T>(value: T): Record<GameId, T> =>
  Object.fromEntries(GAME_IDS.map((id) => [id, value])) as Record<GameId, T>;

export const DEFAULT_SETTINGS: Settings = {
  general: {
    language: 'en',
    launchAtStartup: false,
    notifications: true,
    minimizeToTray: false,
    closeBehavior: 'quit',
    sidebarCollapsed: false,
    profileName: 'Player',
    profileColor: '#8B5CF6',
    autoUpdate: true
  },
  games: {
    manualPaths: perGame<string | null>(null),
    vanillaChapter: perGame<number | null>(null),
    lastTarget: perGame<string | null>(null),
    autoScanOnStartup: true,
    preferDemoWhenFullMissing: true,
    showDemo: true,
    vanillaViaSteam: false,
    warnSharedSaves: true
  },
  downloads: {
    directory: null,
    maxConcurrent: 2,
    keepArchives: true,
    retryAttempts: 3
  },
  mods: {
    defaultSource: 'gamebanana',
    autoCheckUpdates: true,
    showContentWarnings: false,
    confirmBeforeInstall: false,
    blockExecutables: true,
    xdelta3Path: null,
    perPage: 24
  },
  backups: {
    restorePointBeforeModpack: true,
    restorePointBeforeUpdate: true,
    maxRestorePoints: 20
  },
  appearance: {
    theme: 'purple',
    accent: null,
    customColors: { main: '#CF7724', side: '#FFEEC5' },
    animations: true,
    backgroundGlow: true,
    customArtwork: perGame<string | null>(null),
    paletteVersion: 3
  },
  community: {
    serverUrl: null
  },
  advanced: {
    developerMode: false,
    logLevel: 'info'
  }
};

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const int = (v: unknown, d: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : d;
const str = (v: unknown, d: string, maxLen = 200): string =>
  typeof v === 'string' && v.length <= maxLen ? v : d;
const nullableStr = (v: unknown, d: string | null, maxLen = 1024): string | null =>
  v === null ? null : typeof v === 'string' && v.length > 0 && v.length <= maxLen ? v : d;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : d;
const color = (v: unknown, d: string): string => (typeof v === 'string' && HEX_COLOR.test(v) ? v : d);
/**
 * Palette history: 1 = purple only (accent always stored), 2 = cherry blossom
 * only, 3 = several themes where the accent is optional. Settings saved
 * before version 3 that still hold an old *default* accent are moved to
 * "use the theme's colour" (null) - once. Colours picked after that are kept.
 */
export const PALETTE_VERSION = 3;
const LEGACY_DEFAULT_ACCENTS = ['#8B5CF6', '#EC4899'];
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function perGameMap<T>(v: unknown, d: Record<GameId, T>, fix: (value: unknown, def: T) => T): Record<GameId, T> {
  const src = obj(v);
  return Object.fromEntries(GAME_IDS.map((id) => [id, fix(src[id], d[id])])) as Record<GameId, T>;
}

/** Accepts only http(s) URLs without credentials; returns null otherwise. */
export function normalizeServerUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.trim() === '') return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function sanitizeSettings(input: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const root = obj(input);
  const g = obj(root.general);
  const gm = obj(root.games);
  const dl = obj(root.downloads);
  const m = obj(root.mods);
  const b = obj(root.backups);
  const a = obj(root.appearance);
  const c = obj(root.community);
  const adv = obj(root.advanced);
  const chapter = (v: unknown, def: number | null): number | null =>
    v === null ? null : typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 99 ? v : def;
  const legacyPalette = a.paletteVersion !== PALETTE_VERSION;
  const accent = (v: unknown): string | null =>
    v === null || (legacyPalette && typeof v === 'string' && LEGACY_DEFAULT_ACCENTS.includes(v.toUpperCase())) ? null : color(v, '') || d.appearance.accent;
  return {
    general: {
      language: 'en',
      launchAtStartup: bool(g.launchAtStartup, d.general.launchAtStartup),
      notifications: bool(g.notifications, d.general.notifications),
      minimizeToTray: bool(g.minimizeToTray, d.general.minimizeToTray),
      closeBehavior: oneOf(g.closeBehavior, ['quit', 'minimize-to-tray'] as const, d.general.closeBehavior),
      sidebarCollapsed: bool(g.sidebarCollapsed, d.general.sidebarCollapsed),
      profileName: str(g.profileName, d.general.profileName, 40).trim() || d.general.profileName,
      profileColor: color(g.profileColor, d.general.profileColor),
      autoUpdate: bool(g.autoUpdate, d.general.autoUpdate)
    },
    games: {
      manualPaths: perGameMap(gm.manualPaths, d.games.manualPaths, (v, def) => nullableStr(v, def)),
      vanillaChapter: perGameMap(gm.vanillaChapter, d.games.vanillaChapter, chapter),
      lastTarget: perGameMap(gm.lastTarget, d.games.lastTarget, (v, def) => nullableStr(v, def, 64)),
      autoScanOnStartup: bool(gm.autoScanOnStartup, d.games.autoScanOnStartup),
      preferDemoWhenFullMissing: bool(gm.preferDemoWhenFullMissing, d.games.preferDemoWhenFullMissing),
      showDemo: bool(gm.showDemo, d.games.showDemo),
      vanillaViaSteam: bool(gm.vanillaViaSteam, d.games.vanillaViaSteam),
      warnSharedSaves: bool(gm.warnSharedSaves, d.games.warnSharedSaves)
    },
    downloads: {
      directory: nullableStr(dl.directory, d.downloads.directory),
      maxConcurrent: int(dl.maxConcurrent, d.downloads.maxConcurrent, 1, 6),
      keepArchives: bool(dl.keepArchives, d.downloads.keepArchives),
      retryAttempts: int(dl.retryAttempts, d.downloads.retryAttempts, 0, 10)
    },
    mods: {
      defaultSource: oneOf(m.defaultSource, ['gamebanana', 'gamejolt', 'underune', 'local'] as const, d.mods.defaultSource),
      autoCheckUpdates: bool(m.autoCheckUpdates, d.mods.autoCheckUpdates),
      showContentWarnings: bool(m.showContentWarnings, d.mods.showContentWarnings),
      confirmBeforeInstall: bool(m.confirmBeforeInstall, d.mods.confirmBeforeInstall),
      blockExecutables: true, // not user-configurable: executables in mods are never installed
      xdelta3Path: nullableStr(m.xdelta3Path, d.mods.xdelta3Path),
      perPage: int(m.perPage, d.mods.perPage, 6, 50)
    },
    backups: {
      restorePointBeforeModpack: bool(b.restorePointBeforeModpack, d.backups.restorePointBeforeModpack),
      restorePointBeforeUpdate: bool(b.restorePointBeforeUpdate, d.backups.restorePointBeforeUpdate),
      maxRestorePoints: int(b.maxRestorePoints, d.backups.maxRestorePoints, 1, 200)
    },
    appearance: {
      theme: oneOf(a.theme, THEME_IDS, d.appearance.theme),
      accent: accent(a.accent),
      customColors: {
        main: color(obj(a.customColors).main, d.appearance.customColors.main),
        side: color(obj(a.customColors).side, d.appearance.customColors.side)
      },
      animations: bool(a.animations, d.appearance.animations),
      backgroundGlow: bool(a.backgroundGlow, d.appearance.backgroundGlow),
      customArtwork: perGameMap(a.customArtwork, d.appearance.customArtwork, (v, def) => nullableStr(v, def)),
      paletteVersion: PALETTE_VERSION
    },
    community: {
      serverUrl: c.serverUrl === null ? null : normalizeServerUrl(c.serverUrl) ?? d.community.serverUrl
    },
    advanced: {
      developerMode: bool(adv.developerMode, d.advanced.developerMode),
      logLevel: oneOf(adv.logLevel, ['debug', 'info', 'warn', 'error'] as const, d.advanced.logLevel)
    }
  };
}

/** Deep-merges a partial update into settings, then sanitizes the result. */
export function mergeSettings(current: Settings, patch: DeepPartial<Settings>): Settings {
  const merge = (a: unknown, b: unknown): unknown => {
    if (b === undefined) return a;
    if (b === null || typeof b !== 'object' || Array.isArray(b)) return b;
    const out: Record<string, unknown> = { ...obj(a) };
    for (const [k, v] of Object.entries(b)) out[k] = merge(out[k], v);
    return out;
  };
  return sanitizeSettings(merge(current, patch));
}
/* Made by Crumbs + 21kid */
