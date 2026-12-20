import { ClaudeError } from '../ai/claude.js';
import type { Db } from '../db.js';
import { isInFlight, type MessageRow, notifyLateQuestion, processMessage } from './handle.js';

let running = false;

/** Re-parses log messages saved while Claude was unavailable, oldest first. Stops at the first Claude failure. */
export async function processBacklog(db: Db): Promise<number> {
  if (running) return 0;
  running = true;
  let done = 0;
  try {
    const pending = db.prepare("SELECT * FROM messages WHERE status = 'pending' AND role = 'user' AND channel = 'log' ORDER BY id").all() as MessageRow[];
    for (const m of pending) {
      if (isInFlight(m.id)) continue;
      try {
        const r = await processMessage(db, m);
        if (r.type === 'question' || r.askCoach) notifyLateQuestion(m, r.type === 'question');
        if (r.type !== 'duplicate') done++;
      } catch (e) {
        if (e instanceof ClaudeError && e.unavailable) break;
        db.prepare("UPDATE messages SET status = 'failed' WHERE id = ?").run(m.id);
      }
    }
  } finally {
    running = false;
  }
  return done;
}

export function pendingCount(db: Db, userId: number): number {
  return (db.prepare("SELECT COUNT(*) n FROM messages WHERE user_id = ? AND status = 'pending'").get(userId) as { n: number }).n;
}
