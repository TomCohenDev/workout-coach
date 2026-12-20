import type { Db } from '../db.js';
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
  why?: string;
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
  const program = activeProgram(db, userId) as { muscle_targets?: Record<string, { min: number; max: number; why?: string }> } | null;
  for (const [m, t] of Object.entries(program?.muscle_targets ?? {})) {
    if (typeof t?.min !== 'number' || typeof t?.max !== 'number') continue;
    const key = m.toLowerCase();
    out[key] = { min: t.min, max: t.max, basis: out[key]?.basis ?? 'practice', source: 'coach', why: t.why };
  }
  return out;
}
