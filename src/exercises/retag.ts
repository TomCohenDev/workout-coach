import { z } from 'zod';
import { askClaude } from '../ai/claude.js';
import { type Db, json } from '../db.js';
import { canonicalMuscle, knownMuscle, muscleVocabulary, SPLIT } from '../muscles.js';

const answer = z.object({ exercises: z.array(z.object({ id: z.number().int(), muscles: z.array(z.string()) })) });

const SYSTEM = `You re-tag gym exercises with the muscles they train. Some big muscles are split into parts that need
different exercises. For each exercise, return its muscles: lowercase, the main one first, then helpers. For split
muscles use only their part names, never the whole name. Vocabulary: ${muscleVocabulary()}.
Examples: lateral raise → side delts; face pull → rear delts, middle back; bench press → mid chest, front delts,
triceps lateral head, triceps medial head; incline curl → biceps long head, brachialis; skull crusher → triceps long
head, triceps lateral head; seated calf raise → soleus; neck curl → neck flexors. Keep unsplit muscles as they are.
Return one entry per exercise id you were given.`;

/** Exercises not yet checked whose muscles still use a split muscle's whole name. */
export function needsRetag(db: Db): { id: number; name_en: string; muscles: string[] }[] {
  const rows = db.prepare('SELECT id, name_en, muscles FROM exercises WHERE parts_checked = 0 ORDER BY id').all() as { id: number; name_en: string; muscles: string }[];
  return rows
    .map((r) => ({ id: r.id, name_en: r.name_en, muscles: json.parse<string[]>(r.muscles, []) }))
    .filter((e) => e.muscles.some((m) => canonicalMuscle(m) in SPLIT));
}

/** Failed calls per batch (keyed by its first exercise id), per database; a batch is given up after MAX_FAILURES. */
const failuresByDb = new WeakMap<Db, Map<number, number>>();
const MAX_FAILURES = 3;

/**
 * One-time pass that re-tags old exercises with muscle parts, in batches. Every exercise in an answered batch is marked
 * checked (answered or not), so it is never sent again. An answer with a name outside the vocabulary keeps that
 * exercise's old tags (old history must not lose its muscle). A failed call leaves its batch for the next run and stops;
 * after 3 failures the batch is marked checked with its old tags. Returns how many exercises got new muscles.
 */
export async function retagExercises(db: Db, batchSize = 25): Promise<number> {
  const todo = needsRetag(db);
  const failures = failuresByDb.get(db) ?? new Map<number, number>();
  failuresByDb.set(db, failures);
  let updated = 0;
  for (let i = 0; i < todo.length; i += batchSize) {
    const batch = todo.slice(i, i + batchSize);
    let out: z.infer<typeof answer>;
    try {
      out = (await askClaude({ purpose: 'retag-muscles', system: SYSTEM, prompt: `<data>${JSON.stringify(batch)}</data>`, schema: answer, effort: 'low', timeoutMs: 3 * 60_000 })).data;
    } catch {
      const n = (failures.get(batch[0]!.id) ?? 0) + 1;
      failures.set(batch[0]!.id, n);
      if (n >= MAX_FAILURES) {
        db.transaction(() => batch.forEach((e) => db.prepare('UPDATE exercises SET parts_checked = 1 WHERE id = ?').run(e.id)))();
        failures.delete(batch[0]!.id);
      }
      return updated;
    }
    const ids = new Set(batch.map((e) => e.id));
    db.transaction(() => {
      for (const e of out.exercises) {
        const muscles = [...new Set(e.muscles.map(canonicalMuscle).filter(Boolean))];
        if (!ids.has(e.id) || !muscles.length || !muscles.every(knownMuscle)) continue;
        db.prepare('UPDATE exercises SET muscles = ? WHERE id = ?').run(JSON.stringify(muscles), e.id);
        updated++;
      }
      for (const id of ids) db.prepare('UPDATE exercises SET parts_checked = 1 WHERE id = ?').run(id);
    })();
  }
  return updated;
}
