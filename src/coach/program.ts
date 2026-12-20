import { type Db, json } from '../db.js';
import { mergeTargets, type TargetInput } from './targets.js';

export interface Program {
  id: number;
  split: string;
  block_start: string;
  block_weeks: number;
  weeks: unknown;
  status: 'active' | 'past';
  muscle_targets?: Record<string, TargetInput>;
}

export function activeProgram(db: Db, userId: number): Program | null {
  const r = db.prepare("SELECT * FROM programs WHERE user_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1").get(userId) as (Omit<Program, 'weeks'> & { weeks: string }) | undefined;
  if (!r) return null;
  const w = json.parse<unknown>(r.weeks, null) as { weeks?: unknown; muscle_targets?: Program['muscle_targets'] } | unknown[] | null;
  // weeks is stored as { weeks, muscle_targets } (older rows: just the weeks)
  if (w && !Array.isArray(w) && typeof w === 'object' && 'weeks' in w) return { ...r, weeks: w.weeks, muscle_targets: w.muscle_targets };
  return { ...r, weeks: w };
}

export function saveProgram(db: Db, userId: number, p: { split: string; block_weeks: number; weeks: unknown; muscle_targets?: Program['muscle_targets'] }, blockStart: string): void {
  db.transaction(() => {
    db.prepare("UPDATE programs SET status = 'past' WHERE user_id = ? AND status = 'active'").run(userId);
    db.prepare('INSERT INTO programs (user_id, split, block_start, block_weeks, weeks) VALUES (?,?,?,?,?)').run(userId, p.split, blockStart, p.block_weeks, JSON.stringify({ weeks: p.weeks, muscle_targets: p.muscle_targets ?? {} }));
    // Targets live in their own store and merge: a new block that leaves some out keeps them.
    if (p.muscle_targets) mergeTargets(db, userId, p.muscle_targets);
  })();
}
