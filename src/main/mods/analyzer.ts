/**
 * The install planner: decides what each file in a mod archive should do.
 *
 * Mod archives from GameBanana / Game Jolt have no standard layout, so the
 * planner compares archive paths with the real game folder:
 *
 *  1. If the archive has an underune-mod.json manifest, follow it exactly.
 *  2. Otherwise, for each file:
 *     - the longest path suffix that exists in the game -> replace that file
 *       ("ModName/chapter2_windows/lang/lang_ja.json" -> "chapter2_windows/lang/lang_ja.json");
 *     - else a unique file name match ("legend.ogg" -> "mus/legend.ogg");
 *     - else, if other files revealed where the game root is inside the
 *       archive, add it as a new file relative to that root;
 *     - .xdelta/.vcdiff -> binary patch (target decided later by checksum);
 *     - programs/scripts -> blocked; docs/images -> not installed.
 *  3. Ambiguities (two "data.win" variants, a file name that exists in
 *     several chapters) become questions for the user, with a safe default.
 *
 * This module is pure (no disk access) so it is easy to test.
 */
import { CHAPTER_FOLDER_PATTERN, GAMES, type GameId } from '@shared/games';
import { DOC_EXTENSIONS, extensionOf, isExecutableName, normalizeArchivePath, PATCH_EXTENSIONS } from '@shared/fileRules';
import type { PlanChoice, PlanSkippedEntry } from '@shared/types';

export interface AnalyzerEntry {
  path: string;
  size: number;
}

export interface ManifestFile {
  source: string;
  target: string;
  type?: 'overlay' | 'patch';
}

export interface UnderuneModManifest {
  format: 1;
  name?: string;
  version?: string;
  game?: GameId;
  files: ManifestFile[];
}

export interface DraftOp {
  kind: 'overlay' | 'patch';
  entry: string;
  size: number;
  /** Decided target, or null when a choice / patch probe is still needed. */
  target: string | null;
  /** Possible targets when not yet decided. */
  candidates: string[];
  replacesExisting: boolean;
  note: string | null;
}

export interface DraftPlan {
  ops: DraftOp[];
  /** Questions with option ids; answers map back to ops through choiceOps. */
  choices: PlanChoice[];
  choiceOps: Record<string, Record<string, { opIndex: number; target?: string; exclude?: number[] }>>;
  skipped: PlanSkippedEntry[];
  warnings: string[];
  errors: string[];
  detectedFormat: string;
  manifest: UnderuneModManifest | null;
}

const CHAPTER_HINT = /(?:^|[^a-z0-9])(?:ch|chap|chapter)[ _-]?0?(\d{1,2})(?![0-9])/i;

export function chapterHint(path: string): number | null {
  const folder = path.split('/').find((s) => CHAPTER_FOLDER_PATTERN.test(s));
  if (folder) return Number(folder.match(CHAPTER_FOLDER_PATTERN)![1]);
  const m = path.match(CHAPTER_HINT);
  return m ? Number(m[1]) : null;
}

export function parseManifest(text: string, gameId: GameId): { manifest: UnderuneModManifest | null; error: string | null } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { manifest: null, error: 'underune-mod.json is not valid JSON.' };
  }
  const m = raw as Partial<UnderuneModManifest>;
  if (m?.format !== 1 || !Array.isArray(m.files)) return { manifest: null, error: 'underune-mod.json has an unsupported format.' };
  if (m.game && GAMES[m.game]?.family !== GAMES[gameId].family) {
    return { manifest: null, error: `This mod is made for ${GAMES[m.game]?.title ?? m.game}, not ${GAMES[gameId].title}.` };
  }
  const files: ManifestFile[] = [];
  for (const f of m.files) {
    if (!f || typeof f.source !== 'string' || typeof f.target !== 'string') return { manifest: null, error: 'underune-mod.json lists an invalid file entry.' };
    const s = normalizeArchivePath(f.source);
    const t = normalizeArchivePath(f.target);
    if (!s.ok || !t.ok) return { manifest: null, error: `underune-mod.json contains an unsafe path (${f.source} -> ${f.target}).` };
    files.push({ source: s.path, target: t.path, type: f.type === 'patch' ? 'patch' : 'overlay' });
  }
  return { manifest: { format: 1, name: m.name, version: m.version, game: m.game, files }, error: null };
}

