import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import type { AccessCheck } from './access.js';
import { authMode, readCookie, SESSION_COOKIE, sessionUser } from './auth.js';
import type { Config } from './config.js';
import { type Db, type User, userFor } from './db.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: User;
  }
}

export interface ServerDeps {
  cfg: Config;
  db: Db;
  access: AccessCheck;
  /** Called with the signed-in user on every request (e.g. to apply seeds to the first one). */
  onUser?: (user: User) => void;
}

export async function buildServer(deps: ServerDeps): Promise<FastifyInstance> {
  const { cfg, db, access } = deps;
  const app = Fastify({
    logger: false,
    bodyLimit: 1024 * 1024,
    // X-Forwarded-For/-Proto count only from a proxy on this machine; TRUST_PROXY widens it (e.g. a proxy container).
    trustProxy: cfg.TRUST_PROXY ?? 'loopback',
  });
  app.decorateRequest('user', null as unknown as User);
  const mode = authMode(cfg);

  app.get('/health', async () => ({ ok: true }));

  /**
   * Routes a signed-out browser may reach: health, sign-in/setup, and the web app itself (it holds no user data).
   * Decided on the matched route, never the raw URL, so "/%61pi/today" can't pass as a web page.
   */
  const open = (req: FastifyRequest) => {
    const route = req.routeOptions.url;
    if (route === '/health' || route?.startsWith('/api/auth/') || route?.startsWith('/api/setup/')) return true;
    if (mode !== 'builtin' || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
    // No route matched: the not-found handler serves the web app's index.html or a 404, never data. An unknown API
    // path still answers "not signed in", as before.
    if (route === undefined) return !req.url.startsWith('/api/') && !req.url.startsWith('/media/');
    return route === '/*' || route === '/';
  };

  app.addHook('onRequest', async (req, reply) => {
    if (req.url === '/health') return;
    let user: User | null = null;
    if (mode === 'builtin') {
      const token = readCookie(req.headers.cookie, SESSION_COOKIE);
      if (token) user = sessionUser(db, token);
    }
    if (!user) {
      const who = await access(req.headers, req.ip);
      if (who) {
        const owners = cfg.OWNER_EMAILS;
        const devLocal = mode === 'builtin' && who.email === cfg.DEV_USER_EMAIL;
        // OWNER_EMAILS empty: Cloudflare Access is the gate (the kitshn card is shared only with Tom's circle).
        if (!devLocal && owners.length && !owners.includes(who.email)) {
          if (open(req)) return;
          return reply.code(403).send({ error: 'This app is private' });
        }
        user = userFor(db, who.email);
      }
    }
    if (!user) {
      if (open(req)) return;
      return reply.code(401).send({ error: 'Not signed in' });
    }
    req.user = user;
    deps.onUser?.(req.user);
  });

  return app;
}
