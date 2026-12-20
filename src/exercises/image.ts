import { z } from 'zod';
import { askClaude } from '../ai/claude.js';
import { enqueue } from '../ai/queue.js';
import type { Db } from '../db.js';
import { cacheLibraryImages, library, type LibraryEntry, libraryEntry, searchLibrary } from '../library.js';
import { type Exercise, getExercise } from './resolve.js';

/**
 * Finds pictures of the movement for an exercise from the free library (start and end photos): a clear name match
 * without Claude, else Claude picks the closest movement from the whole library; 'none' when nothing is similar.
 */
// Common names that differ from the library's ("back squat" is its "barbell squat").
const ALIASES: [RegExp, string][] = [
  [/\bback squat\b/, 'barbell squat'],
  [/\brdl\b/, 'romanian deadlift'],
  [/\bohp\b/, 'overhead press'],
];
/** Lowercase words, no filler, singular ("curls" = "curl", "rows" = "row"). */
const words = (s: string) => {
  let t = s.toLowerCase();
  for (const [re, to] of ALIASES) t = t.replace(re, to);
  return t
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !['to', 'the', 'a', 'with', 'machine'].includes(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
};

/**
 * A library entry without asking Claude: a stored library_id, else a candidate whose name holds every word of the
 * exercise's name and whose equipment matches. An exact name wins. null when it isn't clear.
 */
export function pickLibraryEntry(ex: Pick<Exercise, 'name_en' | 'equipment' | 'library_id'>): LibraryEntry | null {
  if (ex.library_id) {
    const stored = libraryEntry(ex.library_id);
    if (stored) return stored;
  }
  const q = words(ex.name_en);
  if (!q.length) return null;
  const eq = ex.equipment?.toLowerCase();
  const fits = searchLibrary(q.join(" "), 60).filter((c) => {
    const w = words(c.name);
    return q.every((x) => w.includes(x)) && (!eq || !c.equipment || c.equipment.toLowerCase() === eq);
  });
  return fits.find((c) => words(c.name).join(' ') === q.join(' ')) ?? fits[0] ?? null;
}

const lastTryByDb = new WeakMap<Db, Map<number, number>>();
const RETRY_AFTER_MS = 24 * 3_600_000;

export async function assignImage(db: Db, exerciseId: number, mediaDir: string): Promise<void> {
  const ex = getExercise(db, exerciseId);
  if (!ex || ex.image_source === 'photo') return;
  const lastTry = lastTryByDb.get(db) ?? new Map<number, number>();
  lastTryByDb.set(db, lastTry);
  // At most one lookup per exercise per day, so a failing one doesn't spend Claude calls every 10 minutes.
  if (Date.now() - (lastTry.get(exerciseId) ?? 0) < RETRY_AFTER_MS) return;
  lastTry.set(exerciseId, Date.now());
  const set = (frames: string[], source: Exercise['image_source'], libraryId: string | null = null) =>
    db
      .prepare('UPDATE exercises SET image_path = ?, image_frames = ?, image_source = ?, library_id = COALESCE(?, library_id) WHERE id = ? AND image_source != ?')
      .run(frames[0] ?? null, JSON.stringify(frames.length > 1 ? frames : []), source, libraryId, exerciseId, 'photo');
  try {
    const entry = pickLibraryEntry(ex) ?? (await pickClosestLibrary([{ name: ex.name_en, equipment: ex.equipment, muscles: ex.muscles }])).get(ex.name_en);
    if (entry) {
      const frames = await cacheLibraryImages(entry, mediaDir);
      if (frames.length) return void set(frames, 'library', entry.id);
    }
    // Nothing similar in the library: no picture (the app shows the name). Drawn pictures looked like stick figures.
    if (ex.image_source !== 'library') set([], 'none');
  } catch {
    /* Claude or the download failed: keep what it has and try again another day */
  }
}

const closestSchema = z.object({ picks: z.array(z.object({ name: z.string(), library_id: z.string().nullable() })) });

/**
 * One low-effort Claude call that picks, for each exercise, the library entry showing the same movement or the closest
 * variation, from the whole library (id | name | equipment): name search alone misses synonyms such as
 * "chest-supported row" = "Dumbbell Incline Row". Names with nothing similar are left out. Throws if the call fails.
 */
export async function pickClosestLibrary(items: { name: string; equipment?: string | null; muscles?: string[] }[]): Promise<Map<string, LibraryEntry>> {
  const out = new Map<string, LibraryEntry>();
  if (!items.length) return out;
  const catalogue = library()
    .filter((e) => e.images.length)
    .map((e) => `${e.id} | ${e.name} | ${e.equipment ?? '-'}`)
    .join('\n');
  const r = await enqueue(() =>
    askClaude({
      purpose: 'picture-pick',
      system:
        'For each gym exercise, pick the library entry (by id) that shows the same movement: the same exercise, or else the closest variation with the same body position and movement (a machine version may use the free-weight or cable equivalent, e.g. "Chest-Supported Machine Row" = an incline-bench dumbbell row; "Hiking" = walking or trail running). Prefer a picture of a similar movement over none. Use null only when nothing in the library resembles it.',
      prompt: `EXERCISES: ${JSON.stringify(items)}\nLIBRARY (id | name | equipment):\n${catalogue}`,
      schema: closestSchema,
      effort: 'low',
      timeoutMs: 90_000,
    }),
  );
  const names = new Set(items.map((i) => i.name));
  for (const p of r.data.picks) {
    const entry = p.library_id ? libraryEntry(p.library_id) : undefined;
    if (entry && entry.images.length && names.has(p.name)) out.set(p.name, entry);
  }
  return out;
}

/** Exercises still without a real picture (e.g. Claude was down when they were created). */
export function exercisesMissingImages(db: Db): number[] {
  // Also drawn (stick-figure) pictures from before: they get a real photo when the library has a similar movement.
  return (db.prepare("SELECT id FROM exercises WHERE (image_path IS NULL AND image_source = 'none') OR image_source = 'generated'").all() as { id: number }[]).map((r) => r.id);
}

/** Explicit picture edits have separate files. Only detach photos copied from chat. */
export function detachChatPictures(db: Db): void {
  db.prepare(`UPDATE exercises SET image_source = 'none', image_path = NULL, image_frames = '[]'
    WHERE image_source = 'photo' AND EXISTS (
      SELECT 1 FROM messages m WHERE m.user_id = exercises.user_id AND m.role = 'user'
        AND m.image_path = exercises.image_path
    )`).run();
}
