/**
 * Static facts about the games Underune supports.
 *
 * Everything in this file was verified against a real Steam installation
 * (see Documentation/Obsidian/Changelog/Development Journal.md, 2026-11-28):
 *  - Steam app IDs come from the installed appmanifest_*.acf files / Steam store.
 *  - Undertale's runner calls SteamAPI_RestartAppIfNecessary, so a copied
 *    instance must contain steam_appid.txt or Steam relaunches the original.
 *  - Deltarune's runner reads LOCALAPPDATA from the environment, so per-instance
 *    save folders can be redirected. Undertale's (GameMaker 1.4) runner does not.
 *  - Deltarune's chapter select switches chapters with
 *    game_change("/chapterN_windows", "-game data.win launcher").
 */

export const GAME_IDS = ['undertale', 'deltarune', 'deltarune-demo'] as const;
export type GameId = (typeof GAME_IDS)[number];
export type GameFamily = 'undertale' | 'deltarune';

export interface GameDefinition {
  id: GameId;
  /** Name shown in the UI. */
  title: string;
  family: GameFamily;
  edition: 'full' | 'demo';
  steamAppId: number;
  /** For the demo this is the full game, for the full game the demo. */
  relatedGameId: GameId | null;
  /** GameBanana "game" id used to list mods (null = not listed there). */
  gamebananaGameId: number | null;
  /** Search phrase used for Game Jolt (which has no per-game mod sections). */
  gamejoltQuery: string;
  /** Name of the folder GameMaker creates under %LOCALAPPDATA% for saves. */
  saveFolderName: string;
  hasChapters: boolean;
  /** True when copied instances need steam_appid.txt to stop a Steam relaunch. */
  needsSteamAppIdFile: boolean;
  /** How Underune keeps saves of a separate instance apart from normal saves. */
  saveIsolation: 'environment' | 'swap';
  /** Windows executable and main data file, relative to the install folder. */
  windows: { executable: string; dataFile: string };
  /** Expected GEN8 "name" inside data.win; used to verify the folder. */
  gameMakerName: string;
  /** Default install folder name under steamapps/common (informational only). */
  steamInstallDirHint: string;
  /** Short text used in the UI when the game is missing. */
  missingMessage: string;
}

export const GAMES: Record<GameId, GameDefinition> = {
  undertale: {
    id: 'undertale',
    title: 'UNDERTALE',
    family: 'undertale',
    edition: 'full',
    steamAppId: 391540,
    relatedGameId: null,
    gamebananaGameId: 5506,
    gamejoltQuery: 'undertale mod',
    saveFolderName: 'UNDERTALE',
    hasChapters: false,
    needsSteamAppIdFile: true,
    saveIsolation: 'swap',
    windows: { executable: 'UNDERTALE.exe', dataFile: 'data.win' },
    gameMakerName: 'UNDERTALE',
    steamInstallDirHint: 'Undertale',
    missingMessage:
      'Undertale installation not detected. Install the game through Steam or manually select its location.'
  },
  deltarune: {
    id: 'deltarune',
    title: 'DELTARUNE',
    family: 'deltarune',
    edition: 'full',
    steamAppId: 1671210,
    relatedGameId: 'deltarune-demo',
    gamebananaGameId: 6755,
    gamejoltQuery: 'deltarune mod',
    saveFolderName: 'DELTARUNE',
    hasChapters: true,
    needsSteamAppIdFile: false,
    saveIsolation: 'environment',
    windows: { executable: 'DELTARUNE.exe', dataFile: 'data.win' },
    gameMakerName: 'DELTARUNE',
    steamInstallDirHint: 'DELTARUNE',
    missingMessage:
      'Deltarune installation not detected. Install the game through Steam, manually select its location, or try the free official Deltarune Demo.'
  },
  'deltarune-demo': {
    id: 'deltarune-demo',
    title: 'DELTARUNE Demo',
    family: 'deltarune',
    edition: 'demo',
    steamAppId: 1690940,
    relatedGameId: 'deltarune',
    gamebananaGameId: 6755,
    gamejoltQuery: 'deltarune mod',
    saveFolderName: 'DELTARUNE',
    hasChapters: true,
    needsSteamAppIdFile: false,
    saveIsolation: 'environment',
    windows: { executable: 'DELTARUNE.exe', dataFile: 'data.win' },
    gameMakerName: 'DELTARUNE',
    // Not verified on a real install yet: detection always uses the
    // appmanifest's "installdir" value, never this hint.
    steamInstallDirHint: '',
    missingMessage:
      'The official Deltarune Demo is not installed. You can install it for free through Steam.'
  }
};

export const listGames = (): GameDefinition[] => GAME_IDS.map((id) => GAMES[id]);

export const isGameId = (value: unknown): value is GameId =>
  typeof value === 'string' && (GAME_IDS as readonly string[]).includes(value);

/**
 * Chapter titles exactly as they are stored in Deltarune's chapter-select
 * data (root data.win STRG chunk). Underune only *shows* a title when the
 * installed game's own data contains it (see games/gamemaker.ts), so a title
 * is never invented for chapters the installed game does not name.
 */
export const KNOWN_CHAPTER_TITLES: Record<number, string> = {
  1: 'The Beginning',
  2: "A Cyber's World",
  3: 'Late Night',
  4: 'Prophecy'
};

/**
 * Chapter folders: "chapter3_windows" in the Windows build (verified); other
 * builds may use another platform suffix, which is accepted too.
 */
export const CHAPTER_FOLDER_PATTERN = /^chapter(\d{1,2})_(?:windows|mac|macos|osx|linux|ubuntu)$/i;
export const chapterFolderName = (n: number): string => `chapter${n}_windows`;

/**
 * Arguments that reproduce Deltarune's own chapter switch. The chapter select
 * (root data.win) calls game_change("/chapterN_windows", "-game data.win " +
 * get_chapter_switch_parameters()), and get_chapter_switch_parameters() adds
 * the "launcher" token that tells a chapter it was started from the launcher
 * (which makes it load shared music from ../mus/).
 */
export const DELTARUNE_CHAPTER_ARGS = ['-game', 'data.win', 'launcher'] as const;
/** The same chapter switch for any data file name (game.ios on macOS, game.unx on Linux). */
export const chapterArgs = (dataFile: string): string[] => ['-game', dataFile, 'launcher'];

/**
 * Where the main data file of an installation is, worked out from its
 * program path (works in the UI too, which has no file-system access):
 *   Windows  <path>/data.win
 *   macOS    <X>.app/Contents/MacOS/<runner>  ->  <X>.app/Contents/Resources/game.ios
 *   Linux    <path>/<runner>                  ->  <path>/assets/game.unx
 */
export function dataLocation(installPath: string, executable: string | null): { dir: string; file: string; sep: string } {
  const sep = installPath.includes('\\') && !installPath.startsWith('/') ? '\\' : '/';
  const exe = executable ?? '';
  const mac = exe.match(/^(.*\.app)[\\/]Contents[\\/]MacOS[\\/][^\\/]+$/i);
  if (mac) return { dir: `${mac[1]}${sep}Contents${sep}Resources`, file: 'game.ios', sep };
  if (exe && !/\.exe$/i.test(exe)) return { dir: `${installPath}${sep}assets`, file: 'game.unx', sep };
  return { dir: installPath, file: 'data.win', sep };
}

export const steamStoreUrl = (appId: number): string => `https://store.steampowered.com/app/${appId}/`;
export const steamInstallUri = (appId: number): string => `steam://install/${appId}`;
export const steamRunUri = (appId: number): string => `steam://rungameid/${appId}`;
/* Made by Crumbs + 21kid */
