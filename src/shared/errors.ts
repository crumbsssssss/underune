/**
 * Structured errors. Electron IPC only transfers an Error's message, so the
 * main process wraps every failure into a plain `ErrorInfo` object and the
 * UI turns it back into an `UnderuneError` with the same code.
 */

export type ErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'GAME_NOT_INSTALLED'
  | 'GAME_FILES_MISSING'
  | 'CHAPTER_UNAVAILABLE'
  | 'ALREADY_RUNNING'
  | 'INSTANCE_BUSY'
  | 'INSTANCE_RUNNING'
  | 'SAVE_CONFLICT'
  | 'STEAM_NOT_RUNNING'
  | 'UNSAFE_ARCHIVE'
  | 'UNSUPPORTED_FORMAT'
  | 'MISSING_DEPENDENCY'
  | 'INCOMPATIBLE'
  | 'PATCH_MISMATCH'
  | 'CHECKSUM_MISMATCH'
  | 'DOWNLOAD_FAILED'
  | 'NETWORK'
  | 'SOURCE_UNAVAILABLE'
  | 'AUTH_REQUIRED'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'CANCELLED'
  | 'IO'
  | 'INTERNAL';

export interface ErrorInfo {
  code: ErrorCode;
  message: string;
  /** Extra troubleshooting text shown under the message. */
  hint?: string;
  details?: Record<string, unknown>;
}

export class UnderuneError extends Error {
  readonly code: ErrorCode;
  readonly hint?: string;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, opts: { hint?: string; details?: Record<string, unknown>; cause?: unknown } = {}) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = 'UnderuneError';
    this.code = code;
    this.hint = opts.hint;
    this.details = opts.details;
  }

  toInfo(): ErrorInfo {
    return { code: this.code, message: this.message, hint: this.hint, details: this.details };
  }
}

export function toErrorInfo(err: unknown): ErrorInfo {
  if (err instanceof UnderuneError) return err.toInfo();
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string') {
    const e = err as NodeJS.ErrnoException;
    if (e.code === 'ENOSPC') return { code: 'IO', message: 'There is not enough free disk space to finish this operation.' };
    if (e.code === 'EACCES' || e.code === 'EPERM')
      return { code: 'IO', message: 'Underune does not have permission to change a file.', hint: e.path ? `File: ${e.path}` : undefined };
    if (e.code === 'EBUSY') return { code: 'IO', message: 'A file is in use by another program (is the game still running?).', hint: e.path };
    if (e.code === 'ENOENT') return { code: 'NOT_FOUND', message: 'A required file or folder could not be found.', hint: e.path };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { code: 'INTERNAL', message: message || 'Something went wrong.' };
}

export const isCancelled = (err: unknown): boolean =>
  (err instanceof UnderuneError && err.code === 'CANCELLED') ||
  (err instanceof Error && (err.name === 'AbortError' || (err as { code?: string }).code === 'ABORT_ERR'));
/* Made by Crumbs + 21kid */
