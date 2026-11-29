/**
 * Logging.
 *
 * - Every line goes to logs/underune-YYYY-MM-DD.log (14 days are kept).
 * - The last 2000 entries are kept in memory for the in-app log viewer.
 * - Secrets are redacted BEFORE anything is written: object keys that look
 *   like passwords/tokens and "Bearer ..." strings never reach the disk.
 */
import { appendFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { LogEntry } from '@shared/types';

type Level = LogEntry['level'];
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY = /pass(word)?|token|secret|authorization|cookie|session|api[-_]?key|credential/i;
const BEARER = /(bearer\s+)[a-z0-9._~+/=-]{8,}/gi;
const TOKEN_LIKE = /\b(tok|sess)_[a-z0-9]{16,}\b/gi;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[depth]';
  if (typeof value === 'string') return value.replace(BEARER, '$1[redacted]').replace(TOKEN_LIKE, '[redacted]');
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: redact(value.message, depth + 1), stack: value.stack };
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
    return out;
  }
  return value;
}

export interface Logger {
  debug(message: string, meta?: unknown): void;
  info(message: string, meta?: unknown): void;
  warn(message: string, meta?: unknown): void;
  error(message: string, meta?: unknown): void;
  child(scope: string): Logger;
}

export class LogSink {
  private ring: LogEntry[] = [];
  private level: Level = 'info';
  private readonly maxRing = 2000;

  constructor(private readonly dir: string | null, private readonly echo = false) {
    if (dir) this.prune();
  }

  setLevel(level: Level): void {
    this.level = level;
  }

  write(level: Level, scope: string, message: string, meta?: unknown): void {
    if (ORDER[level] < ORDER[this.level]) return;
    const at = new Date().toISOString();
    const safeMessage = redact(message) as string;
    let line = `${at} [${level.toUpperCase()}] [${scope}] ${safeMessage}`;
    if (meta !== undefined) {
      try {
        line += ' ' + JSON.stringify(redact(meta));
      } catch {
        line += ' [unserializable meta]';
      }
    }
    this.ring.push({ at, level, scope, message: line.slice(at.length + 1) });
    if (this.ring.length > this.maxRing) this.ring.splice(0, this.ring.length - this.maxRing);
    if (this.echo) (level === 'error' ? console.error : console.log)(line);
    if (this.dir) {
      try {
        appendFileSync(join(this.dir, `underune-${at.slice(0, 10)}.log`), line + '\n', 'utf8');
      } catch {
        // Logging must never crash the app (e.g. disk full).
      }
    }
  }

  recent(limit: number): LogEntry[] {
    return this.ring.slice(-Math.max(1, Math.min(limit, this.maxRing)));
  }

  private prune(): void {
    try {
      const files = readdirSync(this.dir!).filter((f) => /^underune-\d{4}-\d{2}-\d{2}\.log$/.test(f)).sort();
      for (const f of files.slice(0, Math.max(0, files.length - 14))) rmSync(join(this.dir!, f), { force: true });
    } catch {
      /* ignore */
    }
  }
}

export function createLogger(sink: LogSink, scope = 'app'): Logger {
  return {
    debug: (m, meta) => sink.write('debug', scope, m, meta),
    info: (m, meta) => sink.write('info', scope, m, meta),
    warn: (m, meta) => sink.write('warn', scope, m, meta),
    error: (m, meta) => sink.write('error', scope, m, meta),
    child: (child) => createLogger(sink, `${scope}:${child}`)
  };
}

/** A logger that discards everything (used by unit tests). */
export const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silentLogger
};
/* Made by Crumbs + 21kid */
