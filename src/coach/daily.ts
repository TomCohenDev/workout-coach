import { Cron } from 'croner';
import { z } from 'zod';
import { askClaude, ClaudeError } from '../ai/claude.js';
import { COACH_SYSTEM } from '../ai/prompts.js';
import { enqueue } from '../ai/queue.js';
import type { Config } from '../config.js';
import { type Db, json, type User } from '../db.js';
import { saveMessage } from '../log/handle.js';
import { addDays, dayOfWeek, daysBetween, localDate, localHour, timeZone, weekStart } from '../time.js';
import { copySettings } from '../settings.js';
import { getProfile, onboardingComplete } from './profile.js';
import { physiqueForCoach } from '../physique.js';
import { listBodyweight } from '../bodyweight.js';
import { reviewsForCoach, runDailyReview } from './review.js';
import { autoLearnOn, learnFromWeek, memoryForCoach } from './memory.js';
import { e1rm } from '../progress.js';
import { nutritionForCoach } from '../food.js';
import { activeProgram, saveProgram } from './program.js';
import { mergeTargets, muscleTargets, targetInputSchema } from './targets.js';
import { isPart, SPLIT, UNSPLIT } from '../muscles.js';
import { weekStats } from '../progress.js';
import { exercisePictures, fillMissingPictures, type Picture } from '../exercises/pictures.js';
import { applyPlanChanges, plannedDay, planChangeSchema, upcomingPlans } from './plan.js';

const source = z.object({ id: z.number().int(), title: z.string(), url: z.string() });

export const reportSchema = z.object({
  today: z.object({
    train: z.boolean(),
    title: z.string(),
    why: z.string(),
    exercises: z.array(z.object({ name: z.string(), sets: z.number().int(), reps: z.string(), target_kg: z.number().optional(), note: z.string().optional() })),
  }),
  fixes: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string(),
        source_ids: z.array(z.number().int()),
        /** Exercises this fix names (standard names), so the app can show their pictures. */
        exercises: z.array(z.string()).optional(),
      }),
    )
    .max(3),
  /** Food: max 3 short lines on yesterday/this week vs targets, and what to eat today to close gaps (concrete foods + amounts). */
  nutrition: z.object({ notes: z.array(z.string()).max(3), eat_today: z.array(z.string()).max(4) }).optional(),
  /** Weekly review only: personalised daily targets (kcal, protein_g, carbs_g, fat_g, fiber_g). */
  nutrition_targets: z.object({ kcal: z.number(), protein_g: z.number(), carbs_g: z.number(), fat_g: z.number(), fiber_g: z.number().optional() }).optional(),
  /** true when nothing needs changing; then fixes is empty and on_track_note says why in one line. */
  on_track: z.boolean().optional(),
  on_track_note: z.string().optional(),
  progress: z.array(z.string()),
  weekly: z.object({ summary: z.string(), volume_notes: z.array(z.string()), lift_trends: z.array(z.string()) }).optional(),
  program: z
    .object({
      split: z.string(),
      block_weeks: z.number().int().min(1).max(12),
      weeks: z.unknown(),
      /** Personal weekly hard-set targets (fractional counting) per muscle, with a short reason. */
      muscle_targets: z.record(z.string(), targetInputSchema).optional(),
    })
    .optional(),
  /** Weekly targets to change on any day (whole muscles or parts): only the keys sent change, null removes one. */
  muscle_targets: z.record(z.string(), targetInputSchema).optional(),
  sources: z.array(source),
  research_notes: z.array(z.object({ topic: z.string(), summary: z.string(), urls: z.array(z.string()) })),
});
/** Stored reports also carry pictures for every exercise they name (added by the app, not by Claude). */
export type Report = z.infer<typeof reportSchema> & { pictures?: Record<string, Picture> };

export interface StoredReport {
  id: number;
  date: string;
  kind: 'daily' | 'weekly';
  content: Report;
  created_at: string;
}

