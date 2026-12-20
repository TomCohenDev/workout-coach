import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { userFor } from './db.js';
import { appendSessionNote, applyLog, sessionFor } from './log/apply.js';
import { parsedLogSchema } from './log/parse.js';
import { saveMessage } from './log/handle.js';

/** The folder of seed workouts, only when SEED_DIR is set (Tom's own deploy); other copies start empty. */
export function seedDirFrom(cfg: Config): string | null {
  return cfg.SEED_DIR ?? null;
}

/**
 * Workouts Tom told Claude about before the app was live (assets/seed/*.json). Each file is applied once, to the
 * first owner, as if it had been logged in the chat.
 */
export function applySeeds(db: Db, ownerEmail: string | undefined, dir: string): number {
  if (!ownerEmail || !existsSync(dir)) return 0;
  const user = userFor(db, ownerEmail);
  let applied = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const seed = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as { id: string; date: string; text: string; notes?: string; entries: unknown[] };
    if (db.prepare('SELECT 1 FROM seeds WHERE id = ?').get(seed.id)) continue;
    const parsed = parsedLogSchema.parse({ kind: 'log', date_offset_days: 0, entries: seed.entries, reply: 'Logged ✓' });
    db.transaction(() => {
      const msg = saveMessage(db, user.id, { role: 'user', channel: 'log', text: seed.text, status: 'done', for_date: seed.date, parsed });
      const r = applyLog(db, user.id, msg.id, parsed, seed.date);
      for (const [i, e] of (seed.entries as { library_id?: string }[]).entries()) {
        const ex = r.added[i]?.exercise;
        if (e.library_id && ex && !ex.library_id) db.prepare('UPDATE exercises SET library_id = ? WHERE id = ?').run(e.library_id, ex.id);
      }
      if (seed.notes) appendSessionNote(db, sessionFor(db, user.id, seed.date), seed.notes);
      db.prepare('INSERT INTO seeds (id) VALUES (?)').run(seed.id);
    })();
    applied++;
  }
  return applied;
}
