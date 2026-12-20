import { type Db, json } from './db.js';
import { addDays } from './time.js';
import { SPLIT, canonicalMuscle, isPart, notSplitKey, wholeOf } from './muscles.js';

export interface SetLike {
  exercise_id?: number;
  reps: number | null;
  weight_kg: number | null;
  added_weight_kg?: number | null;
}

export interface PR {
  exerciseId: number;
  kind: 'weight' | 'e1rm';
  value: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Estimated one-rep max, Epley formula. */
export function e1rm(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0;
  if (reps === 1) return weightKg;
  return round1(weightKg * (1 + reps / 30));
}

const load = (s: SetLike) => (s.weight_kg ?? 0) + (s.added_weight_kg ?? 0);

export function setVolume(s: SetLike): number {
  return (s.reps ?? 0) * load(s);
}

/**
 * New PRs among newSets compared with history (sets logged before them). A PR is a heavier load at the same or more
 * reps than any earlier set, or a higher estimated 1RM. The first time an exercise is logged is not a PR.
 */
export function detectPRs(history: SetLike[], newSets: SetLike[]): PR[] {
  const prs: PR[] = [];
  const byEx = new Set(newSets.map((s) => s.exercise_id!));
  for (const exId of byEx) {
    const past = history.filter((h) => h.exercise_id === exId && (h.reps ?? 0) > 0 && load(h) > 0);
    if (!past.length) continue;
    const bestE1 = Math.max(...past.map((h) => e1rm(load(h), h.reps!)));
    let weightPr = 0;
    let e1Pr = 0;
    for (const s of newSets.filter((n) => n.exercise_id === exId && (n.reps ?? 0) > 0 && load(n) > 0)) {
      const beatsWeight = !past.some((h) => (h.reps ?? 0) >= s.reps! && load(h) >= load(s));
      if (beatsWeight) weightPr = Math.max(weightPr, load(s));
      const e = e1rm(load(s), s.reps!);
      if (e > bestE1) e1Pr = Math.max(e1Pr, e);
    }
    if (weightPr) prs.push({ exerciseId: exId, kind: 'weight', value: weightPr });
    if (e1Pr) prs.push({ exerciseId: exId, kind: 'e1rm', value: e1Pr });
  }
  return prs;
}

interface Row {
  date: string;
  exercise_id: number;
  reps: number | null;
  weight_kg: number | null;
  added_weight_kg: number | null;
  muscles: string;
}

export interface WeekStats {
  weekStart: string;
  days: string[];
  sessions: number;
  sets: number;
  volumeByMuscle: Record<string, number>;
  /**
   * Hard sets per whole muscle this week (first-listed tag counts 1, others 0.5), to compare with ~10-20 sets targets.
   * A set counts once per whole muscle: the highest credit among that muscle's parts on the exercise.
   */
  setsByMuscle: Record<string, number>;
  /** Hard sets per part of a split muscle; whole-name tags of a split muscle show as "<muscle> (not split yet)". */
  setsByPart: Record<string, number>;
  volume: number;
}

export function weekStats(db: Db, userId: number, start: string): WeekStats {
  const rows = db
    .prepare(
      `SELECT s.date, st.exercise_id, st.reps, st.weight_kg, st.added_weight_kg, e.muscles
       FROM sets st JOIN sessions s ON s.id = st.session_id JOIN exercises e ON e.id = st.exercise_id
       WHERE s.user_id = ? AND s.date BETWEEN ? AND ? ORDER BY s.date`,
    )
    .all(userId, start, addDays(start, 6)) as Row[];
  const days = [...new Set(rows.map((r) => r.date))];
  const volumeByMuscle: Record<string, number> = {};
  const setsByMuscle: Record<string, number> = {};
  const setsByPart: Record<string, number> = {};
  let volume = 0;
  for (const r of rows) {
    const tags = json.parse<string[]>(r.muscles, []).map(canonicalMuscle);
    volume += setVolume(r);
    const whole: Record<string, number> = {};
    (tags.length ? tags : ['other']).forEach((m, i) => {
      const credit = i === 0 ? 1 : 0.5;
      const w = wholeOf(m);
      whole[w] = Math.max(whole[w] ?? 0, credit);
      const part = isPart(m) ? m : m in SPLIT ? notSplitKey(m) : null;
      if (part) setsByPart[part] = (setsByPart[part] ?? 0) + credit;
    });
    for (const [w, credit] of Object.entries(whole)) {
      setsByMuscle[w] = (setsByMuscle[w] ?? 0) + credit;
      volumeByMuscle[w] = (volumeByMuscle[w] ?? 0) + setVolume(r);
    }
  }
  return { weekStart: start, days, sessions: days.length, sets: rows.length, volumeByMuscle, setsByMuscle, setsByPart, volume };
}

export interface SeriesPoint {
  date: string;
  bestSet: { reps: number; weightKg: number };
  e1rm: number;
  volume: number;
  /** Heaviest load that day, even for sets logged without reps. */
  topKg: number;
  /** Longest hold that day (timed exercises), seconds. */
  bestSeconds: number;
}

export function exerciseSeries(db: Db, userId: number, exerciseId: number): SeriesPoint[] {
  const rows = db
    .prepare(
      `SELECT s.date, st.reps, st.weight_kg, st.added_weight_kg, st.duration_s FROM sets st JOIN sessions s ON s.id = st.session_id
       WHERE s.user_id = ? AND st.exercise_id = ? ORDER BY s.date, st.position`,
    )
    .all(userId, exerciseId) as (Omit<Row, 'exercise_id' | 'muscles'> & { duration_s: number | null })[];
  const out = new Map<string, SeriesPoint>();
  for (const r of rows) {
    const p = out.get(r.date) ?? { date: r.date, bestSet: { reps: 0, weightKg: 0 }, e1rm: 0, volume: 0, topKg: 0, bestSeconds: 0 };
    p.volume += setVolume(r);
    p.topKg = Math.max(p.topKg, load(r));
    p.bestSeconds = Math.max(p.bestSeconds, r.duration_s ?? 0);
    const e = e1rm(load(r), r.reps ?? 0);
    if (e > p.e1rm || (p.e1rm === 0 && (r.reps ?? 0) > p.bestSet.reps)) {
      p.e1rm = Math.max(p.e1rm, e);
      p.bestSet = { reps: r.reps ?? 0, weightKg: load(r) };
    }
    out.set(r.date, p);
  }
  return [...out.values()];
}