export function buildCoachContext(db: Db, userId: number, date: string): string {
  const sessions = db
    .prepare(
      `SELECT s.date, e.name_en exercise, st.reps, st.weight_kg, st.duration_s, st.added_weight_kg FROM sets st
       JOIN sessions s ON s.id = st.session_id JOIN exercises e ON e.id = st.exercise_id
       WHERE s.user_id = ? ORDER BY s.date, st.position`,
    )
    .all(userId) as { date: string; exercise: string }[];
  const byDate = new Map<string, Record<string, unknown[]>>();
  for (const r of sessions) {
    const { date: d, exercise, ...set } = r as Record<string, unknown> & { date: string; exercise: string };
    const day = byDate.get(d) ?? {};
    (day[exercise] ??= []).push(Object.fromEntries(Object.entries(set).filter(([, v]) => v !== null)));
    byDate.set(d, day);
  }
  const trainedDays = [...byDate.keys()];
  const last = trainedDays.at(-1);
  const recentReports = (db.prepare("SELECT date, content FROM coach_reports WHERE user_id = ? AND kind = 'daily' AND date < ? ORDER BY date DESC LIMIT 7").all(userId, date) as { date: string; content: string }[]).map((r) => {
    const c = json.parse<Report | null>(r.content, null);
    const planned = c?.today.train ? c.today.exercises.map((e) => e.name) : [];
    const done = Object.keys(byDate.get(r.date) ?? {});
    return { date: r.date, planned_train: c?.today.train ?? null, planned, logged: done, followed: planned.length ? planned.filter((p) => done.some((d) => d.toLowerCase() === p.toLowerCase())).length / planned.length : null };
  });
  const sessionNotes = Object.fromEntries((db.prepare('SELECT date, notes FROM sessions WHERE user_id = ? AND notes IS NOT NULL').all(userId) as { date: string; notes: string }[]).map((r) => [r.date, r.notes]));
  const athleteMessages = (db
    .prepare("SELECT for_date AS date, channel, text FROM messages WHERE user_id = ? AND role = 'user' AND status != 'undone' AND created_at >= datetime('now', '-21 days') ORDER BY id")
    .all(userId) as { date: string; channel: string; text: string }[]);
  const notes = db.prepare("SELECT id, topic, summary, sources, fetched_at FROM research_notes WHERE fetched_at >= datetime('now', '-14 days')").all();
  const first = trainedDays[0];
  const restDaysLast14 = Array.from({ length: 14 }, (_, i) => addDays(date, -1 - i)).filter((d) => (!first || d >= first) && !byDate.has(d)).length;
  return JSON.stringify({
    today: date,
    weekday: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayOfWeek(date)],
    // The next two weeks with their week days, for moving workouts to a named day ("Sunday", "the day after tomorrow").
    days_ahead: Array.from({ length: 14 }, (_, i) => addDays(date, i)).map((d) => `${d} ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dayOfWeek(d)]}`),
    profile: getProfile(db, userId),
    timezone: timeZone(),
    program: activeProgram(db, userId),
    muscle_targets: muscleTargets(db, userId),
    // Split muscles and their parts; exercises are tagged with parts for these.
    muscle_parts: { split: SPLIT, unsplit: UNSPLIT },
    // Hard sets so far this week (Sunday start), per whole muscle (a set counts once) and per part.
    sets_this_week: (({ setsByMuscle, setsByPart }) => ({ muscles: setsByMuscle, parts: setsByPart }))(weekStats(db, userId, weekStart(date))),
    days_since_last_workout: last ? daysBetween(last, date) : null,
    rest_days_last_14: restDaysLast14,
    // Full detail for the last 8 weeks; older training is in history_by_exercise.
    log: Object.fromEntries([...byDate].filter(([d]) => d >= addDays(date, -56))),
    history_by_exercise: historyByExercise(db, userId),
    // The coach's long-term notebook about this athlete (preferences, habits, schedule, responses, injuries).
    memory: memoryForCoach(db, userId),
    session_notes: sessionNotes,
    // The athlete's own words: technique, grip, supersets, how it felt. Use these nuances in the advice.
    athlete_messages: athleteMessages,
    // Latest physique check-ins (from photos): weak points should shape volume and exercise choice.
    physique: physiqueForCoach(db, userId),
    bodyweight_history: listBodyweight(db, userId),
    // Evening reviews of the last days: build today's plan on their adjust_next_time points.
    recent_reviews: reviewsForCoach(db, userId),
    // Food: targets, today's meals and gaps, and the last week's daily totals.
    nutrition: nutritionForCoach(db, userId, date),
    recent_reports: recentReports,
    // Plans already set for today and the coming days (agreed in chat). They are the plan for those days.
    upcoming_plans: upcomingPlans(db, userId, date),
    research_notes: notes,
  });
}

