import { type Db, json } from '../db.js';

export type ExerciseKind = 'weight' | 'bodyweight' | 'timed';

export interface Exercise {
  id: number;
  user_id: number;
  name_en: string;
  name_he: string | null;
  aliases: string[];
  muscles: string[];
  equipment: string | null;
  kind: ExerciseKind;
  image_path: string | null;
  /** All frames of the movement (start, end...), image_path is the first. Empty for a single picture. */
  image_frames: string[];
  image_source: 'library' | 'generated' | 'photo' | 'none';
  library_id: string | null;
  created_at: string;
}

export interface NewExercise {
  name_en: string;
  name_he?: string | null;
  aliases?: string[];
  muscles?: string[];
  equipment?: string | null;
  kind: ExerciseKind;
}

/** Lowercase, no quote marks or geresh, single spaces: "בנץ'" = "בנץ׳" = "בנץ". */
export function normalizeName(s: string): string {
  return s.toLowerCase().replace(/['"`׳״‘’“”]/g, '').replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim();
}

type Row = Omit<Exercise, 'aliases' | 'muscles' | 'image_frames'> & { aliases: string; muscles: string; image_frames: string };

export function toExercise(r: Row): Exercise {
  return { ...r, aliases: json.parse<string[]>(r.aliases, []), muscles: json.parse<string[]>(r.muscles, []), image_frames: json.parse<string[]>(r.image_frames, []) };
}

export function getExercise(db: Db, id: number): Exercise | null {
  const r = db.prepare('SELECT * FROM exercises WHERE id = ?').get(id) as Row | undefined;
  return r ? toExercise(r) : null;
}

export function listExercises(db: Db, userId: number): Exercise[] {
  return (db.prepare('SELECT * FROM exercises WHERE user_id = ? ORDER BY name_en').all(userId) as Row[]).map(toExercise);
}

function namesOf(e: Pick<Exercise, 'name_en' | 'name_he' | 'aliases'>): string[] {
  return [e.name_en, e.name_he ?? '', ...e.aliases].map(normalizeName).filter(Boolean);
}

export function findExercise(db: Db, userId: number, name: string): Exercise | null {
  const n = normalizeName(name);
  if (!n) return null;
  return listExercises(db, userId).find((e) => namesOf(e).includes(n)) ?? null;
}

export function addAlias(db: Db, exerciseId: number, alias: string): void {
  const e = getExercise(db, exerciseId);
  if (!e) return;
  const n = normalizeName(alias);
  if (!n || namesOf(e).includes(n)) return;
  db.prepare('UPDATE exercises SET aliases = ? WHERE id = ?').run(JSON.stringify([...e.aliases, n]), exerciseId);
}

/** Creates the exercise, or returns the existing one if any of its names is already known (merging new names in). */
export function createExercise(db: Db, userId: number, input: NewExercise): Exercise {
  const names = [input.name_en, input.name_he ?? '', ...(input.aliases ?? [])].filter(Boolean);
  for (const n of names) {
    const found = findExercise(db, userId, n);
    if (found) {
      for (const a of names) addAlias(db, found.id, a);
      if (!found.name_he && input.name_he) db.prepare('UPDATE exercises SET name_he = ? WHERE id = ?').run(input.name_he, found.id);
      return getExercise(db, found.id)!;
    }
  }
  const aliases = [...new Set((input.aliases ?? []).map(normalizeName).filter(Boolean))];
  const id = db
    .prepare('INSERT INTO exercises (user_id, name_en, name_he, aliases, muscles, equipment, kind) VALUES (?,?,?,?,?,?,?)')
    .run(userId, input.name_en.trim(), input.name_he?.trim() || null, JSON.stringify(aliases), JSON.stringify(input.muscles ?? []), input.equipment ?? null, input.kind)
    .lastInsertRowid;
  return getExercise(db, Number(id))!;
}
