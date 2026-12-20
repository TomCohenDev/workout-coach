import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { claudeConfigured } from '../ai/claude.js';
import { answerCoachQuestion, coachRunning, isAnswering, getReport, listReports, listSources, refreshCoach, reportHistory } from '../coach/daily.js';
import { getProfile, onboardingComplete, onboardingTurn, profileSchema, saveProfile } from '../coach/profile.js';
import { activeProgram } from '../coach/program.js';
import { plannedDay } from '../coach/plan.js';

/** Before the coach's report is written, a plan set in the chat for today is shown on its own. */
function plannedReport(db: Db, userId: number, date: string) {
  const p = plannedDay(db, userId, date);
  if (!p) return null;
  const { pictures, ...today } = p;
  return { today, fixes: [], progress: [], sources: [], research_notes: [], pictures };
}
import { type Db, json } from '../db.js';
import { savePhoto, setPhotoForExercise } from '../exercises/photo.js';
import { getExercise, listExercises, normalizeName } from '../exercises/resolve.js';
import { undoLast } from '../log/apply.js';
import { pendingCount } from '../log/backlog.js';
import { handleUserMessage, saveMessage } from '../log/handle.js';
import { e1rm, exerciseSeries, weekStats } from '../progress.js';
import { getReview, listReviews, runDailyReview } from '../coach/review.js';
import { muscleTargets } from '../coach/targets.js';
import { SPLIT } from '../muscles.js';
import { listMemory, retireMemory } from '../coach/memory.js';
import { addPhysiquePhotos, analyzePhysique, listPhysique } from '../physique.js';
import { listBodyweight, updateProfile } from '../bodyweight.js';
import { dayNutrition, fillFoodPictures, nutritionDays, nutritionTargets, profileOf } from '../food.js';
import { identifyFoodPhoto } from '../food-photo.js';
import { handlePhotoMessage } from '../photo-message.js';
import { addDays, localDate, weekStart } from '../time.js';

export interface ApiDeps {
  db: Db;
  mediaDir: string;
  onAfterClaude?: () => void;
}

const setsForDate = (db: Db, userId: number, date: string) => {
  const rows = db
    .prepare(
      `SELECT st.*, e.name_en, e.name_he, e.image_path, e.image_frames, e.image_source, e.muscles, e.kind FROM sets st
       JOIN sessions s ON s.id = st.session_id JOIN exercises e ON e.id = st.exercise_id
       WHERE s.user_id = ? AND s.date = ? ORDER BY st.position`,
    )
    .all(userId, date) as any[];
  const groups: { exercise: { id: number; name_en: string; name_he: string | null; image_path: string | null; image_frames: string[]; image_source: string; muscles: string[]; kind: string }; sets: any[] }[] = [];
  for (const r of rows) {
    let g = groups.find((x) => x.exercise.id === r.exercise_id);
    if (!g) {
      g = { exercise: { id: r.exercise_id, name_en: r.name_en, name_he: r.name_he, image_path: r.image_path, image_frames: json.parse(r.image_frames, []), image_source: r.image_source, muscles: json.parse(r.muscles, []), kind: r.kind }, sets: [] };
      groups.push(g);
    }
    g.sets.push({ id: r.id, position: r.position, reps: r.reps, weight_kg: r.weight_kg, duration_s: r.duration_s, added_weight_kg: r.added_weight_kg, message_id: r.message_id });
  }
  return groups;
};

