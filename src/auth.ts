import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import type { Config } from './config.js';
import type { Db, User } from './db.js';
import { getSetting, setSetting } from './settings.js';

export type AuthMode = 'access' | 'builtin';

/** Access when kitshn/Cloudflare Access is configured (a deploy behind Access); otherwise the app's own sign-in. */
export function authMode(cfg: Config): AuthMode {
  return cfg.KITSHN_ACCESS_TEAM_DOMAIN && cfg.KITSHN_ACCESS_AUDIENCES ? 'access' : 'builtin';
}

const SESSION_DAYS = 90;
const DAY = 86_400_000;
export const SESSION_COOKIE = 'workout_session';
export const MIN_PASSWORD = 10;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

function scryptAsync(pw: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(pw, salt, 64, (err, key) => (err ? reject(err) : resolve(key))));
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw, salt);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scryptAsync(pw, Buffer.from(salt, 'base64'));
  return got.length === want.length && timingSafeEqual(got, want);
}

/** A new session for this user; returns the raw token (only its hash is stored). */
export function createSession(db: Db, userId: number): string {
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha256(token), userId, Date.now() + SESSION_DAYS * DAY);
  return token;
}

/** The user of a live session, extending it on use. */
export function sessionUser(db: Db, token: string): User | null {
  const hash = sha256(token);
  const row = db.prepare('SELECT user_id, expires_at FROM auth_sessions WHERE token_hash = ?').get(hash) as { user_id: number; expires_at: number } | undefined;
  if (!row) return null;
  const now = Date.now();
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  if (row.expires_at - now < (SESSION_DAYS - 1) * DAY) db.prepare('UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?').run(now + SESSION_DAYS * DAY, hash);
  return (db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id) as User | undefined) ?? null;
}

export function deleteSession(db: Db, token: string): void {
  db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(sha256(token));
}

/** Signs a user out everywhere, or everywhere but the session `except`. */
export function deleteAllSessions(db: Db, userId: number, except?: string): void {
  if (except) db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?').run(userId, sha256(except));
  else db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId);
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Until setup is done, a fresh one-time code for the setup screen (printed in the server log), so a stranger who
 * reaches a new copy first can't claim it. Null once set up, and always null in Access mode.
 */
export function ensureSetupCode(db: Db, cfg?: Config): string | null {
  if (cfg && authMode(cfg) === 'access') return null;
  if (getSetting(db, 'setup_done')) return null;
  const pick = () => Array.from({ length: 4 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
  const code = `${pick()}-${pick()}`;
  setSetting(db, 'setup_code_hash', sha256(code));
  return code;
}

export function checkSetupCode(db: Db, code: string): boolean {
  if (getSetting(db, 'setup_done')) return false;
  const want = getSetting(db, 'setup_code_hash');
  if (!want) return false;
  const got = sha256(code.trim().toUpperCase());
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/** Who may change copy-wide settings (Claude token, timezone, hours, model). */
export function isOwner(db: Db, cfg: Config, user: User): boolean {
  if (authMode(cfg) === 'builtin') return Boolean(user.password_hash);
  if (cfg.OWNER_EMAILS[0]) return user.email === cfg.OWNER_EMAILS[0];
  const first = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get() as { id: number } | undefined;
  return first?.id === user.id;
}

/** At most `max` failed logins per address per window. */
function makeLimiter(max = 10, windowMs = 15 * 60_000) {
  const fails = new Map<string, number[]>();
  const recent = (ip: string) => {
    const now = Date.now();
    const list = (fails.get(ip) ?? []).filter((t) => now - t < windowMs);
    if (list.length) fails.set(ip, list);
    else fails.delete(ip);
    return list;
  };
  return {
    /** Counts a failure; false when this address was already over the limit. */
    hit(ip: string): boolean {
      const list = recent(ip);
      if (list.length >= max) return false;
      fails.set(ip, [...list, Date.now()]);
      return true;
    },
    blocked(ip: string): boolean {
      return recent(ip).length >= max;
    },
    reset(ip: string): void {
      fails.delete(ip);
    },
  };
}
export const loginLimiter = makeLimiter();

export function readCookie(header: string | string[] | undefined, name: string): string | null {
  const raw = Array.isArray(header) ? header.join(';') : (header ?? '');
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function sessionCookie(token: string | null, secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=${token ?? ''}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', token ? `Max-Age=${SESSION_DAYS * 86_400}` : 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
