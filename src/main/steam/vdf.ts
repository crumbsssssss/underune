/**
 * Parser for Valve's text "KeyValues" format (VDF), used by Steam for
 * libraryfolders.vdf and appmanifest_<appid>.acf files. Example:
 *
 *   "AppState"
 *   {
 *       "appid"      "391540"
 *       "installdir" "Undertale"
 *   }
 *
 * Grammar: a file is a list of key/value pairs; a value is either a string
 * or a { ... } block of more pairs. Strings may be quoted (with \" \\ \n \t
 * escapes) or bare. "//" starts a comment. "[$WIN32]"-style conditions after
 * a value are ignored.
 */

export type VdfValue = string | VdfObject;
export interface VdfObject {
  [key: string]: VdfValue;
}

export class VdfParseError extends Error {
  constructor(message: string, readonly position: number) {
    super(`${message} (at character ${position})`);
    this.name = 'VdfParseError';
  }
}

type Token = { type: 'string'; value: string; pos: number } | { type: 'open' | 'close'; pos: number } | { type: 'cond'; pos: number };

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '﻿') {
      i++;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
    } else if (ch === '{') {
      tokens.push({ type: 'open', pos: i++ });
    } else if (ch === '}') {
      tokens.push({ type: 'close', pos: i++ });
    } else if (ch === '[') {
      const start = i;
      while (i < n && text[i] !== ']') i++;
      if (i >= n) throw new VdfParseError('Unterminated condition', start);
      i++;
      tokens.push({ type: 'cond', pos: start });
    } else if (ch === '"') {
      const start = i++;
      let value = '';
      for (;;) {
        if (i >= n) throw new VdfParseError('Unterminated string', start);
        const c = text[i];
        if (c === '\\' && i + 1 < n) {
          const next = text[i + 1];
          value += next === 'n' ? '\n' : next === 't' ? '\t' : next;
          i += 2;
        } else if (c === '"') {
          i++;
          break;
        } else {
          value += c;
          i++;
        }
      }
      tokens.push({ type: 'string', value, pos: start });
    } else {
      const start = i;
      while (i < n && !/[\s{}"]/.test(text[i])) i++;
      tokens.push({ type: 'string', value: text.slice(start, i), pos: start });
    }
  }
  return tokens;
}

export function parseVdf(text: string): VdfObject {
  const tokens = tokenize(text);
  let p = 0;

  const parseBlock = (nested: boolean, openPos: number): VdfObject => {
    const obj: VdfObject = {};
    for (;;) {
      const t = tokens[p];
      if (!t) {
        if (nested) throw new VdfParseError('Missing closing brace', openPos);
        return obj;
      }
      if (t.type === 'close') {
        if (!nested) throw new VdfParseError('Unexpected closing brace', t.pos);
        p++;
        return obj;
      }
      if (t.type === 'cond') {
        p++;
        continue;
      }
      if (t.type !== 'string') throw new VdfParseError('Expected a key', t.pos);
      const key = t.value;
      p++;
      const v = tokens[p];
      if (!v) throw new VdfParseError(`Missing value for "${key}"`, t.pos);
      if (v.type === 'open') {
        p++;
        obj[key] = parseBlock(true, v.pos);
      } else if (v.type === 'string') {
        p++;
        obj[key] = v.value;
      } else {
        throw new VdfParseError(`Unexpected token after "${key}"`, v.pos);
      }
      if (tokens[p]?.type === 'cond') p++;
    }
  };

  return parseBlock(false, 0);
}

/** Case-insensitive key lookup (Steam is inconsistent: "installdir" vs "InstallDir"). */
export function vdfGet(obj: VdfObject | undefined, key: string): VdfValue | undefined {
  if (!obj) return undefined;
  if (key in obj) return obj[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(obj)) if (k.toLowerCase() === lower) return obj[k];
  return undefined;
}

export const vdfString = (obj: VdfObject | undefined, key: string): string | undefined => {
  const v = vdfGet(obj, key);
  return typeof v === 'string' ? v : undefined;
};

export const vdfObject = (obj: VdfObject | undefined, key: string): VdfObject | undefined => {
  const v = vdfGet(obj, key);
  return v && typeof v === 'object' ? v : undefined;
};
/* Made by Crumbs + 21kid */