export function getReport(db: Db, userId: number, date: string, kind: 'daily' | 'weekly' = 'daily'): StoredReport | null {
  const r = db.prepare('SELECT id, date, kind, content, created_at FROM coach_reports WHERE user_id = ? AND date = ? AND kind = ?').get(userId, date, kind) as (Omit<StoredReport, 'content'> & { content: string }) | undefined;
  return r ? { ...r, content: JSON.parse(r.content) } : null;
}

export function listReports(db: Db, userId: number, limit = 30): StoredReport[] {
  return (db.prepare('SELECT id, date, kind, content, created_at FROM coach_reports WHERE user_id = ? ORDER BY date DESC, kind LIMIT ?').all(userId, limit) as (Omit<StoredReport, 'content'> & { content: string })[]).map((r) => ({ ...r, content: JSON.parse(r.content) }));
}

const running = new Set<number>();

export async function runDailyCoach(db: Db, userId: number, date: string, opts: { force?: boolean } = {}): Promise<Report> {
  const existing = getReport(db, userId, date);
  if (existing && !opts.force) return existing.content;
  const weekly = dayOfWeek(date) === 0 || !activeProgram(db, userId);
  const r = await enqueue(() =>
    askClaude({
      purpose: weekly ? 'coach-weekly' : 'coach-daily',
      system: COACH_SYSTEM,
      prompt: `Write today's report.${weekly ? ' This is the weekly review: also fill "weekly" and a revised "program" (split, block_weeks, weeks = planned sessions per week day for the block, including deload weeks, muscle_targets = personal weekly hard-set targets per major muscle counted fractionally (direct 1, indirect 0.5) within ~10-20: lagging muscles (from the log, reviews and physique check-ins) near 14-20, strong ones at maintenance ~8-12, each with a short why; also targets for the muscle parts that matter, with a rep range).' : ' Do not fill "weekly" or "program".'}${weekly || Object.keys(muscleTargets(db, userId)).some(isPart) ? '' : ' No muscle part has a target yet: fill top-level "muscle_targets" with weekly targets (min, max sets, reps, why) for the muscle parts you judge relevant for this athlete.'}
Fill "nutrition" from NUTRITION (logged food vs targets; concrete foods with amounts that fit their diet, e.g. "200 g Greek yogurt + 30 g walnuts: +20 g protein, omega-3"); if nothing was logged, one line asking them to log meals.${weekly ? ' Also set nutrition_targets for their goal (lean bulk: small surplus, protein ~1.6-2.2 g/kg, respecting their diet (PROFILE.diet)).' : ''}
If UPCOMING_PLANS has a plan for today, keep it as today's plan (it was agreed in chat); for days ahead, plan around them.
Number sources from 1. Put new evidence you looked up into research_notes (topic, 2-3 sentence summary, urls) so it can be reused.
<data>${buildCoachContext(db, userId, date)}</data>`,
      schema: reportSchema,
      effort: 'medium',
      tools: ['WebSearch', 'WebFetch'],
      timeoutMs: 15 * 60_000,
    }),
    'slow',
  );
  const rep: Report = r.data;
  // A plan set in the chat for this day wins: the athlete asked for it.
  const planned = plannedDay(db, userId, date);
  if (planned) {
    const { pictures: _p, ...plan } = planned;
    rep.today = plan;
  }
  // Sunday: also update the long-term notebook from the week (in the background; it doesn't hold up the report).
  if (weekly && autoLearnOn()) learnFromWeek(db, userId, date).catch(() => undefined);
  const repNames = [...rep.today.exercises.map((e) => e.name), ...rep.fixes.flatMap((f) => f.exercises ?? [])];
  rep.pictures = await fillMissingPictures(db, userId, repNames, await exercisePictures(db, userId, repNames));
  db.transaction(() => {
    // Keep every earlier version of a report the coach rewrites (history matters to the athlete).
    db.prepare(
      `INSERT INTO coach_report_history (user_id, date, kind, content, sources, created_at)
       SELECT user_id, date, kind, content, sources, created_at FROM coach_reports WHERE user_id = ? AND date = ?`,
    ).run(userId, date);
    db.prepare(
      `INSERT INTO coach_reports (user_id, date, kind, content, sources, model, cost_usd) VALUES (?,?,'daily',?,?,?,?)
       ON CONFLICT (user_id, date, kind) DO UPDATE SET content = excluded.content, sources = excluded.sources, cost_usd = excluded.cost_usd, created_at = datetime('now')`,
    ).run(userId, date, JSON.stringify(rep), JSON.stringify(rep.sources), 'opus', r.costUsd);
    if (weekly && rep.weekly) {
      db.prepare(
        `INSERT INTO coach_reports (user_id, date, kind, content, sources, model) VALUES (?,?,'weekly',?,?,?)
         ON CONFLICT (user_id, date, kind) DO UPDATE SET content = excluded.content, created_at = datetime('now')`,
      ).run(userId, date, JSON.stringify(rep), JSON.stringify(rep.sources), 'opus');
    }
    if (weekly && rep.program) saveProgram(db, userId, rep.program, weekStart(date));
    if (rep.muscle_targets) mergeTargets(db, userId, rep.muscle_targets);
    if (weekly && rep.nutrition_targets) {
      const row = db.prepare('SELECT profile FROM users WHERE id = ?').get(userId) as { profile: string | null };
      const p = json.parse<Record<string, unknown>>(row.profile, {});
      db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ ...p, nutrition_targets: rep.nutrition_targets }), userId);
    }
    for (const n of rep.research_notes) {
      db.prepare(
        `INSERT INTO research_notes (topic, summary, sources) VALUES (?,?,?)
         ON CONFLICT (topic) DO UPDATE SET summary = excluded.summary, sources = excluded.sources, fetched_at = datetime('now')`,
      ).run(n.topic, n.summary, JSON.stringify(n.urls));
    }
  })();
  return rep;
}