export function analyzeEntries(input: {
  entries: AnalyzerEntry[];
  gameId: GameId;
  gameFiles: string[];
  manifestText?: string | null;
  manifestPath?: string | null;
}): DraftPlan {
  const { entries, gameId } = input;
  const plan: DraftPlan = { ops: [], choices: [], choiceOps: {}, skipped: [], warnings: [], errors: [], detectedFormat: 'files', manifest: null };
  const gameIndex = new Map(input.gameFiles.map((p) => [p.toLowerCase(), p]));
  const byBase = new Map<string, string[]>();
  for (const p of input.gameFiles) {
    const base = p.split('/').pop()!.toLowerCase();
    byBase.set(base, [...(byBase.get(base) ?? []), p]);
  }
  const entryByPath = new Map(entries.map((e) => [e.path, e]));

  // ---------------------------------------------------------- 1. manifest
  if (input.manifestText !== undefined && input.manifestText !== null) {
    const { manifest, error } = parseManifest(input.manifestText, gameId);
    if (error) {
      plan.errors.push(error);
      return plan;
    }
    plan.manifest = manifest;
    plan.detectedFormat = 'Underune mod manifest';
    const prefix = input.manifestPath && input.manifestPath.includes('/') ? input.manifestPath.slice(0, input.manifestPath.lastIndexOf('/') + 1) : '';
    for (const f of manifest!.files) {
      const entryPath = prefix + f.source;
      const entry = entryByPath.get(entryPath);
      if (!entry) {
        plan.errors.push(`underune-mod.json lists "${f.source}", but that file is not in the archive.`);
        continue;
      }
      if (isExecutableName(f.target) || isExecutableName(entryPath)) {
        plan.skipped.push({ entry: entryPath, reason: 'Programs and scripts are never installed or run.', severity: 'blocked' });
        continue;
      }
      const existing = gameIndex.get(f.target.toLowerCase());
      if (f.type === 'patch' && !existing) {
        plan.errors.push(`The patch "${f.source}" targets "${f.target}", which does not exist in your game.`);
        continue;
      }
      plan.ops.push({ kind: f.type ?? 'overlay', entry: entryPath, size: entry.size, target: existing ?? f.target, candidates: [], replacesExisting: !!existing, note: null });
    }
    return finish(plan, gameId);
  }

  // ---------------------------------------------------------- 2. heuristics
  type Pending = { entry: AnalyzerEntry; segments: string[] };
  const unmatched: Pending[] = [];
  const rootVotes = new Map<string, number>();
  const docs: string[] = [];

  for (const entry of entries) {
    const segments = entry.path.split('/');
    const ext = extensionOf(entry.path);
    const base = segments[segments.length - 1];
    if (base.toLowerCase() === 'underune-mod.json') continue;
    if (isExecutableName(entry.path)) {
      plan.skipped.push({
        entry: entry.path,
        reason: ext === '.csx' ? 'UndertaleModTool script - needs UndertaleModTool and is never run by Underune.' : 'Programs and scripts are never installed or run.',
        severity: 'blocked'
      });
      continue;
    }
    if (PATCH_EXTENSIONS.has(ext)) {
      const hint = chapterHint(entry.path);
      // data.win (Windows), game.ios (macOS) or game.unx (Linux): the same GameMaker data file.
      let candidates = input.gameFiles.filter((p) => /(^|\/)(data\.win|game\.ios|game\.unx)$/i.test(p));
      if (/audiogroup/i.test(base)) candidates = input.gameFiles.filter((p) => /audiogroup\d*\.dat$/i.test(p));
      const hinted = hint !== null ? candidates.filter((c) => c.split('/').some((seg) => CHAPTER_FOLDER_PATTERN.test(seg) && Number(seg.match(CHAPTER_FOLDER_PATTERN)![1]) === hint)) : [];
      plan.ops.push({ kind: 'patch', entry: entry.path, size: entry.size, target: null, candidates: hinted.length ? hinted : candidates, replacesExisting: true, note: hinted.length ? `Name suggests chapter ${hint}` : null });
      plan.detectedFormat = 'xdelta patch';
      continue;
    }
    // Longest path suffix that exists in the game. A match on the bare file
    // name only counts when that name exists in exactly one place in the game
    // (Deltarune has data.win in the root AND in every chapter folder).
    let matched: string | null = null;
    const nameIsUnique = (byBase.get(base.toLowerCase())?.length ?? 0) <= 1;
    for (let k = 0; k < segments.length; k++) {
      const suffix = segments.slice(k);
      const hit = gameIndex.get(suffix.join('/').toLowerCase());
      if (!hit) continue;
      if (suffix.length === 1 && !nameIsUnique) break;
      matched = hit;
      const root = segments.slice(0, k).join('/');
      rootVotes.set(root, (rootVotes.get(root) ?? 0) + 1);
      break;
    }
    if (matched) {
      plan.ops.push({ kind: 'overlay', entry: entry.path, size: entry.size, target: matched, candidates: [], replacesExisting: true, note: null });
      continue;
    }
    const sameName = byBase.get(base.toLowerCase()) ?? [];
    if (sameName.length === 1) {
      plan.ops.push({ kind: 'overlay', entry: entry.path, size: entry.size, target: sameName[0], candidates: [], replacesExisting: true, note: null });
      continue;
    }
    if (sameName.length > 1) {
      const hint = chapterHint(entry.path);
      const hinted = hint !== null ? sameName.filter((p) => p.toLowerCase().startsWith(`chapter${hint}_windows/`)) : [];
      if (hinted.length === 1) {
        plan.ops.push({ kind: 'overlay', entry: entry.path, size: entry.size, target: hinted[0], candidates: [], replacesExisting: true, note: `Name suggests chapter ${hint}` });
      } else {
        plan.ops.push({ kind: 'overlay', entry: entry.path, size: entry.size, target: null, candidates: sameName, replacesExisting: true, note: null });
      }
      continue;
    }
    if (DOC_EXTENSIONS.has(ext)) {
      docs.push(entry.path);
      continue;
    }
    unmatched.push({ entry, segments });
  }

  // Files that are new to the game: place them relative to the detected root.
  const roots = [...rootVotes.entries()].sort((a, b) => b[1] - a[1]);
  const root = roots.length && (roots.length === 1 || roots[0][1] > roots[1][1]) ? roots[0][0] : null;
  for (const u of unmatched) {
    const prefix = root === '' ? '' : root !== null ? `${root}/` : null;
    if (prefix !== null && u.entry.path.startsWith(prefix)) {
      const rel = u.entry.path.slice(prefix.length);
      plan.ops.push({ kind: 'overlay', entry: u.entry.path, size: u.entry.size, target: rel, candidates: [], replacesExisting: false, note: 'New file added to the game folder' });
    } else {
      plan.skipped.push({ entry: u.entry.path, reason: 'Underune cannot tell where this file belongs in the game, so it was not installed.', severity: 'warning' });
    }
  }
  for (const d of docs) plan.skipped.push({ entry: d, reason: 'Documentation or image - kept with the mod, not copied into the game.', severity: 'info' });

  return finish(plan, gameId);
}

