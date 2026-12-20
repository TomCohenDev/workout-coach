import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Config } from './config.js';

export type AccessCheck = (headers: Record<string, string | string[] | undefined>, remoteIp: string) => Promise<{ email: string } | null>;

/**
 * Who is calling. Behind kitshn, Cloudflare Access puts a signed JWT on every request (K-822); this checks it again
 * in the app. Without Access settings, the app's own sign-in is used (server.ts); this check then only lets loopback
 * callers in as DEV_USER_EMAIL, when that is set (local development).
 */
export function createAccessCheck(cfg: Config): AccessCheck {
  const team = cfg.KITSHN_ACCESS_TEAM_DOMAIN?.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const audiences = (cfg.KITSHN_ACCESS_AUDIENCES ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const jwks = team ? createRemoteJWKSet(new URL(`https://${team}/cdn-cgi/access/certs`)) : null;

  return async (headers, remoteIp) => {
    if (!jwks || !audiences.length) {
      // Local development only: a self-hosted copy behind a proxy on the same machine sees every request as loopback,
      // so this shortcut needs DEV_USER_EMAIL set explicitly.
      if (!cfg.DEV_USER_EMAIL) return null;
      const local = remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === '::ffff:127.0.0.1';
      return local ? { email: cfg.DEV_USER_EMAIL.toLowerCase() } : null;
    }
    const jwt = String(headers['cf-access-jwt-assertion'] ?? '');
    if (!jwt) return null;
    try {
      const { payload } = await jwtVerify(jwt, jwks, { issuer: `https://${team}`, audience: audiences });
      return typeof payload.email === 'string' ? { email: payload.email.toLowerCase() } : null;
    } catch {
      return null;
    }
  };
}
