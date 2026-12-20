import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  authMode,
  checkSetupCode,
  createSession,
  deleteAllSessions,
  deleteSession,
  hashPassword,
  isOwner,
  loginLimiter,
  MIN_PASSWORD,
  readCookie,
  SESSION_COOKIE,
  sessionCookie,
  verifyPassword,
} from '../auth.js';
import type { Config } from '../config.js';
import { type Db, type User, userFor } from '../db.js';
import { getSetting, setSetting } from '../settings.js';

export interface AuthDeps {
  db: Db;
  cfg: Config;
}

const isHttps = (req: FastifyRequest) => req.protocol === 'https';

/** Sign-in, sign-out, password change and first-run setup. The onRequest hook in server.ts leaves these routes open. */
export function registerAuth(app: FastifyInstance, { db, cfg }: AuthDeps): void {
  const mode = authMode(cfg);
  const accountExists = () => Boolean(db.prepare('SELECT 1 FROM users WHERE password_hash IS NOT NULL').get());

  app.get('/api/auth/state', async (req) => {
    const user = (req.user as User | null) ?? null;
    return {
      mode,
      setupNeeded: mode === 'builtin' && !getSetting(db, 'setup_done') && !accountExists(),
      signedIn: Boolean(user),
      isOwner: user ? isOwner(db, cfg, user) : false,
    };
  });

  if (mode === 'access') return;

  const credentials = z.object({ email: z.string().trim().toLowerCase().max(200).regex(/^[^@\s]+@[^@\s]+$/), password: z.string().max(500) });

  app.post('/api/setup/account', async (req, reply) => {
    const body = credentials.extend({ code: z.string().max(40) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Enter an email and a password' });
    if (accountExists() || !checkSetupCode(db, body.data.code)) return reply.code(403).send({ error: 'That setup code is not right' });
    if (body.data.password.length < MIN_PASSWORD) return reply.code(400).send({ error: `Use at least ${MIN_PASSWORD} characters` });
    const hash = await hashPassword(body.data.password);
    const user = userFor(db, body.data.email);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
      setSetting(db, 'setup_done', '1');
      setSetting(db, 'setup_code_hash', null);
    })();
    reply.header('set-cookie', sessionCookie(createSession(db, user.id), isHttps(req)));
    return { ok: true };
  });

  app.post('/api/auth/login', async (req, reply) => {
    // Count the attempt before checking the password, so a burst of parallel tries can't slip past the limit.
    if (!loginLimiter.hit(req.ip)) return reply.code(429).send({ error: 'Too many tries. Wait 15 minutes.' });
    const body = credentials.safeParse(req.body);
    const user = body.success ? (db.prepare('SELECT * FROM users WHERE email = ? AND password_hash IS NOT NULL').get(body.data.email) as User | undefined) : undefined;
    const ok = Boolean(user && body.success && (await verifyPassword(body.data.password, user.password_hash!)));
    if (!ok || !user) return reply.code(401).send({ error: 'Wrong email or password' });
    loginLimiter.reset(req.ip);
    reply.header('set-cookie', sessionCookie(createSession(db, user.id), isHttps(req)));
    return { ok: true };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (token) deleteSession(db, token);
    reply.header('set-cookie', sessionCookie(null, isHttps(req)));
    return { ok: true };
  });

  app.post('/api/auth/password', async (req, reply) => {
    const user = req.user as User | null;
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (!user || !token) return reply.code(401).send({ error: 'Not signed in' });
    const body = z.object({ current: z.string().max(500), next: z.string().max(500) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Enter both passwords' });
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id) as { password_hash: string | null };
    if (!row.password_hash || !(await verifyPassword(body.data.current, row.password_hash))) return reply.code(403).send({ error: 'Your current password is not right' });
    if (body.data.next.length < MIN_PASSWORD) return reply.code(400).send({ error: `Use at least ${MIN_PASSWORD} characters` });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(body.data.next), user.id);
    deleteAllSessions(db, user.id, token);
    return { ok: true };
  });
}
