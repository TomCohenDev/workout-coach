import { z } from 'zod';
import { askClaude } from '../ai/claude.js';
import { COACH_SYSTEM } from '../ai/prompts.js';
import { enqueue } from '../ai/queue.js';
import type { Db } from '../db.js';
import { exercisePictures, fillMissingPictures, type Picture } from '../exercises/pictures.js';
import { json } from '../db.js';

/** The evening review: looks back at everything done that day and says what to keep and what to change next time. */
export const reviewSchema = z.object({
  verdict: z.enum(['great', 'solid', 'off']),
  headline: z.string(),
  went_well: z.array(z.string()).max(3),
  adjust_next_time: z.array(z.string()).max(3),
  /** Next time, one item per exercise: what to do (plan) and why, so the app can show it as a clear row. */
  next: z.array(z.object({ exercise: z.string(), plan: z.string(), why: z.string().optional() })).max(6).optional(),
  exercises: z.array(z.object({ name: z.string(), note: z.string() })).max(6),
  /** Exercises named in adjust_next_time (standard names), for their pictures. */
  adjust_exercises: z.array(z.string()).optional(),
  /** Food that day vs targets: max 3 short lines (what was short or over, one concrete fix). Omit if no food was logged. */
  nutrition: z.array(z.string()).max(3).optional(),
});
export type Review = z.infer<typeof reviewSchema> & { pictures?: Record<string, Picture> };

export interface StoredReview {
  date: string;
  content: Review;
  created_at: string;
}

const REVIEW_TASK = `Write the EVENING REVIEW of TODAY's session only (the sets logged for today, their notes and the athlete's own
messages about it), compared with what was planned for today and with their previous sessions of the same exercises.
- verdict: great / solid / off. headline: max 8 words.
- went_well: what was actually good, with numbers (PRs, held reps, more volume). Empty if nothing stood out.
- next: ONE ITEM PER EXERCISE to change next time: exercise (standard English name), plan = sets×reps and load only,
  separated by " · " (e.g. "3×12-15 · 70 kg", "1×5 · 95 kg, then 3×8-10 · 80 kg"), why = one short line (max 10 words).
  Never put two exercises in one item. Empty if nothing should change.
- adjust_next_time: only points that are NOT about one exercise (order, rest times, session length). Usually empty.
- went_well: you may **bold** the key numbers.
- exercises: only lifts worth a specific note (max 6), one line each.
- nutrition: if food was logged today (NUTRITION.today), max 3 lines: totals vs targets, the biggest gap, one concrete fix.
- adjust_exercises: every exercise named in adjust_next_time (standard English names, e.g. "Romanian Deadlift").
Advanced lifter: no generic tips (sleep, protein, warm-up, hydration). Short pointer lines, max 15 words each.
Don't mention studies or authors.`;

export function getReview(db: Db, userId: number, date: string): StoredReview | null {
  const r = db.prepare('SELECT date, content, created_at FROM coach_reviews WHERE user_id = ? AND date = ?').get(userId, date) as { date: string; content: string; created_at: string } | undefined;
  return r ? { ...r, content: JSON.parse(r.content) } : null;
}

export function listReviews(db: Db, userId: number, limit = 60): StoredReview[] {
  return (db.prepare('SELECT date, content, created_at FROM coach_reviews WHERE user_id = ? ORDER BY date DESC LIMIT ?').all(userId, limit) as { date: string; content: string; created_at: string }[]).map((r) => ({
    ...r,
    content: JSON.parse(r.content),
  }));
}

/** null on a rest day (nothing logged). */
export async function runDailyReview(db: Db, userId: number, date: string, opts: { force?: boolean } = {}): Promise<Review | null> {
  const existing = getReview(db, userId, date);
  if (existing && !opts.force) return existing.content;
  const logged = (db.prepare('SELECT COUNT(*) n FROM sets st JOIN sessions s ON s.id = st.session_id WHERE s.user_id = ? AND s.date = ?').get(userId, date) as { n: number }).n;
  if (!logged) return null;
  // Imported lazily: daily.ts imports this module too.
  const { buildCoachContext } = await import('./daily.js');
  const r = await enqueue(
    () =>
      askClaude({
        purpose: 'coach-review',
        system: COACH_SYSTEM,
        prompt: `${REVIEW_TASK}\nTODAY: ${date}\n<data>${buildCoachContext(db, userId, date)}</data>`,
        schema: reviewSchema,
        effort: 'medium',
        timeoutMs: 10 * 60_000,
      }),
    'slow',
  );
  const review: Review = r.data;
  const names = [...review.exercises.map((e) => e.name), ...(review.adjust_exercises ?? []), ...(review.next ?? []).map((n) => n.exercise)];
  review.pictures = await fillMissingPictures(db, userId, names, await exercisePictures(db, userId, names));
  db.transaction(() => {
    db.prepare(
      `INSERT INTO coach_report_history (user_id, date, kind, content, sources, created_at)
       SELECT user_id, date, 'review', content, '[]', created_at FROM coach_reviews WHERE user_id = ? AND date = ?`,
    ).run(userId, date);
    db.prepare(
      `INSERT INTO coach_reviews (user_id, date, content) VALUES (?,?,?)
       ON CONFLICT (user_id, date) DO UPDATE SET content = excluded.content, created_at = datetime('now')`,
    ).run(userId, date, JSON.stringify(review));
  })();
  return review;
}

/** The last week of reviews, for the morning coach. */
export function reviewsForCoach(db: Db, userId: number): { date: string; review: Review }[] {
  return listReviews(db, userId, 7).map((r) => ({ date: r.date, review: r.content }));
}

export function reviewSummaryLine(r: Review | null | undefined): string {
  return r ? `${r.verdict}: ${r.headline}` : '';
}

