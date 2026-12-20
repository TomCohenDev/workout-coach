import { ClaudeError } from '../ai/claude.js';
import type { Db, User } from '../db.js';
import { createExercise, listExercises, getExercise } from '../exercises/resolve.js';
import { updateProfile } from '../bodyweight.js';
import { addMemory } from '../coach/memory.js';
import { applyFoodEdits, type FoodBefore, loggedFoodLines, saveMeal } from '../food.js';
import { addDays, localDate } from '../time.js';
import { type ApplyResult, applyCorrection, applyLog, deleteExerciseOnDay, undoLast } from './apply.js';
import { type ParsedLog, parseMessage } from './parse.js';

export interface MessageRow {
  id: number;
  user_id: number;
  role: 'user' | 'assistant';
  channel: 'log' | 'coach';
  text: string;
  image_path: string | null;
  parsed: string | null;
  status: 'pending' | 'done' | 'failed' | 'undone';
  for_date: string | null;
  created_at: string;
  client_id: string | null;
}

/** askCoach: the message also asks to change a plan; the coach answers it after this result. */
export type HandleResult = (
  | ({ type: 'logged'; reply: string; date: string } & ApplyResult)
  | { type: 'corrected'; reply: string }
  | { type: 'undone'; reply: string }
  | { type: 'deleted'; reply: string }
  | { type: 'food'; reply: string; date: string; mealId: number }
  | { type: 'clarify'; reply: string }
  | { type: 'question' }
  | { type: 'pending' }
  | { type: 'duplicate' }
  | { type: 'profile'; reply: string; profile: Record<string, unknown> }
  | { type: 'exercise'; reply: string; exercise: NonNullable<ReturnType<typeof getExercise>> }
) & { askCoach?: boolean };

/** Called with the ids of exercises created by a log, so pictures can be found for them in the background. */
let onNewExercises: (ids: number[]) => void = () => undefined;
export function setNewExerciseHook(fn: (ids: number[]) => void): void {
  onNewExercises = fn;
}

/** Called when a message parsed later (from the backlog) turns out to be a question for the coach. */
let onLateQuestion: (msg: MessageRow, moveToCoach: boolean) => void = () => undefined;
export function setLateQuestionHook(fn: (msg: MessageRow, moveToCoach: boolean) => void): void {
  onLateQuestion = fn;
}

/** Messages being parsed right now; the backlog skips them so nothing is applied twice. */
const inFlight = new Set<number>();
export function isInFlight(id: number): boolean {
  return inFlight.has(id);
}

