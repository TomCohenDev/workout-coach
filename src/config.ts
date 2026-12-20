import { z } from 'zod';

const schema = z.object({
  DATA_DIR: z.string().default('./data'),
  PORT: z.coerce.number().default(8080),
  HOST: z.string().default('127.0.0.1'),
  OWNER_EMAILS: z.string().default('').transform((s) => s.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)),
  KITSHN_ACCESS_TEAM_DOMAIN: z.string().optional(),
  KITSHN_ACCESS_AUDIENCES: z.string().optional(),
  /** Set on the server to fix these (the app then shows them read-only); otherwise they come from the app's settings. */
  TZ_NAME: z.string().min(1).optional(),
  COACH_HOUR: z.coerce.number().int().min(0).max(23).optional(),
  /** Evening review of the day's training (local time). */
  REVIEW_HOUR: z.coerce.number().int().min(0).max(23).optional(),
  CLAUDE_BIN: z.string().default('claude'),
  DEV_USER_EMAIL: z.string().optional(),
  WEB_DIR: z.string().default('./web/dist'),
  /** Fastify trustProxy: which proxies' X-Forwarded-* headers count. Default: loopback and private ranges. */
  TRUST_PROXY: z.string().optional(),
  /** A folder of seed workouts applied once to the owner (set only by a deploy that has them). */
  SEED_DIR: z.string().min(1).optional(),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  return schema.parse(env);
}
