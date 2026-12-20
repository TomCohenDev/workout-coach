import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { askClaude } from '../ai/claude.js';
import { enqueue } from '../ai/queue.js';
import type { Db } from '../db.js';
import { cacheLibraryImages, type LibraryEntry, libraryEntry, searchLibrary } from '../library.js';
import { sanitizeSvg } from '../svg.js';
import { type Exercise, getExercise } from './resolve.js';

const pickSchema = z.object({ library_id: z.string().nullable() });
const svgSchema = z.object({ start: z.string(), end: z.string() });

export const SVG_STYLE = `Draw two simple, clean pictograms of a person doing this exercise, showing the motion: "start" is the
starting position and "end" the end of the movement, with identical framing so they can be flipped between as an
animation. Each is a single inline SVG: viewBox="0 0 512 512", no width/height attributes, transparent background,
strokes and fills in currentColor only (one colour), stroke-width 14, round line caps and joins, a stick-figure-like
but well-proportioned person, the machine or equipment if any, no text, no gradients, no scripts.
Return JSON {"start": "<svg ...>...</svg>", "end": "<svg ...>...</svg>"}.`;

/**
 * Finds pictures of the movement for an exercise: the free library first (start and end photos), then two
 * Claude-drawn SVG frames; 'none' if both fail. Two small low-effort calls at most, once per new exercise.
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

const lastTry = new Map<number, number>();
const RETRY_AFTER_MS = 24 * 3_600_000;

export async function assignImage(db: Db, exerciseId: number, mediaDir: string): Promise<void> {
  const ex = getExercise(db, exerciseId);
  if (!ex || ex.image_source === 'photo') return;
  // At most one lookup per exercise per day, so a failing one doesn't spend Claude calls every 10 minutes.
  if (Date.now() - (lastTry.get(exerciseId) ?? 0) < RETRY_AFTER_MS) return;
  lastTry.set(exerciseId, Date.now());
  const set = (frames: string[], source: Exercise['image_source'], libraryId: string | null = null) =>
    db
      .prepare('UPDATE exercises SET image_path = ?, image_frames = ?, image_source = ?, library_id = COALESCE(?, library_id) WHERE id = ? AND image_source != ?')
      .run(frames[0] ?? null, JSON.stringify(frames.length > 1 ? frames : []), source, libraryId, exerciseId, 'photo');
  try {
    const direct = pickLibraryEntry(ex);
    if (direct) {
      const frames = await cacheLibraryImages(direct, mediaDir);
      if (frames.length) return void set(frames, 'library', direct.id);
    }
    const candidates = searchLibrary(ex.name_en, 10);
    if (candidates.length) {
      const pick = await enqueue(() =>
        askClaude({
          purpose: 'image-pick',
          system: 'You match a gym exercise to the same movement in an exercise library. Pick a candidate only if it is the same exercise (same movement and equipment); otherwise null.',
          prompt: `EXERCISE: ${JSON.stringify({ name: ex.name_en, equipment: ex.equipment, muscles: ex.muscles })}\nCANDIDATES: ${JSON.stringify(candidates.map((c) => ({ id: c.id, name: c.name, equipment: c.equipment })))}`,
          schema: pickSchema,
          effort: 'low',
          timeoutMs: 90_000,
        }),
      );
      const entry = pick.data.library_id ? libraryEntry(pick.data.library_id) : undefined;
      if (entry) {
        const frames = await cacheLibraryImages(entry, mediaDir);
        if (frames.length) return void set(frames, 'library', entry.id);
      }
    }
    const drawn = await enqueue(() =>
      askClaude({ purpose: 'image-svg', system: SVG_STYLE, prompt: `Exercise: ${ex.name_en} (${ex.equipment ?? 'any equipment'})`, schema: svgSchema, effort: 'low', timeoutMs: 120_000 }),
    );
    const frames: string[] = [];
    await mkdir(path.join(mediaDir, 'generated'), { recursive: true });
    for (const [i, svg] of [drawn.data.start, drawn.data.end].entries()) {
      const clean = sanitizeSvg(svg);
      if (!clean) continue;
      const rel = `generated/${ex.id}-${Date.now()}-${i}.svg`;
      await writeFile(path.join(mediaDir, rel), clean);
      frames.push(rel);
    }
    set(frames, frames.length ? 'generated' : 'none');
  } catch {
    set([], 'none');
  }
}

/** Exercises still without a picture (e.g. Claude was down when they were created). */
export function exercisesMissingImages(db: Db): number[] {
  return (db.prepare("SELECT id FROM exercises WHERE image_path IS NULL AND image_source = 'none'").all() as { id: number }[]).map((r) => r.id);
}

/** Explicit picture edits have separate files. Only detach photos copied from chat. */
export function detachChatPictures(db: Db): void {
  db.prepare(`UPDATE exercises SET image_source = 'none', image_path = NULL, image_frames = '[]'
    WHERE image_source = 'photo' AND EXISTS (
      SELECT 1 FROM messages m WHERE m.user_id = exercises.user_id AND m.role = 'user'
        AND m.image_path = exercises.image_path
    )`).run();
}
