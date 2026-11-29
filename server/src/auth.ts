/**
 * Accounts and sessions for the community server.
 *
 *  - Passwords: scrypt with a random 16-byte salt ("scrypt$N$r$p$salt$hash"),
 *    compared in constant time.
 *  - Sessions: 32 random bytes (base64url) given to the client once; the
 *    server stores only their SHA-256, so a leaked database contains no
 *    usable tokens. Sessions expire after 30 days.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { ServerDb } from './db';
import { HttpError } from './router';

export type Role = 'user' | 'moderator' | 'admin';

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: Role;
  verified: number;
  bio: string;
  links_json: string;
  avatar_image_id: string | null;
  created_at: string;
}

const N = 16384;
const R = 8;
const P = 1;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, n, r, p, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(password, Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export function createSession(db: ServerDb, userId: string): string {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  db.run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', hashToken(token), userId, now.toISOString(), new Date(now.getTime() + 30 * 86400_000).toISOString());
  return token;
}

export function userFromRequest(db: ServerDb, req: IncomingMessage): UserRow | null {
  const header = String(req.headers.authorization ?? '');
  const m = header.match(/^Bearer ([A-Za-z0-9_-]{20,})$/);
  if (!m) return null;
  const row = db.get<UserRow & { expires_at: string }>(
    'SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
    hashToken(m[1])
  );
  if (!row) return null;
  if (row.expires_at < new Date().toISOString()) {
    db.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(m[1]));
    return null;
  }
  return row;
}

export function requireUser(db: ServerDb, req: IncomingMessage): UserRow {
  const u = userFromRequest(db, req);
  if (!u) throw new HttpError(401, 'AUTH_REQUIRED', 'Please sign in.');
  return u;
}

export function requireStaff(db: ServerDb, req: IncomingMessage): UserRow {
  const u = requireUser(db, req);
  if (u.role !== 'moderator' && u.role !== 'admin') throw new HttpError(403, 'FORBIDDEN', 'Only moderators can do that.');
  return u;
}

const RESERVED = /^(admin|administrator|moderator|mod|staff|underune|system|support|official|root|null|undefined)$/i;
const IMPERSONATION = /(underune\s*(team|staff|official)|moderator|administrator|\badmin\b)/i;

export function validateUsername(name: unknown): string {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{3,24}$/.test(name)) {
    throw new HttpError(400, 'INVALID_INPUT', 'Usernames are 3-24 characters: letters, numbers, "_" and "-".');
  }
  if (RESERVED.test(name)) throw new HttpError(400, 'INVALID_INPUT', 'That username is reserved.');
  return name;
}

export function validatePassword(pw: unknown): string {
  if (typeof pw !== 'string' || pw.length < 10 || pw.length > 200) throw new HttpError(400, 'INVALID_INPUT', 'Passwords need at least 10 characters.');
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) throw new HttpError(400, 'INVALID_INPUT', 'Use at least one letter and one number in your password.');
  return pw;
}

/** Display names may not copy another creator's username or pose as staff. */
export function validateDisplayName(db: ServerDb, name: unknown, self: { id: string; username: string; role: Role } | null): string {
  if (typeof name !== 'string') throw new HttpError(400, 'INVALID_INPUT', 'Choose a display name.');
  const clean = name.trim().replace(/\s+/g, ' ');
  if (clean.length < 2 || clean.length > 40) throw new HttpError(400, 'INVALID_INPUT', 'Display names are 2-40 characters.');
  if (/[\u0000-\u001f<>]/.test(clean)) throw new HttpError(400, 'INVALID_INPUT', 'That display name contains characters that are not allowed.');
  const isStaff = self?.role === 'admin' || self?.role === 'moderator';
  if (!isStaff && IMPERSONATION.test(clean)) throw new HttpError(400, 'INVALID_INPUT', 'Display names cannot claim to be staff.');
  const clash = db.get<{ id: string }>('SELECT id FROM users WHERE (username = ? COLLATE NOCASE OR display_name = ? COLLATE NOCASE) AND id != ?', clean, clean, self?.id ?? '');
  if (clash) throw new HttpError(409, 'CONFLICT', 'Another creator already uses that name.');
  return clean;
}
/* Made by Crumbs + 21kid */