export function saveMessage(db: Db, userId: number, m: { role: 'user' | 'assistant'; channel: 'log' | 'coach'; text: string; status?: MessageRow['status']; for_date?: string | null; image_path?: string | null; parsed?: unknown; client_id?: string | null }): MessageRow {
  const id = db
    .prepare('INSERT INTO messages (user_id, role, channel, text, status, for_date, image_path, parsed, client_id) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(userId, m.role, m.channel, m.text, m.status ?? 'done', m.for_date ?? null, m.image_path ?? null, m.parsed === undefined ? null : JSON.stringify(m.parsed), m.client_id ?? null).lastInsertRowid;
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow;
}

function summarizeSessions(db: Db, userId: number, where: string, params: unknown[]): string {
  const rows = db
    .prepare(
      `SELECT s.date, e.name_en, st.reps, st.weight_kg, st.duration_s, st.added_weight_kg FROM sets st
       JOIN sessions s ON s.id = st.session_id JOIN exercises e ON e.id = st.exercise_id
       WHERE s.user_id = ? AND ${where} ORDER BY s.date, st.position`,
    )
    .all(userId, ...params) as { date: string; name_en: string; reps: number | null; weight_kg: number | null; duration_s: number | null; added_weight_kg: number | null }[];
  return rows
    .map((r) => `${r.date} ${r.name_en}: ${r.duration_s ? `${r.duration_s}s` : `${r.reps ?? '?'} reps`}${r.weight_kg ? ` @ ${r.weight_kg}kg` : ''}${r.added_weight_kg ? ` +${r.added_weight_kg}kg` : ''}`)
    .join('\n');
}

/**
 * Parses and applies one saved user message, at most once at a time. Throws ClaudeError when Claude is unavailable
 * (the message stays pending). When Claude answers in the wrong shape, the message is marked failed and the user is
 * asked to rephrase.
 */
export async function processMessage(db: Db, msg: MessageRow): Promise<HandleResult> {
  const current = db.prepare('SELECT status FROM messages WHERE id = ?').get(msg.id) as { status: string } | undefined;
  if (inFlight.has(msg.id) || current?.status !== 'pending') return { type: 'duplicate' };
  inFlight.add(msg.id);
  try {
    return await parseAndApply(db, msg);
  } catch (e) {
    if (e instanceof ClaudeError && !e.unavailable) {
      db.prepare("UPDATE messages SET status = 'failed' WHERE id = ?").run(msg.id);
      const reply = "I couldn't read that one. Could you say it again a bit differently?";
      saveMessage(db, msg.user_id, { role: 'assistant', channel: 'log', text: reply, for_date: msg.for_date });
      return { type: 'clarify', reply };
    }
    throw e;
  } finally {
    inFlight.delete(msg.id);
  }
}

async function parseAndApply(db: Db, msg: MessageRow): Promise<HandleResult> {
  const day = msg.for_date ?? localDate();
  const lastDates = (db.prepare('SELECT date FROM sessions WHERE user_id = ? AND date < ? ORDER BY date DESC LIMIT 3').all(msg.user_id, day) as { date: string }[]).map((r) => r.date);
  const parsed = await parseMessage(msg.text, {
    today: day,
    exercises: listExercises(db, msg.user_id).map((e) => ({ name_en: e.name_en, name_he: e.name_he, aliases: e.aliases })),
    knownFoods: knownFoods(db, msg.user_id),
    loggedFoods: loggedFoodLines(db, msg.user_id, addDays(day, -2), day),
    recent: lastDates.length ? summarizeSessions(db, msg.user_id, `s.date IN (${lastDates.map(() => '?').join(',')})`, lastDates) : '',
    todaySets: summarizeSessions(db, msg.user_id, 's.date = ?', [day]),
    todayPlan: planLines(db, msg.user_id, day),
    profile: (db.prepare('SELECT profile FROM users WHERE id = ?').get(msg.user_id) as { profile: string | null } | undefined)?.profile ?? '{}',
    recentChat: (db
      .prepare('SELECT role, text, status FROM messages WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT 8')
      .all(msg.user_id, msg.id) as { role: string; text: string; status: string }[])
      .reverse()
      .map((m) => `${m.role === 'user' ? 'User' : 'App'}${m.status === 'done' && m.role === 'user' ? '' : ` (${m.status})`}: ${m.text}`)
      .join('\n'),
  });
  const date = addDays(day, parsed.date_offset_days);
  const { result, foodBefore } = db.transaction(() => applyParsed(db, msg, parsed, date))();
  for (const m of parsed.remember ?? []) addMemory(db, msg.user_id, m.kind, m.text, 'chat');
  db.prepare("UPDATE messages SET status = 'done', parsed = ? WHERE id = ?").run(JSON.stringify(foodBefore.length ? { ...parsed, food_before: foodBefore } : parsed), msg.id);
  if ('reply' in result && result.reply) saveMessage(db, msg.user_id, { role: 'assistant', channel: 'log', text: result.reply, for_date: date, parsed: { format: 'markdown' } });
  return result;
}

/**
 * Applies everything one message asks for (sets, food, edits, removals, profile), not only its main kind. The AI writes
 * the reply before anything is applied, so whatever didn't work is added to it, and a reply is never kept when nothing
 * worked.
 */
function applyParsed(db: Db, msg: MessageRow, parsed: ParsedLog, date: string): { result: HandleResult; foodBefore: FoodBefore[] } {
  const userId = msg.user_id;
  if (parsed.kind === 'question') return { result: { type: 'question' }, foodBefore: [] };
  const wantsPlan = parsed.kind === 'plan' || !!parsed.plan_request?.trim();
  const logsSomething = !!(parsed.entries.length || parsed.food || parsed.food_edits?.length || parsed.corrections?.length || parsed.delete_exercises?.length || (parsed.profile_update && Object.keys(parsed.profile_update).length) || parsed.new_exercise || parsed.kind === 'undo');
  // Only a plan change: the coach handles the whole message (it can rewrite any day's plan).
  if (wantsPlan && !logsSomething) return { result: { type: 'question' }, foodBefore: [] };
  const r = applyParsedLogs(db, msg, parsed, date);
  if (wantsPlan) r.result = { ...r.result, askCoach: true };
  return r;
}

function applyParsedLogs(db: Db, msg: MessageRow, parsed: ParsedLog, date: string): { result: HandleResult; foodBefore: FoodBefore[] } {
  const userId = msg.user_id;
  const ask = (): HandleResult => ({ type: 'clarify', reply: parsed.clarification || parsed.reply || "I didn't catch that. What did you do?" });
  if (parsed.kind === 'other') return { result: ask(), foodBefore: [] };

  const done: string[] = [];
  const failed: string[] = [];
  const removed: string[] = [];
  let result: HandleResult | undefined;
  let foodBefore: FoodBefore[] = [];

  if (parsed.kind === 'undo') {
    const u = undoLast(db, userId);
    if (u.undone) removed.push(`Removed ${u.removed}`);
    else failed.push(u.reason!);
    result = { type: 'undone', reply: '' };
  }
  // "I didn't do X (I did Y instead)": remove X on that day first.
  for (const name of parsed.delete_exercises ?? []) {
    const d = deleteExerciseOnDay(db, userId, name, date);
    if (d.deleted) removed.push(`Removed ${d.exercise} (${d.deleted} sets)`);
    else failed.push(`couldn't find ${name} on that day`);
  }
  // Fixes go before new sets, so "the last set" is still the one the user saw.
  for (const c of parsed.corrections ?? []) {
    const r = applyCorrection(db, userId, c, date);
    if (r.corrected) done.push(`${c.exercise} fixed`);
    else failed.push(r.reason!);
  }
  if (parsed.food_edits?.length) {
    const e = applyFoodEdits(db, userId, parsed.food_edits);
    foodBefore = e.before;
    done.push(...e.changed);
    if (e.failed.length) failed.push(`couldn't find ${e.failed.length === 1 ? 'one food' : `${e.failed.length} foods`} in your log`);
  }
  if (done.length) result = { type: 'corrected', reply: '' };
  else if (removed.length && !result) result = { type: 'deleted', reply: '' };
  if (parsed.profile_update && Object.keys(parsed.profile_update).length) {
    const profile = updateProfile(db, userId, parsed.profile_update, date);
    done.push('Profile updated');
    result = { type: 'profile', reply: '', profile };
  }
  if (parsed.new_exercise) {
    const ex = createExercise(db, userId, { ...parsed.new_exercise, aliases: [] });
    onNewExercises([ex.id]);
    done.push(`Added ${ex.name_en}`);
    result = { type: 'exercise', reply: '', exercise: ex };
  }
  if (parsed.food) {
    const mealId = saveMeal(db, userId, date, parsed.food, { messageId: msg.id });
    done.push('Meal logged');
    result = { type: 'food', reply: '', date, mealId };
  }
  if (parsed.entries.length) {
    const applied = applyLog(db, userId, msg.id, parsed, date);
    done.push('Logged');
    result = { type: 'logged', reply: '', date, ...applied };
    if (applied.newExerciseIds.length) onNewExercises(applied.newExerciseIds);
  }

  const worked = done.length > 0 || removed.length > 0;
  if (!worked && !failed.length) return { result: ask(), foodBefore };
  const said = parsed.kind === 'undo' ? '' : parsed.reply;
  const parts = worked ? [[...removed, said || done.join(', ')].filter(Boolean).join(' · ') + (said ? '' : ' ✓')] : [];
  if (failed.length) parts.push(`Not changed: ${failed.join('; ')}.`);
  return { result: { ...(result ?? { type: 'corrected' }), reply: parts.join('\n\n') } as HandleResult, foodBefore };
}

export interface SendOptions {
  /** Set by the client once per message, so a resend (flaky network, offline queue) is never logged twice. */
  clientId?: string;
  /** When the message was written (ms). Offline messages keep that day, up to 3 days back. */
  createdAt?: number;
}

/** The local date a message belongs to: the day it was written, never in the future, at most 3 days back. */
export function dateForMessage(now: Date, createdAt?: number): string {
  const today = localDate(now);
  if (!createdAt || !Number.isFinite(createdAt)) return today;
  const d = localDate(new Date(createdAt));
  if (d > today) return today;
  const floor = addDays(today, -3);
  return d < floor ? floor : d;
}

export async function handleUserMessage(db: Db, user: User, text: string, now: Date = new Date(), opts: SendOptions = {}): Promise<{ message: MessageRow; result: HandleResult }> {
  if (opts.clientId) {
    const existing = db.prepare('SELECT * FROM messages WHERE user_id = ? AND client_id = ?').get(user.id, opts.clientId) as MessageRow | undefined;
    if (existing) return { message: existing, result: { type: existing.status === 'pending' ? 'pending' : 'duplicate' } };
  }
  // The same text again within 45 s is an impatient resend, not a new set (sets are minutes apart).
  const recent = db
    .prepare("SELECT * FROM messages WHERE user_id = ? AND role = 'user' AND channel = 'log' AND text = ? AND status != 'undone' AND created_at >= datetime(?, 'unixepoch') ORDER BY id DESC LIMIT 1")
    .get(user.id, text, Math.floor(now.getTime() / 1000) - 45) as MessageRow | undefined;
  if (recent) return { message: recent, result: { type: 'duplicate' } };
  const message = saveMessage(db, user.id, { role: 'user', channel: 'log', text, status: 'pending', for_date: dateForMessage(now, opts.createdAt), client_id: opts.clientId ?? null });
  try {
    return { message, result: await processMessage(db, message) };
  } catch (e) {
    if (e instanceof ClaudeError) return { message, result: { type: 'pending' } };
    throw e;
  }
}

export { getExercise };

export function notifyLateQuestion(msg: MessageRow, moveToCoach = true): void {
  onLateQuestion(msg, moveToCoach);
}

/** Today's coach plan as numbered lines ("1. Lat Pulldown · 4×6-10 · 60 kg"), so "#2" can be resolved. */
function planLines(db: Db, userId: number, date: string): string {
  const r = db.prepare("SELECT content FROM coach_reports WHERE user_id = ? AND date = ? AND kind = 'daily'").get(userId, date) as { content: string } | undefined;
  if (!r) return '';
  try {
    const ex = (JSON.parse(r.content).today?.exercises ?? []) as { name: string; sets: number; reps: string; target_kg?: number }[];
    return ex.map((e, i) => `${i + 1}. ${e.name} · ${e.sets}×${e.reps}${e.target_kg ? ` · ${e.target_kg} kg` : ''}`).join('\n');
  } catch {
    return '';
  }
}

/** Foods logged before (newest version of each name, last 90 days), so "my multivitamin" reuses the same product. */
function knownFoods(db: Db, userId: number): string {
  const rows = db
    .prepare(
      `SELECT fi.name, fi.amount, fi.kcal, fi.protein_g, fi.carbs_g, fi.fat_g, fi.fiber_g, fi.micros, m.date FROM food_items fi
       JOIN meals m ON m.id = fi.meal_id WHERE m.user_id = ? AND m.date >= date('now', '-90 days') ORDER BY fi.id DESC`,
    )
    .all(userId) as { name: string; amount: string | null; kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number; micros: string; date: string }[];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    const key = r.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(JSON.stringify({ name: r.name, amount: r.amount, kcal: r.kcal, protein_g: r.protein_g, carbs_g: r.carbs_g, fat_g: r.fat_g, fiber_g: r.fiber_g, micros: JSON.parse(r.micros || '{}'), last: r.date }));
    if (out.length >= 80) break;
  }
  return out.join('\n');
}
