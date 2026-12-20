import { type Db, json } from '../db.js';
import { addAlias, createExercise, type Exercise, findExercise, getExercise } from '../exercises/resolve.js';
import { type FoodBefore, restoreFoods } from '../food.js';
import { detectPRs, type PR, type SetLike } from '../progress.js';
import type { ParsedLog } from './parse.js';

export interface SetRow {
  id: number;
  session_id: number;
  exercise_id: number;
  position: number;
  reps: number | null;
  weight_kg: number | null;
  duration_s: number | null;
  added_weight_kg: number | null;
  rpe: number | null;
  message_id: number | null;
}

export interface ApplyResult {
  added: { exercise: Exercise; sets: SetRow[] }[];
  prs: PR[];
  newExerciseIds: number[];
}

export function sessionFor(db: Db, userId: number, date: string): number {
  db.prepare('INSERT OR IGNORE INTO sessions (user_id, date) VALUES (?, ?)').run(userId, date);
  return (db.prepare('SELECT id FROM sessions WHERE user_id = ? AND date = ?').get(userId, date) as { id: number }).id;
}

export function applyLog(db: Db, userId: number, messageId: number, parsed: ParsedLog, date: string): ApplyResult {
  return db.transaction(() => {
    const sessionId = sessionFor(db, userId, date);
    const result: ApplyResult = { added: [], prs: [], newExerciseIds: [] };
    let position = (db.prepare('SELECT COALESCE(MAX(position), -1) p FROM sets WHERE session_id = ?').get(sessionId) as { p: number }).p + 1;
    const newSets: SetLike[] = [];
    for (const entry of parsed.entries) {
      let ex = findExercise(db, userId, entry.exercise) ?? findExercise(db, userId, entry.said_as) ?? (entry.exercise_he ? findExercise(db, userId, entry.exercise_he) : null);
      if (!ex) {
        ex = createExercise(db, userId, { name_en: entry.exercise, name_he: entry.exercise_he, aliases: [entry.said_as], muscles: entry.muscles, equipment: entry.equipment, kind: entry.kind });
        result.newExerciseIds.push(ex.id);
      } else {
        addAlias(db, ex.id, entry.said_as);
      }
      const rows: SetRow[] = [];
      for (const s of entry.sets) {
        const id = db
          .prepare('INSERT INTO sets (session_id, exercise_id, position, reps, weight_kg, duration_s, added_weight_kg, message_id) VALUES (?,?,?,?,?,?,?,?)')
          .run(sessionId, ex.id, position++, s.reps ?? null, s.weight_kg ?? null, s.duration_s ?? null, s.added_weight_kg ?? null, messageId).lastInsertRowid;
        rows.push(db.prepare('SELECT * FROM sets WHERE id = ?').get(id) as SetRow);
        newSets.push({ exercise_id: ex.id, reps: s.reps ?? null, weight_kg: s.weight_kg ?? null, added_weight_kg: s.added_weight_kg ?? null });
      }
      result.added.push({ exercise: getExercise(db, ex.id)!, sets: rows });
    }
    if (parsed.session_note?.trim()) appendSessionNote(db, sessionId, parsed.session_note.trim());
    const exIds = [...new Set(newSets.map((s) => s.exercise_id))];
    if (exIds.length) {
      const history = db
        .prepare(
          `SELECT st.exercise_id, st.reps, st.weight_kg, st.added_weight_kg FROM sets st JOIN sessions s ON s.id = st.session_id
           WHERE s.user_id = ? AND st.exercise_id IN (${exIds.map(() => '?').join(',')}) AND (st.message_id IS NULL OR st.message_id != ?)`,
        )
        .all(userId, ...exIds, messageId) as SetLike[];
      result.prs = detectPRs(history, newSets);
    }
    return result;
  })();
}

