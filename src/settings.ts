import type { Config } from './config.js';
import type { Db } from './db.js';

/** Copy-wide settings saved in the database. Env vars, when set, win over them (see copySettings). */
export type SettingKey =
  | 'setup_done'
  | 'setup_code_hash'
  | 'claude_token'
  | 'claude_token_saved_at'
  | 'timezone'
  | 'coach_hour'
  | 'review_hour'
  | 'model';

export type Model = 'opus' | 'sonnet';

export interface CopySettings {
  timezone: string;
  coachHour: number;
  reviewHour: number;
  model: Model;
  /** true: set by an env var on the server, read-only in the app. */
  locked: { timezone: boolean; coachHour: boolean; reviewHour: boolean; claudeToken: boolean };
}

export function getSetting(db: Db, key: SettingKey): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSetting(db: Db, key: SettingKey, value: string | null): void {
  if (value === null) db.prepare('DELETE FROM settings WHERE key = ?').run(key);
  else
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')").run(
      key,
      value,
    );
}

function hour(saved: string | null, fallback: number): number {
  const n = Number(saved);
  return saved !== null && Number.isInteger(n) && n >= 0 && n <= 23 ? n : fallback;
}

export function copySettings(db: Db, cfg: Config, env: Record<string, string | undefined> = process.env): CopySettings {
  const savedModel = getSetting(db, 'model');
  return {
    timezone: cfg.TZ_NAME ?? getSetting(db, 'timezone') ?? 'UTC',
    coachHour: cfg.COACH_HOUR ?? hour(getSetting(db, 'coach_hour'), 5),
    reviewHour: cfg.REVIEW_HOUR ?? hour(getSetting(db, 'review_hour'), 21),
    model: savedModel === 'sonnet' ? 'sonnet' : 'opus',
    locked: {
      timezone: cfg.TZ_NAME !== undefined,
      coachHour: cfg.COACH_HOUR !== undefined,
      reviewHour: cfg.REVIEW_HOUR !== undefined,
      claudeToken: Boolean(env.CLAUDE_CODE_OAUTH_TOKEN),
    },
  };
}