/** Runs the coach in the background, once at a time per user. */
export function refreshCoach(db: Db, userId: number, date: string, force = true): boolean {
  if (running.has(userId)) return false;
  running.add(userId);
  runDailyCoach(db, userId, date, { force })
    .catch(() => undefined)
    .finally(() => running.delete(userId));
  return true;
}

export function coachRunning(userId: number): boolean {
  return running.has(userId);
}

const answerSchema = z.object({ reply: z.string(), sources: z.array(source), exercises: z.array(z.string()).optional(), ...planChangeSchema });

const answering = new Map<number, number>();
/** True while a coach answer for this user is still being written (the app keeps checking until it arrives). */
export function isAnswering(userId: number): boolean {
  return (answering.get(userId) ?? 0) > 0;
}

export async function answerCoachQuestion(db: Db, user: User, text: string, saveUserMessage = true) {
  answering.set(user.id, (answering.get(user.id) ?? 0) + 1);
  try {
    return await writeAnswer(db, user, text, saveUserMessage);
  } finally {
    answering.set(user.id, (answering.get(user.id) ?? 1) - 1);
  }
}

async function writeAnswer(db: Db, user: User, text: string, saveUserMessage: boolean) {
  if (saveUserMessage) saveMessage(db, user.id, { role: 'user', channel: 'coach', text });
  const date = localDate();
  // The one chat: logs and questions together, so a message that logs and asks for a plan change is seen as a whole.
  const history = (db.prepare("SELECT role, text FROM messages WHERE user_id = ? AND status != 'undone' ORDER BY id DESC LIMIT 12").all(user.id) as unknown[]).reverse();
  try {
    const r = await enqueue(() =>
      askClaude({
        purpose: 'coach-chat',
        system: `${COACH_SYSTEM}\nNow answer the athlete's chat message, in the language they wrote in. Clear and concise.
FORMAT (Markdown, rendered in a phone chat):
- Lead with the answer. Use a **bold** lead-in or a short ### heading only when it helps scanning.
- Use "- " bullet lists for steps or options, max ~5 bullets, max ~15 words each. **Bold** the key numbers.
- Wrap EVERY exercise name in double square brackets with its standard English name — every single one, including
  variations — e.g. [[Chest-Supported Row]], [[Reverse Pec Deck]]. The app shows that exercise's picture right there.
- Prescribed exercises are a NUMBERED list (1., 2., 3. — numbering restarts for each workout/day), each on one line in
  this exact shape: "1. [[Back Squat]] · 4×6-8 · **70 kg**", so the athlete can say "did #2 with 60 kg". Never use "@". For exercises they haven't logged, estimate a sensible starting
  load from their related lifts and bodyweight and mark it with "~" (e.g. **~55 kg**); body-weight moves say "BW".
- No tables, no code blocks, no links, and never mention studies, authors or sources in the text (put any in "sources").
YOU CONTROL THE PLAN. You can change any day's workout and the whole program, and you do it whenever the athlete asks or
their message calls for it: a rest day ("today is rest day", "I can't train today", "I'm sick"), moving a workout to
another day, swapping or removing exercises, a shorter or longer session, a different split or number of days, an
exercise they no longer want, an injury, travel, a busy week. Never say you can't change the plan.
- plan_days: the FULL new plan of every day you change (date YYYY-MM-DD, today up to 13 days ahead), same shape as
  today's plan: train, title (max 6 words), why ("• " lines), exercises (name, sets, reps, target_kg, note). A rest
  day: train=false, title "Rest day", exercises=[]. When a workout is skipped or moved, put it on the right later day
  (usually the next training day) and shift what follows, so the week still covers every muscle; fill each changed day.
  UPCOMING_PLANS in CONTEXT are the days already set; the program's weeks are the rest.
- program: only for a lasting change (split, training days, exercises in or out for good): the full revised program
  (split, block_weeks, weeks, muscle_targets), keeping what didn't change.
- muscle_targets (top level): to change weekly targets for whole muscles or parts (min, max sets, reps, why) without a
  new program, e.g. when they say a part is lagging; only the keys you send change, null removes one.
- When you change a plan, the reply says what changed per day in short lines ("**Today** · rest", "**Sun 20 Dec** ·
  Lower A: Quads, Hamstrings"), and the app updates the Today tab. If nothing about the plan changes, leave both out.`,
        prompt: `CONTEXT: <data>${buildCoachContext(db, user.id, date)}</data>\nTODAY'S REPORT (today's plan is in "today"): <data>${JSON.stringify(getReport(db, user.id, date)?.content ?? null)}</data>\nCHAT: <data>${JSON.stringify(history)}</data>`,
        schema: answerSchema,
        effort: 'medium',
        tools: ['WebSearch', 'WebFetch'],
        timeoutMs: 5 * 60_000,
      }),
      'slow',
    );
    // Exercises are marked inline as [[Name]]; each gets its picture so the app can show it in that sentence.
    const marked = [...r.data.reply.matchAll(/\[\[([^\]]{2,60})\]\]/g)].map((m) => m[1]!.trim());
    const exercises = [...new Set([...marked, ...(r.data.exercises ?? [])])];
    const pictures = await exercisePictures(db, user.id, exercises);
    const changed = r.data.plan_days?.length || r.data.program ? await applyPlanChanges(db, user.id, date, r.data) : null;
    if (r.data.muscle_targets) mergeTargets(db, user.id, r.data.muscle_targets);
    const saved = saveMessage(db, user.id, {
      role: 'assistant',
      channel: 'coach',
      text: r.data.reply,
      parsed: { format: 'markdown', sources: r.data.sources, show_sources: false, exercises, pictures, ...(changed && { plan_changed: changed }) },
    });
    // Names the quick match missed: Claude picks their library picture in the background, then the message is updated.
    if (exercises.some((n) => !pictures[n])) {
      fillMissingPictures(db, user.id, exercises, pictures)
        .then((all) => {
          const p = json.parse<Record<string, unknown>>(saved.parsed, {});
          db.prepare('UPDATE messages SET parsed = ? WHERE id = ?').run(JSON.stringify({ ...p, pictures: all }), saved.id);
        })
        .catch(() => undefined);
    }
    return saved;
  } catch (e) {
    if (e instanceof ClaudeError) return saveMessage(db, user.id, { role: 'assistant', channel: 'coach', text: "The coach can't answer right now (Claude is unavailable). Try again in a bit." });
    throw e;
  }
}

