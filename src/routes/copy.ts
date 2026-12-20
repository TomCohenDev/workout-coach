import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { setAgentConfig } from '../ai/agent.js';
import { askClaude, ClaudeError, claudeConfigured } from '../ai/claude.js';
import { isOwner } from '../auth.js';
import type { Config } from '../config.js';
import type { Db, User } from '../db.js';
import { copySettings, getSetting, setSetting } from '../settings.js';
import { setTimeZone } from '../time.js';

export interface CopyDeps {
  db: Db;
  cfg: Config;
  /** After the timezone or hours change (apply the timezone, move the coach's schedule). */
  onChange?: () => void;
}

function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Settings of this copy of the app: the Claude connection, timezone, coach hours and model. Only the owner changes
 * them. The saved Claude token is passed to Claude Code and never sent back by any route.
 */
export function registerCopy(app: FastifyInstance, { db, cfg, onChange }: CopyDeps): void {
  const envToken = () => process.env.CLAUDE_CODE_OAUTH_TOKEN || null;
  setAgentConfig({ token: () => envToken() ?? getSetting(db, 'claude_token'), model: () => copySettings(db, cfg).model });

  const ownerOnly = (req: FastifyRequest, reply: FastifyReply) => {
    if (!isOwner(db, cfg, req.user as User)) {
      reply.code(403).send({ error: 'Only the owner of this copy can change this' });
      return false;
    }
    return true;
  };

  app.get('/api/copy', async (req) => {
    const s = copySettings(db, cfg);
    const saved = getSetting(db, 'claude_token');
    return {
      ...s,
      claude: {
        connected: Boolean(envToken() || saved),
        source: envToken() ? 'env' : saved ? 'saved' : null,
        savedAt: envToken() ? null : getSetting(db, 'claude_token_saved_at'),
      },
      isOwner: isOwner(db, cfg, req.user as User),
    };
  });

  const patch = z
    .object({
      timezone: z.string().max(80).refine(validZone),
      coachHour: z.number().int().min(0).max(23),
      reviewHour: z.number().int().min(0).max(23),
      model: z.enum(['opus', 'sonnet']),
    })
    .partial()
    .strict();

  app.put('/api/copy', async (req, reply) => {
    if (!ownerOnly(req, reply)) return;
    const body = patch.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Check the values' });
    const { locked } = copySettings(db, cfg);
    const b = body.data;
    if ((b.timezone !== undefined && locked.timezone) || (b.coachHour !== undefined && locked.coachHour) || (b.reviewHour !== undefined && locked.reviewHour))
      return reply.code(409).send({ error: 'Set by the server' });
    db.transaction(() => {
      if (b.timezone !== undefined) setSetting(db, 'timezone', b.timezone);
      if (b.coachHour !== undefined) setSetting(db, 'coach_hour', String(b.coachHour));
      if (b.reviewHour !== undefined) setSetting(db, 'review_hour', String(b.reviewHour));
      if (b.model !== undefined) setSetting(db, 'model', b.model);
    })();
    if (b.timezone !== undefined || b.coachHour !== undefined || b.reviewHour !== undefined) {
      setTimeZone(copySettings(db, cfg).timezone);
      onChange?.();
    }
    return { ok: true };
  });

  app.put('/api/copy/claude-token', async (req, reply) => {
    if (!ownerOnly(req, reply)) return;
    if (envToken()) return reply.code(409).send({ error: 'Set by the server' });
    const body = z.object({ token: z.string().max(4000) }).safeParse(req.body);
    const token = body.success ? body.data.token.trim() : '';
    if (!token) return reply.code(400).send({ error: 'Paste the token from claude setup-token' });
    setSetting(db, 'claude_token', token);
    setSetting(db, 'claude_token_saved_at', new Date().toISOString());
    return { ok: true };
  });

  app.delete('/api/copy/claude-token', async (req, reply) => {
    if (!ownerOnly(req, reply)) return;
    setSetting(db, 'claude_token', null);
    setSetting(db, 'claude_token_saved_at', null);
    return { ok: true };
  });

  app.post('/api/copy/claude-test', async (req, reply) => {
    if (!ownerOnly(req, reply)) return;
    if (!claudeConfigured()) return { ok: false, error: 'Not connected' };
    try {
      await askClaude({
        purpose: 'connection-test',
        system: 'Reply with the JSON {"ok": true}.',
        prompt: 'ok',
        schema: z.object({ ok: z.literal(true) }),
        model: 'sonnet',
        timeoutMs: 60_000,
      });
      return { ok: true };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/timed out/i.test(msg)) return { ok: false, error: "Claude didn't answer in time" };
      return { ok: false, error: e instanceof ClaudeError ? msg : 'Something went wrong' };
    }
  });
}
