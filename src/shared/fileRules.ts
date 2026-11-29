/**
 * File safety rules shared by the launcher's mod installer and the community
 * server's upload validator. Keeping them in one place guarantees that the
 * server never accepts something the launcher would refuse (and vice versa).
 */

/** Extensions that are programs or scripts. Underune never installs or runs them. */
export const EXECUTABLE_EXTENSIONS = new Set([
  '.exe', '.dll', '.bat', '.cmd', '.com', '.scr', '.msi', '.msp', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse',
  '.wsf', '.wsh', '.hta', '.jar', '.lnk', '.reg', '.sh', '.py', '.pyw', '.app', '.dylib', '.so', '.cpl', '.sys',
  '.csx', '.cs', '.ahk', '.appimage', '.deb', '.rpm', '.pkg', '.dmg', '.iso', '.docm', '.xlsm'
]);

/** Archives Underune can open. */
export const ARCHIVE_EXTENSIONS = new Set(['.zip', '.7z', '.rar']);

/** Binary delta patches (VCDIFF / xdelta3). */
export const PATCH_EXTENSIONS = new Set(['.xdelta', '.vcdiff', '.xdelta3']);

/** Documentation that ships with mods but is never copied into the game. */
export const DOC_EXTENSIONS = new Set([
  '.txt', '.md', '.pdf', '.html', '.htm', '.url', '.rtf', '.doc', '.docx', '.nfo', '.png', '.jpg', '.jpeg', '.gif',
  '.webp', '.bmp', '.mp4', '.webm', '.ini.example'
]);

/** Image formats accepted for thumbnails/screenshots/avatars. */
export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export const LIMITS = {
  /** Largest archive the launcher will download/open. */
  maxArchiveBytes: 2 * 1024 * 1024 * 1024,
  /** Largest total extracted size from one archive. */
  maxExtractedBytes: 4 * 1024 * 1024 * 1024,
  /** Most entries an archive may contain. */
  maxEntries: 20_000,
  /** Reject entries that decompress more than this ratio (zip bombs). */
  maxCompressionRatio: 200,
  /** Ratio check only applies above this uncompressed size. */
  ratioCheckMinBytes: 16 * 1024 * 1024,
  /** Community server upload limits. */
  maxUploadBytes: 512 * 1024 * 1024,
  maxImageBytes: 8 * 1024 * 1024,
  maxScreenshots: 8,
  maxPathLength: 240
} as const;

export function extensionOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const lower = base.toLowerCase();
  if (lower.endsWith('.ini.example')) return '.ini.example';
  const dot = lower.lastIndexOf('.');
  return dot > 0 ? lower.slice(dot) : '';
}

export const isExecutableName = (name: string): boolean => EXECUTABLE_EXTENSIONS.has(extensionOf(name));

/** Windows reserved device names that cannot be used as file names. */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/**
 * Validates and normalises a path that came from an archive or a manifest.
 * Returns the safe relative path ("a/b/c.ogg") or a reason string when the
 * path is unsafe (absolute, drive letters, "..", device names, control chars).
 */
export function normalizeArchivePath(raw: string): { ok: true; path: string } | { ok: false; reason: string } {
  if (typeof raw !== 'string' || raw.length === 0) return { ok: false, reason: 'empty path' };
  if (raw.length > LIMITS.maxPathLength) return { ok: false, reason: 'path too long' };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(raw)) return { ok: false, reason: 'control characters in path' };
  const unified = raw.replace(/\\/g, '/');
  if (unified.startsWith('/') || /^[a-zA-Z]:/.test(unified) || unified.startsWith('//'))
    return { ok: false, reason: 'absolute path' };
  const parts: string[] = [];
  for (const part of unified.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') return { ok: false, reason: 'path traversal ("..")' };
    if (/[<>:"|?*]/.test(part)) return { ok: false, reason: 'invalid characters in path' };
    if (RESERVED.test(part)) return { ok: false, reason: 'reserved device name' };
    if (/[ .]$/.test(part)) return { ok: false, reason: 'name ends with a space or dot' };
    parts.push(part);
  }
  if (parts.length === 0) return { ok: false, reason: 'empty path' };
  return { ok: true, path: parts.join('/') };
}

/** Recognises image formats by their first bytes, not by file extension. */
export function sniffImageType(head: Uint8Array): 'png' | 'jpeg' | 'webp' | null {
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (
    head.length >= 12 &&
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50
  )
    return 'webp';
  return null;
}

/** Recognises archive formats by magic bytes. */
export function sniffArchiveType(head: Uint8Array): 'zip' | '7z' | 'rar' | 'vcdiff' | null {
  if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05) ) return 'zip';
  if (head.length >= 6 && head[0] === 0x37 && head[1] === 0x7a && head[2] === 0xbc && head[3] === 0xaf && head[4] === 0x27 && head[5] === 0x1c) return '7z';
  if (head.length >= 4 && head[0] === 0x52 && head[1] === 0x61 && head[2] === 0x72 && head[3] === 0x21) return 'rar';
  if (head.length >= 4 && head[0] === 0xd6 && head[1] === 0xc3 && head[2] === 0xc4 && head[3] === 0x00) return 'vcdiff';
  return null;
}
/* Made by Crumbs + 21kid */