/**
 * Daily at the coach hour (local time) for every onboarded user, and the evening review at the review hour. Also
 * catches up on start if today's report is missing. Hours and timezone come from copySettings; call reschedule()
 * after they change.
 */
export function startScheduler(db: Db, cfg: Config): { reschedule(): void; stop(): void } {
  const runAll = () => {
    const date = localDate();
    const users = db.prepare('SELECT id, profile FROM users').all() as { id: number; profile: string | null }[];
    for (const u of users) if (onboardingComplete(json.parse(u.profile, {})) && !getReport(db, u.id, date)) refreshCoach(db, u.id, date, false);
  };
  // Evening review of the day's training, for every user who trained today.
  const reviewAll = () => {
    const date = localDate();
    for (const u of db.prepare('SELECT id FROM users').all() as { id: number }[]) runDailyReview(db, u.id, date).catch(() => undefined);
  };
  let jobs: Cron[] = [];
  const stop = () => {
    for (const j of jobs) j.stop();
    jobs = [];
  };
  const schedule = () => {
    stop();
    const s = copySettings(db, cfg);
    jobs = [new Cron(`0 ${s.reviewHour} * * *`, { timezone: s.timezone }, reviewAll), new Cron(`0 ${s.coachHour} * * *`, { timezone: s.timezone }, runAll)];
  };
  schedule();
  const s = copySettings(db, cfg);
  if (localHour() >= s.coachHour) setTimeout(runAll, 5_000);
  if (localHour() >= s.reviewHour) setTimeout(reviewAll, 60_000);
  return { reschedule: schedule, stop };
}