export function registerApi(app: FastifyInstance, deps: ApiDeps): void {
  const { db, mediaDir } = deps;
  const afterClaude = () => deps.onAfterClaude?.();

  app.get('/api/today', async (req) => {
    const date = localDate();
    const profile = getProfile(db, req.user.id);
    return {
      date,
      report: getReport(db, req.user.id, date)?.content ?? plannedReport(db, req.user.id, date),
      review: getReview(db, req.user.id, date)?.content ?? null,
      coachRunning: coachRunning(req.user.id),
      answering: isAnswering(req.user.id),
      sessions: setsForDate(db, req.user.id, date),
      pending: pendingCount(db, req.user.id),
      claudeReady: claudeConfigured(),
      onboarded: onboardingComplete(profile),
    };
  });

  // Replies within ~5 s: Cloudflare cuts requests at 100 s and the Claude queue may be busy with the coach. Work that
  // takes longer carries on in the background; the client sees "pending" and polls /api/today and /api/messages.
  const REPLY_WITHIN_MS = 5_000;
  const within = <T>(p: Promise<T>, fallback: T) => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), REPLY_WITHIN_MS))]);
  const answerOf = (m: { text: string; parsed: string | null }) => ({ type: 'answer' as const, reply: m.text, sources: json.parse<{ sources?: unknown[] }>(m.parsed, {}).sources ?? [] });

  app.post('/api/messages', async (req, reply) => {
    const body = z
      .object({ text: z.string().trim().min(1).max(4000), channel: z.enum(['log', 'coach']).optional(), clientId: z.string().max(80).optional(), createdAt: z.number().optional() })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Empty message' });
    const { text, channel, clientId, createdAt } = body.data;
    const user = req.user;
    if (channel === 'coach') {
      const job = answerCoachQuestion(db, user, text);
      job.catch(() => undefined);
      const answer = await within(job, null);
      return answer ? { message: answer, result: answerOf(answer) } : { message: null, result: { type: 'pending' } };
    }
    const job = handleUserMessage(db, user, text, new Date(), { clientId, createdAt }).then(async (r) => {
      if (r.result.type !== 'pending') afterClaude();
      if (r.result.type !== 'question' && !r.result.askCoach) return r;
      // A question, or a plan change (the coach rewrites plans). Logs in the same message stay logs.
      if (r.result.type === 'question') db.prepare("UPDATE messages SET channel = 'coach' WHERE id = ?").run(r.message.id);
      const answer = await answerCoachQuestion(db, user, text, false);
      return { message: r.message, result: answerOf(answer) };
    });
    job.catch(() => undefined);
    job.then((r) => { if (r.result.type === 'food' || r.result.type === 'logged' || r.result.type === 'corrected') fillFoodPictures(db, mediaDir).catch(() => undefined); }).catch(() => undefined);
    const r = await within<Awaited<typeof job> | null>(job, null);
    if (r) return { message: r.message, result: r.result };
    const saved = clientId ? db.prepare('SELECT * FROM messages WHERE user_id = ? AND client_id = ?').get(user.id, clientId) : null;
    return { message: saved, result: { type: 'pending' } };
  });

  app.get('/api/messages', async (req) => {
    // channel=all (the one AI chat): the whole conversation. log/coach still filter for older clients.
    const q = z.object({ channel: z.enum(['log', 'coach', 'all']).default('all'), before: z.coerce.number().optional() }).parse(req.query);
    const rows = db
      .prepare(`SELECT * FROM messages WHERE user_id = ? ${q.channel === 'all' ? '' : 'AND channel = ?'} ${q.before ? 'AND id < ?' : ''} ORDER BY id DESC LIMIT 50`)
      .all(...[req.user.id, ...(q.channel === 'all' ? [] : [q.channel]), ...(q.before ? [q.before] : [])]) as any[];
    return { messages: rows.reverse().map((m) => ({ ...m, parsed: json.parse(m.parsed, null) })) };
  });

  app.post('/api/undo', async (req) => {
    const r = undoLast(db, req.user.id);
    saveMessage(db, req.user.id, { role: 'assistant', channel: 'log', text: r.undone ? `Removed ${r.removed} ✓` : r.reason!, for_date: localDate() });
    return r;
  });

  const ownSet = (userId: number, id: number) =>
    db.prepare('SELECT st.id FROM sets st JOIN sessions s ON s.id = st.session_id WHERE st.id = ? AND s.user_id = ?').get(id, userId);

  app.patch('/api/sets/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z.object({ reps: z.number().int().min(0).nullable().optional(), weight_kg: z.number().min(0).nullable().optional(), duration_s: z.number().int().min(0).nullable().optional() }).safeParse(req.body);
    if (!b.success || !ownSet(req.user.id, id)) return reply.code(404).send({ error: 'Set not found' });
    for (const [k, v] of Object.entries(b.data)) if (v !== undefined) db.prepare(`UPDATE sets SET ${k} = ? WHERE id = ?`).run(v, id);
    return db.prepare('SELECT * FROM sets WHERE id = ?').get(id);
  });

  app.delete('/api/sets/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    if (!ownSet(req.user.id, id)) return reply.code(404).send({ error: 'Set not found' });
    db.prepare('DELETE FROM sets WHERE id = ?').run(id);
    return { ok: true };
  });

  app.post('/api/photos', async (req, reply) => {
    let photo: Buffer | null = null;
    let mime = 'image/jpeg';
    const fields: Record<string, string> = {};
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        photo = await part.toBuffer();
        mime = part.mimetype;
      } else fields[part.fieldname] = String(part.value);
    }
    if (!photo || !mime.startsWith('image/')) return reply.code(400).send({ error: 'Attach a photo' });
    const exerciseId = fields.exerciseId ? Number(fields.exerciseId) : null;
    if (exerciseId) {
      const ex = getExercise(db, exerciseId);
      if (!ex || ex.user_id !== req.user.id) return reply.code(404).send({ error: 'Exercise not found' });
      const rel = await savePhoto(mediaDir, photo, mime);
      setPhotoForExercise(db, exerciseId, rel);
      return { exercise: getExercise(db, exerciseId), created: false, description: 'Photo updated', image_path: rel };
    }
    // Not tied to an exercise: the same AI decides what the photo is (food/supplements, machine, physique, other).
    try {
      const result = await handlePhotoMessage(db, req.user, mediaDir, [{ data: photo, mime }], fields.note ?? '');
      if (result.type === 'food') fillFoodPictures(db, mediaDir).catch(() => undefined);
      afterClaude();
      const exercise = result.type === 'machine' ? getExercise(db, result.exerciseId) : null;
      return { result, exercise, created: false, description: result.reply, image_path: exercise?.image_path ?? null };
    } catch {
      return reply.code(503).send({ error: "Couldn't identify the photo right now. Try again later." });
    }
  });

  // One chat message with 1-4 photos and optional text: the AI decides (food/supplements, machine, physique, other).
  app.post('/api/messages/photos', async (req, reply) => {
    const photos: { data: Buffer; mime: string }[] = [];
    let text = '';
    let clientId: string | undefined;
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.mimetype.startsWith('image/') && photos.length < 4) photos.push({ data: await part.toBuffer(), mime: part.mimetype });
        else await part.toBuffer();
      } else if (part.fieldname === 'text') text = String(part.value);
      else if (part.fieldname === 'clientId') clientId = String(part.value).slice(0, 80) || undefined;
    }
    if (!photos.length) return reply.code(400).send({ error: 'Attach at least one photo' });
    try {
      const result = await handlePhotoMessage(db, req.user, mediaDir, photos, text, new Date(), clientId);
      if (result.type === 'food') fillFoodPictures(db, mediaDir).catch(() => undefined);
      afterClaude();
      return { result };
    } catch {
      return reply.code(503).send({ error: "Couldn't look at the photos right now. They're saved; try again in a bit." });
    }
  });

  // Physique check-ins: 1-4 photos of the athlete + optional note. Saved now, analysed by Claude in the background.
  app.post('/api/physique', async (req, reply) => {
    const photos: { data: Buffer; mime: string }[] = [];
    let note: string | undefined;
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.mimetype.startsWith('image/') && photos.length < 4) photos.push({ data: await part.toBuffer(), mime: part.mimetype });
        else await part.toBuffer();
      } else if (part.fieldname === 'note') note = String(part.value);
    }
    if (!photos.length) return reply.code(400).send({ error: 'Attach at least one photo' });
    const entry = await addPhysiquePhotos(db, req.user, mediaDir, photos, note);
    analyzePhysique(db, entry.id, mediaDir).catch(() => undefined);
    return reply.code(202).send({ entry });
  });

  app.get('/api/physique', async (req) => ({ entries: listPhysique(db, req.user.id) }));

  // Food: one day's meals, totals, targets and gaps; a range of daily totals; a plate photo; edit/delete an item.
  app.get('/api/food', async (req) => {
    const q = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
    return dayNutrition(db, req.user.id, q.date ?? localDate());
  });
  app.get('/api/food/days', async (req) => {
    const q = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
    const to = q.to ?? localDate();
    return { days: nutritionDays(db, req.user.id, q.from ?? addDays(to, -13), to), targets: nutritionTargets(profileOf(db, req.user.id)) };
  });
  app.post('/api/food/photo', async (req, reply) => {
    let photo: Buffer | null = null;
    let mime = 'image/jpeg';
    let note: string | undefined;
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        photo = await part.toBuffer();
        mime = part.mimetype;
      } else if (part.fieldname === 'note') note = String(part.value);
    }
    if (!photo || !mime.startsWith('image/')) return reply.code(400).send({ error: 'Attach a photo' });
    try {
      const r = await identifyFoodPhoto(db, req.user, mediaDir, photo, mime, note);
      fillFoodPictures(db, mediaDir).catch(() => undefined);
      return { ...r, day: dayNutrition(db, req.user.id, localDate()) };
    } catch {
      return reply.code(503).send({ error: "Couldn't read the photo right now. Try again later." });
    }
  });
  const ownItem = (userId: number, id: number) =>
    db.prepare('SELECT fi.id FROM food_items fi JOIN meals m ON m.id = fi.meal_id WHERE fi.id = ? AND m.user_id = ?').get(id, userId);
  app.patch('/api/food/items/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const b = z.object({ amount: z.string().optional(), kcal: z.number().min(0).optional(), protein_g: z.number().min(0).optional(), carbs_g: z.number().min(0).optional(), fat_g: z.number().min(0).optional() }).safeParse(req.body);
    if (!b.success || !ownItem(req.user.id, id)) return reply.code(404).send({ error: 'Food not found' });
    for (const [k, v] of Object.entries(b.data)) if (v !== undefined) db.prepare(`UPDATE food_items SET ${k} = ? WHERE id = ?`).run(v, id);
    return { ok: true };
  });
  app.delete('/api/food/items/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    if (!ownItem(req.user.id, id)) return reply.code(404).send({ error: 'Food not found' });
    db.prepare('DELETE FROM food_items WHERE id = ?').run(id);
    db.prepare('DELETE FROM meals WHERE user_id = ? AND id NOT IN (SELECT DISTINCT meal_id FROM food_items)').run(req.user.id);
    return { ok: true };
  });

  app.get('/api/exercises', async (req) => {
    return {
      exercises: listExercises(db, req.user.id).map((e) => {
        const series = exerciseSeries(db, req.user.id, e.id);
        const last = series.at(-1);
        return {
          ...e,
          last_date: last?.date ?? null,
          last_best: last?.bestSet ?? null,
          best_e1rm: series.reduce((m, p) => Math.max(m, p.e1rm), 0),
          // For exercises logged without reps (or timed holds): the heaviest load and longest hold ever.
          top_kg: series.reduce((m, p) => Math.max(m, p.topKg), 0),
          best_seconds: series.reduce((m, p) => Math.max(m, p.bestSeconds), 0),
          reps_missing: series.length > 0 && series.every((p) => p.e1rm === 0),
          sessions: series.length,
        };
      }),
    };
  });

  app.get('/api/exercises/:id', async (req, reply) => {
    const ex = getExercise(db, Number((req.params as { id: string }).id));
    if (!ex || ex.user_id !== req.user.id) return reply.code(404).send({ error: 'Exercise not found' });
    const sets = db
      .prepare('SELECT st.*, s.date FROM sets st JOIN sessions s ON s.id = st.session_id WHERE st.exercise_id = ? ORDER BY s.date DESC, st.position')
      .all(ex.id);
    return { exercise: ex, series: exerciseSeries(db, req.user.id, ex.id), sets };
  });

  app.patch('/api/exercises/:id', async (req, reply) => {
    const ex = getExercise(db, Number((req.params as { id: string }).id));
    if (!ex || ex.user_id !== req.user.id) return reply.code(404).send({ error: 'Exercise not found' });
    const b = z.object({ name_en: z.string().trim().min(1).optional(), name_he: z.string().trim().nullable().optional(), aliases: z.array(z.string()).optional() }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'Invalid' });
    if (b.data.name_en) db.prepare('UPDATE exercises SET name_en = ? WHERE id = ?').run(b.data.name_en, ex.id);
    if (b.data.name_he !== undefined) db.prepare('UPDATE exercises SET name_he = ? WHERE id = ?').run(b.data.name_he || null, ex.id);
    if (b.data.aliases) db.prepare('UPDATE exercises SET aliases = ? WHERE id = ?').run(JSON.stringify([...new Set(b.data.aliases.map(normalizeName).filter(Boolean))]), ex.id);
    return getExercise(db, ex.id);
  });

  app.get('/api/progress', async (req) => {
    const q = z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
    const start = weekStart(q.week ?? localDate());
    const since = addDays(localDate(), -30);
    const rows = db
      .prepare(
        `SELECT st.exercise_id, e.name_en, e.image_path, s.date, st.reps, st.weight_kg, st.added_weight_kg, st.message_id FROM sets st
         JOIN sessions s ON s.id = st.session_id JOIN exercises e ON e.id = st.exercise_id
         WHERE s.user_id = ? ORDER BY s.date, st.id`,
      )
      .all(req.user.id) as any[];
    // PRs in the last 30 days: a set whose estimated 1RM beats every earlier set of that exercise.
    const best = new Map<number, number>();
    const prs: { exercise_id: number; name_en: string; image_path: string | null; date: string; reps: number; weight_kg: number; e1rm: number }[] = [];
    for (const r of rows) {
      const load = (r.weight_kg ?? 0) + (r.added_weight_kg ?? 0);
      const e = e1rm(load, r.reps ?? 0);
      const prev = best.get(r.exercise_id);
      if (prev !== undefined && e > prev && r.date >= since) prs.push({ exercise_id: r.exercise_id, name_en: r.name_en, image_path: r.image_path, date: r.date, reps: r.reps, weight_kg: load, e1rm: e });
      if (prev === undefined || e > prev) best.set(r.exercise_id, e);
    }
    return { thisWeek: weekStats(db, req.user.id, start), lastWeek: weekStats(db, req.user.id, addDays(start, -7)), prs: prs.reverse().slice(0, 20), targets: muscleTargets(db, req.user.id), parts: SPLIT };
  });

  app.get('/api/coach/reports', async (req) => {
    const q = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }).parse(req.query);
    return { reports: listReports(db, req.user.id, q.limit), history: reportHistory(db, req.user.id), program: activeProgram(db, req.user.id), running: coachRunning(req.user.id) };
  });

  app.get('/api/coach/sources', async (req) => ({ sources: listSources(db, req.user.id) }));

  // The coach's long-term notebook about the athlete; the athlete can remove notes that are wrong.
  app.get('/api/memory', async (req) => ({ notes: listMemory(db, req.user.id) }));
  app.delete('/api/memory/:id', async (req, reply) => {
    const ok = retireMemory(db, req.user.id, Number((req.params as { id: string }).id));
    return ok ? { ok: true } : reply.code(404).send({ error: 'Note not found' });
  });

  // Evening reviews of each training day (newest first), and "review today now".
  app.get('/api/coach/reviews', async (req) => ({ reviews: listReviews(db, req.user.id) }));
  const reviewing = new Set<number>();
  app.post('/api/coach/review', async (req, reply) => {
    const q = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.body ?? {});
    const date = q.date ?? localDate();
    if (!reviewing.has(req.user.id)) {
      reviewing.add(req.user.id);
      runDailyReview(db, req.user.id, date, { force: true })
        .catch(() => undefined)
        .finally(() => reviewing.delete(req.user.id));
    }
    return reply.code(202).send({ started: true, date });
  });

  app.post('/api/coach/refresh', async (req, reply) => {
    const started = refreshCoach(db, req.user.id, localDate(), true);
    return reply.code(202).send({ started, running: true });
  });

  app.get('/api/profile', async (req) => ({ profile: getProfile(db, req.user.id) }));

  app.put('/api/profile', async (req, reply) => {
    const p = profileSchema.partial().safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Invalid profile' });
    updateProfile(db, req.user.id, p.data, localDate());
    return { profile: getProfile(db, req.user.id) };
  });

  app.get('/api/bodyweight', async (req) => ({ entries: listBodyweight(db, req.user.id) }));

  app.post('/api/bodyweight', async (req, reply) => {
    const b = z.object({ kg: z.number().min(30).max(250), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'Enter a weight in kg' });
    updateProfile(db, req.user.id, { bodyweight_kg: b.data.kg }, b.data.date ?? localDate());
    return { entries: listBodyweight(db, req.user.id), profile: getProfile(db, req.user.id) };
  });

  app.post('/api/onboarding', async (req, reply) => {
    const b = z.object({ text: z.string().trim().min(1).max(4000) }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'Empty message' });
    try {
      const r = await onboardingTurn(db, req.user, b.data.text);
      if (r.done) refreshCoach(db, req.user.id, localDate(), false);
      return { reply: r.reply, done: r.done };
    } catch {
      return reply.code(503).send({ error: 'Claude is unavailable right now. Try again in a bit.' });
    }
  });
}
