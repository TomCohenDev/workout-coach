import { z } from 'zod';
import type { Db } from '../db.js';
import { canonicalMuscle, isPart, knownMuscle } from '../muscles.js';
import { activeProgram } from './program.js';

/**
 * Weekly hard-set targets per muscle, counted fractionally (direct set = 1, indirect = 0.5; Pelland et al.).
 * Major muscles default to the evidence-based ~10-20 band. Small muscles have no good per-muscle evidence: a light
 * suggested range from coaching practice, marked as such. The coach sets personal targets in the program
 * (lagging muscles high in the range, strong ones at maintenance), and those win.
 */
export interface MuscleTarget {
  min: number;
  max: number;
  /** evidence: research-backed band. practice: coaching convention only. */
  basis: 'evidence' | 'practice';
  source: 'default' | 'coach';
  /** Rep range the coach suggests for this muscle or part, e.g. "12-20". */
  reps?: string;
  why?: string;
}

/** A target the coach sends: weekly sets (fractional), optional rep range and reason; null removes it. */
export const targetInputSchema = z.object({ min: z.number(), max: z.number(), reps: z.string().optional(), why: z.string().optional() }).nullable();
export type TargetInput = z.infer<typeof targetInputSchema>;

/**
 * Merges coach targets into the user's store: only the keys sent change, null removes one. Keys are whole muscles or
 * parts; unknown names and impossible bands are dropped. Returns the keys stored.
 */
export function mergeTargets(db: Db, userId: number, targets: Record<string, TargetInput | undefined>): string[] {
  const stored: string[] = [];
  db.transaction(() => {
    for (const [name, t] of Object.entries(targets)) {
      const key = canonicalMuscle(name);
      if (!knownMuscle(key) || t === undefined) continue;
      if (t === null) {
        db.prepare('DELETE FROM muscle_targets WHERE user_id = ? AND muscle = ?').run(userId, key);
        continue;
      }
      if (!Number.isFinite(t.min) || !Number.isFinite(t.max) || t.min < 0 || t.min > t.max) continue;
      db.prepare(
        `INSERT INTO muscle_targets (user_id, muscle, min, max, reps, why) VALUES (?,?,?,?,?,?)
         ON CONFLICT (user_id, muscle) DO UPDATE SET min = excluded.min, max = excluded.max, reps = excluded.reps, why = excluded.why, updated_at = datetime('now')`,
      ).run(userId, key, t.min, t.max, t.reps ?? null, t.why ?? null);
      stored.push(key);
    }
  })();
  return stored;
}

const MAJOR = ['chest', 'lats', 'middle back', 'quadriceps', 'hamstrings', 'glutes', 'shoulders', 'biceps', 'triceps', 'calves'];
const MINOR: Record<string, [number, number]> = {
  forearms: [4, 10],
  abdominals: [4, 12],
  adductors: [0, 8],
  abductors: [0, 8],
  traps: [0, 8],
  'lower back': [0, 6],
  neck: [0, 6],
};

export function defaultTargets(): Record<string, MuscleTarget> {
  const out: Record<string, MuscleTarget> = {};
  for (const m of MAJOR) out[m] = { min: 10, max: 20, basis: 'evidence', source: 'default' };
  for (const [m, [min, max]] of Object.entries(MINOR)) out[m] = { min, max, basis: 'practice', source: 'default' };
  return out;
}

export function muscleTargets(db: Db, userId: number): Record<string, MuscleTarget> {
  const out = defaultTargets();
  const count = (db.prepare('SELECT COUNT(*) n FROM muscle_targets WHERE user_id = ?').get(userId) as { n: number }).n;
  // Targets used to live only in the program: copy them into the store once.
  if (!count) {
    const legacy = activeProgram(db, userId)?.muscle_targets;
    if (legacy) mergeTargets(db, userId, legacy);
  }
  const rows = db.prepare('SELECT muscle, min, max, reps, why FROM muscle_targets WHERE user_id = ?').all(userId) as { muscle: string; min: number; max: number; reps: string | null; why: string | null }[];
  for (const r of rows) {
    // Per-part numbers are coaching judgment, not research: always shown as suggested.
    const basis = isPart(r.muscle) ? 'practice' : (out[r.muscle]?.basis ?? 'practice');
    out[r.muscle] = { min: r.min, max: r.max, basis, source: 'coach', ...(r.reps && { reps: r.reps }), ...(r.why && { why: r.why }) };
  }
  return out;
}