export function reportHistory(db: Db, userId: number): { date: string; kind: string; content: Report; created_at: string }[] {
  return (db.prepare('SELECT date, kind, content, created_at FROM coach_report_history WHERE user_id = ? ORDER BY id DESC').all(userId) as { date: string; kind: string; content: string; created_at: string }[]).map((r) => ({ ...r, content: JSON.parse(r.content) }));
}

/** Every research source the coach has cited, newest first (shown on a Sources page, not on the advice). */
export function listSources(db: Db, userId: number): { title: string; url: string; first_cited: string; times_cited: number }[] {
  const rows = db
    .prepare('SELECT date, sources FROM coach_reports WHERE user_id = ? UNION ALL SELECT date, sources FROM coach_report_history WHERE user_id = ?')
    .all(userId, userId) as { date: string; sources: string }[];
  const byUrl = new Map<string, { title: string; url: string; first_cited: string; times_cited: number; last: string }>();
  for (const r of rows) {
    for (const s of json.parse<{ title: string; url: string }[]>(r.sources, [])) {
      const cur = byUrl.get(s.url);
      if (!cur) byUrl.set(s.url, { title: s.title, url: s.url, first_cited: r.date, times_cited: 1, last: r.date });
      else {
        cur.times_cited++;
        if (r.date < cur.first_cited) cur.first_cited = r.date;
        if (r.date > cur.last) cur.last = r.date;
      }
    }
  }
  return [...byUrl.values()].sort((a, b) => b.last.localeCompare(a.last)).map(({ last: _last, ...s }) => s);
}

/** One line per exercise over the whole history: when it started, how often, best and latest estimated 1RM / top load. */
export function historyByExercise(db: Db, userId: number) {
  const rows = db
    .prepare(
      `SELECT e.name_en exercise, s.date, st.reps, st.weight_kg, st.added_weight_kg FROM sets st
       JOIN sessions s ON s.id = st.session_id JOIN exercises e ON e.id = st.exercise_id
       WHERE s.user_id = ? ORDER BY s.date`,
    )
    .all(userId) as { exercise: string; date: string; reps: number | null; weight_kg: number | null; added_weight_kg: number | null }[];
  const out = new Map<string, { exercise: string; first_date: string; last_date: string; sessions: Set<string>; best_e1rm: number; last_e1rm: number; top_kg: number }>();
  for (const r of rows) {
    const h = out.get(r.exercise) ?? { exercise: r.exercise, first_date: r.date, last_date: r.date, sessions: new Set<string>(), best_e1rm: 0, last_e1rm: 0, top_kg: 0 };
    const load = (r.weight_kg ?? 0) + (r.added_weight_kg ?? 0);
    const e = e1rm(load, r.reps ?? 0);
    h.sessions.add(r.date);
    h.top_kg = Math.max(h.top_kg, load);
    h.best_e1rm = Math.max(h.best_e1rm, e);
    if (r.date !== h.last_date) h.last_e1rm = 0;
    h.last_date = r.date;
    h.last_e1rm = Math.max(h.last_e1rm, e);
    out.set(r.exercise, h);
  }
  return [...out.values()].map((h) => ({ ...h, sessions: h.sessions.size }));
}