export function applyCorrection(
  db: Db,
  userId: number,
  c: NonNullable<ParsedLog['corrections']>[number],
  date: string,
): { corrected: boolean; reason?: string } {
  const today = db
    .prepare('SELECT st.* FROM sets st JOIN sessions s ON s.id = st.session_id WHERE s.user_id = ? AND s.date = ? ORDER BY st.position')
    .all(userId, date) as SetRow[];
  if (!today.length) return { corrected: false, reason: 'Nothing logged today to correct' };
  const ex = findExercise(db, userId, c.exercise);
  const sets = ex ? today.filter((s) => s.exercise_id === ex.id) : [];
  const pool = sets.length ? sets : today.filter((s) => s.exercise_id === today.at(-1)!.exercise_id);
  const idx = c.set_index === undefined || c.set_index === -1 ? pool.length - 1 : c.set_index - 1;
  const target = pool[idx];
  if (!target) return { corrected: false, reason: `There is no set ${c.set_index} to correct` };
  db.prepare('UPDATE sets SET reps = COALESCE(?, reps), weight_kg = COALESCE(?, weight_kg) WHERE id = ?').run(c.reps ?? null, c.weight_kg ?? null, target.id);
  return { corrected: true };
}

/** Removes every set of one exercise on one day. */
export function deleteExerciseOnDay(db: Db, userId: number, name: string, date: string): { deleted: number; exercise?: string } {
  const ex = findExercise(db, userId, name);
  if (!ex) return { deleted: 0 };
  const r = db
    .prepare('DELETE FROM sets WHERE exercise_id = ? AND session_id IN (SELECT id FROM sessions WHERE user_id = ? AND date = ?)')
    .run(ex.id, userId, date);
  return { deleted: r.changes, exercise: ex.name_en };
}

/** What a log message added, e.g. "Bench Press, Pec Deck Fly (16 Dec)". */
function describeLog(db: Db, messageId: number): string {
  const rows = db
    .prepare('SELECT DISTINCT e.name_en, s.date FROM sets st JOIN exercises e ON e.id = st.exercise_id JOIN sessions s ON s.id = st.session_id WHERE st.message_id = ?')
    .all(messageId) as { name_en: string; date: string }[];
  if (!rows.length) {
    const meal = db.prepare("SELECT meal, date, (SELECT group_concat(name, ', ') FROM food_items WHERE meal_id = meals.id) AS foods FROM meals WHERE message_id = ?").get(messageId) as { meal: string | null; date: string; foods: string | null } | undefined;
    return meal ? `${meal.meal ?? 'meal'}: ${meal.foods ?? ''}` : 'the last log';
  }
  const d = new Date(`${rows[0]!.date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${rows.map((r) => r.name_en).join(', ')} (${d})`;
}

/** Removes the sets of the most recent log message (whatever date it was logged for), takes back its food edits, and says what it removed. */
export function undoLast(db: Db, userId: number): { undone: boolean; reason?: string; removed?: string } {
  const m = db
    .prepare(
      `SELECT m.id, m.parsed FROM messages m WHERE m.user_id = ? AND m.channel = 'log' AND m.role = 'user' AND m.status = 'done'
       AND (EXISTS (SELECT 1 FROM sets st WHERE st.message_id = m.id) OR EXISTS (SELECT 1 FROM meals ml WHERE ml.message_id = m.id)
            OR m.parsed LIKE '%"food_before":[{%')
       ORDER BY m.id DESC LIMIT 1`,
    )
    .get(userId) as { id: number; parsed: string | null } | undefined;
  if (!m) return { undone: false, reason: 'Nothing to undo' };
  const before = json.parse<{ food_before?: FoodBefore[] }>(m.parsed, {}).food_before ?? [];
  const added = db.prepare('SELECT 1 FROM sets WHERE message_id = ? UNION SELECT 1 FROM meals WHERE message_id = ?').get(m.id, m.id);
  const removed = [added && describeLog(db, m.id), before.length && `the change to ${[...new Set(before.map((b) => b.row.name))].join(', ')}`].filter(Boolean).join(' + ');
  db.transaction(() => {
    restoreFoods(db, before);
    db.prepare('DELETE FROM sets WHERE message_id = ?').run(m.id);
    db.prepare('DELETE FROM meals WHERE message_id = ?').run(m.id);
    db.prepare("UPDATE messages SET status = 'undone' WHERE id = ?").run(m.id);
  })();
  return { undone: true, removed };
}

/** Adds a line to the day's notes (the coach reads them), never replacing what's there. */
export function appendSessionNote(db: Db, sessionId: number, note: string): void {
  const cur = (db.prepare('SELECT notes FROM sessions WHERE id = ?').get(sessionId) as { notes: string | null } | undefined)?.notes;
  if (cur?.includes(note)) return;
  db.prepare('UPDATE sessions SET notes = ? WHERE id = ?').run(cur ? `${cur}
• ${note}` : `• ${note}`, sessionId);
}