function finish(plan: DraftPlan, gameId: GameId): DraftPlan {
  // Several archive files for the same destination = variants -> ask which one.
  const byTarget = new Map<string, number[]>();
  plan.ops.forEach((op, i) => {
    if (op.target) byTarget.set(op.target.toLowerCase(), [...(byTarget.get(op.target.toLowerCase()) ?? []), i]);
  });
  for (const [, indexes] of byTarget) {
    if (indexes.length < 2) continue;
    const id = `variant-${plan.choices.length + 1}`;
    const target = plan.ops[indexes[0]].target!;
    plan.choices.push({
      id,
      question: `This mod contains ${indexes.length} versions of ${target}. Which one should be installed?`,
      options: indexes.map((i) => ({ id: `op${i}`, label: plan.ops[i].entry })),
      defaultOptionId: `op${indexes[0]}`
    });
    plan.choiceOps[id] = Object.fromEntries(indexes.map((i) => [`op${i}`, { opIndex: i, exclude: indexes.filter((x) => x !== i) }]));
  }
  // Overlays whose destination is ambiguous -> ask where it goes.
  plan.ops.forEach((op, i) => {
    if (op.kind !== 'overlay' || op.target || op.candidates.length === 0) return;
    const id = `target-${i}`;
    plan.choices.push({
      id,
      question: `Where should "${op.entry.split('/').pop()}" be installed?`,
      options: op.candidates.map((c, n) => ({ id: `t${n}`, label: c })),
      defaultOptionId: 't0'
    });
    plan.choiceOps[id] = Object.fromEntries(op.candidates.map((c, n) => [`t${n}`, { opIndex: i, target: c }]));
  });

  const installable = plan.ops.length;
  if (installable === 0 && plan.errors.length === 0) {
    const blocked = plan.skipped.filter((s) => s.severity === 'blocked');
    if (blocked.length) {
      plan.errors.push('This download only contains programs or scripts, not mod files. Underune never runs programs from mods - check the mod page for manual instructions.');
    } else {
      plan.errors.push(`No files in this mod match ${GAMES[gameId].title}'s game files, so Underune cannot tell how to install it.`);
    }
  }
  const replacesDataWin = (o: DraftOp) => [o.target, ...o.candidates].some((t) => !!t && /(^|\/)(data\.win|game\.ios|game\.unx)$/i.test(t));
  if (plan.ops.some((o) => o.kind === 'overlay' && replacesDataWin(o))) {
    plan.warnings.push('This mod replaces a whole data.win (the main game data). It will only work with the game version it was made for.');
  }
  if (plan.skipped.some((s) => s.severity === 'blocked')) {
    plan.warnings.push('Programs or scripts in this download were skipped. Underune never runs files from mods.');
  }
  return plan;
}
/* Made by Crumbs + 21kid */
