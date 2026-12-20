import { z } from 'zod';
import { type Db, json } from '../db.js';
import { exercisePictures, fillMissingPictures, type Picture } from '../exercises/pictures.js';
import { addDays, weekStart } from '../time.js';
import { saveProgram } from './program.js';
import { targetInputSchema, type TargetInput } from './targets.js';
import type { Report } from './daily.js';

/** One day's plan, the same shape as a report's "today". */
export const dayPlanSchema = z.object({
  train: z.boolean(),
  title: z.string(),
  why: z.string(),
  exercises: z.array(
    z.object({
      name: z.string(),
      sets: z.number().int(),
      reps: z.string(),
      target_kg: z.number().optional(),
      note: z.string().optional(),
      /** The muscle part this exercise is mainly for, e.g. "side delts". */
      part: z.string().optional(),
    }),
  ),
});
export type DayPlan = z.infer<typeof dayPlanSchema>;

/** What the coach may change from the chat: any day's plan (today and the next two weeks) and the whole program. */
export const planChangeSchema = {
  plan_days: z.array(dayPlanSchema.extend({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })).max(14).optional(),
  program: z
    .object({
      split: z.string(),
      block_weeks: z.number().int().min(1).max(12),
      weeks: z.unknown(),
      muscle_targets: z.record(z.string(), targetInputSchema).optional(),
    })
    .optional(),
  /** Weekly targets to change (whole muscles or parts): only the keys sent change, null removes one. */
  muscle_targets: z.record(z.string(), targetInputSchema).optional(),
};

/** Plans the athlete and coach set for upcoming days (from today on), by date. The daily coach keeps them. */
export function upcomingPlans(db: Db, userId: number, from: string): Record<string, DayPlan> {
  const rows = db.prepare('SELECT date, plan FROM plan_days WHERE user_id = ? AND date >= ? ORDER BY date').all(userId, from) as { date: string; plan: string }[];
  const out: Record<string, DayPlan> = {};
  for (const r of rows) {
    const p = json.parse<(DayPlan & { pictures?: unknown }) | null>(r.plan, null);
    if (!p) continue;
    const { pictures: _pictures, ...plan } = p;
    out[r.date] = plan;
  }
  return out;
}

/** A day's plan set from the chat, with the pictures of its exercises. */
export function plannedDay(db: Db, userId: number, date: string): (DayPlan & { pictures?: Record<string, Picture> }) | null {
  const r = db.prepare('SELECT plan FROM plan_days WHERE user_id = ? AND date = ?').get(userId, date) as { plan: string } | undefined;
  return r ? json.parse<(DayPlan & { pictures?: Record<string, Picture> }) | null>(r.plan, null) : null;
}

function pick(pictures: Record<string, Picture>, names: string[]): Record<string, Picture> {
  return Object.fromEntries(names.filter((n) => pictures[n]).map((n) => [n, pictures[n]!]));
}

/**
 * Applies plan changes from the chat. Days before `today` and more than 13 days ahead are skipped. A day that already
 * has a coach report gets its plan replaced in place (the earlier version kept in history); every changed day is also
 * kept in plan_days, so the daily coach builds on it instead of writing over it. Returns the dates changed.
 */
export async function applyPlanChanges(
  db: Db,
  userId: number,
  today: string,
  change: { plan_days?: (DayPlan & { date: string })[]; program?: { split: string; block_weeks: number; weeks: unknown; muscle_targets?: Record<string, TargetInput> } },
): Promise<{ dates: string[]; program: boolean }> {
  const last = addDays(today, 13);
  const days = (change.plan_days ?? []).filter((d) => d.date >= today && d.date <= last);
  const names = days.flatMap((d) => d.exercises.map((e) => e.name));
  const pictures: Record<string, Picture> = names.length ? await fillMissingPictures(db, userId, names, await exercisePictures(db, userId, names)).catch(() => ({})) : {};
  db.transaction(() => {
    for (const { date, ...plan } of days) {
      db.prepare(
        `INSERT INTO plan_days (user_id, date, plan) VALUES (?,?,?)
         ON CONFLICT (user_id, date) DO UPDATE SET plan = excluded.plan, created_at = datetime('now')`,
      ).run(userId, date, JSON.stringify({ ...plan, pictures: pick(pictures, plan.exercises.map((e) => e.name)) }));
      const r = db.prepare("SELECT content FROM coach_reports WHERE user_id = ? AND date = ? AND kind = 'daily'").get(userId, date) as { content: string } | undefined;
      if (!r) continue;
      const rep = json.parse<Report | null>(r.content, null);
      if (!rep) continue;
      db.prepare(
        `INSERT INTO coach_report_history (user_id, date, kind, content, sources, created_at)
         SELECT user_id, date, kind, content, sources, created_at FROM coach_reports WHERE user_id = ? AND date = ? AND kind = 'daily'`,
      ).run(userId, date);
      const next: Report = { ...rep, today: plan, pictures: { ...(rep.pictures ?? {}), ...pictures } };
      db.prepare("UPDATE coach_reports SET content = ?, created_at = datetime('now') WHERE user_id = ? AND date = ? AND kind = 'daily'").run(JSON.stringify(next), userId, date);
    }
    if (change.program) saveProgram(db, userId, change.program, weekStart(today));
  })();
  return { dates: days.map((d) => d.date), program: !!change.program };
}
