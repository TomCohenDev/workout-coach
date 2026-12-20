import path from 'node:path';
import type { Db } from '../db.js';
import { cacheLibraryImages } from '../library.js';
import { pickClosestLibrary, pickLibraryEntry } from './image.js';
import { json } from '../db.js';
import { findExercise, normalizeName } from './resolve.js';

/** A picture for an exercise the coach names (plans, fixes, reviews, chat answers). */
export interface Picture {
  image_path: string | null;
  image_frames: string[];
  image_source: 'library' | 'generated' | 'photo';
}

let mediaDir = path.join(process.env.DATA_DIR ?? './data', 'media');
export function setMediaDir(dir: string): void {
  mediaDir = dir;
}

/**
 * Pictures for exercise names: the athlete's own exercise (their photo or its picture) first, then a clear match in the
 * free library (frames downloaded once). No Claude call: unknown names simply get no picture.
 */
export async function exercisePictures(db: Db, userId: number, names: string[], dir = mediaDir): Promise<Record<string, Picture>> {
  const out: Record<string, Picture> = {};
  for (const name of [...new Set(names.map((n) => n.trim()).filter(Boolean))]) {
    const own = findExercise(db, userId, name);
    if (own?.image_path && own.image_source !== 'none' && own.image_source !== 'generated') {
      out[name] = { image_path: own.image_path, image_frames: own.image_frames, image_source: own.image_source };
      continue;
    }
    const cached = fromCache(db, name);
    if (cached) {
      out[name] = cached;
      continue;
    }
    const entry = pickLibraryEntry({ name_en: own?.name_en ?? name, equipment: own?.equipment ?? null, library_id: own?.library_id ?? null });
    if (!entry) continue;
    try {
      const frames = await cacheLibraryImages(entry, dir);
      if (frames.length) out[name] = { image_path: frames[0]!, image_frames: frames.length > 1 ? frames : [], image_source: 'library' };
    } catch {
      /* no picture is fine */
    }
  }
  return out;
}

let autoFill = true;
/** Tests turn off the automatic Claude picture pick inside reports, reviews and chat answers. */
export function setAutoPictureFill(on: boolean): void {
  autoFill = on;
}

/**
 * For names the quick match missed: one low-effort Claude call picks the closest movement from the whole library for
 * all of them at once (results cached per name). Returns the full map (existing + newly found).
 */
export async function fillMissingPictures(db: Db, userId: number, names: string[], have: Record<string, Picture>, dir = mediaDir, force = false): Promise<Record<string, Picture>> {
  if (!autoFill && !force) return have;
  const missing = [...new Set(names)].filter((n) => !have[n]);
  if (!missing.length) return have;
  try {
    const picks = await pickClosestLibrary(missing.map((name) => ({ name })));
    const out = { ...have };
    for (const [name, entry] of picks) {
      const frames = await cacheLibraryImages(entry, dir);
      if (frames.length) out[name] = toCache(db, name, { image_path: frames[0]!, image_frames: frames.length > 1 ? frames : [], image_source: 'library' });
    }
    void userId;
    return out;
  } catch {
    return have;
  }
}

function fromCache(db: Db, name: string): Picture | null {
  const r = db.prepare('SELECT image_path, image_frames, image_source FROM picture_cache WHERE name = ?').get(normalizeName(name)) as
    | { image_path: string; image_frames: string; image_source: Picture['image_source'] }
    | undefined;
  // Drawn pictures from before don't count: the name gets a real photo instead.
  return r && r.image_source !== 'generated' ? { image_path: r.image_path, image_frames: json.parse(r.image_frames, []), image_source: r.image_source } : null;
}

function toCache(db: Db, name: string, p: Picture): Picture {
  db.prepare('INSERT OR REPLACE INTO picture_cache (name, image_path, image_frames, image_source) VALUES (?,?,?,?)').run(normalizeName(name), p.image_path, JSON.stringify(p.image_frames), p.image_source);
  return p;
}

/** A stored picture that still needs replacing: missing, or a drawn picture from before. */
const needs = (p: Picture | undefined) => !p || p.image_source === 'generated';
/** Stored pictures without the drawn ones, so those names are looked up again. */
const real = (pics: Record<string, Picture> | undefined) => Object.fromEntries(Object.entries(pics ?? {}).filter(([, p]) => !needs(p)));

const marked = (text: string) => [...new Set([...text.matchAll(/\[\[([^\]]{2,60})\]\]/g)].map((m) => m[1]!.trim()))];

/**
 * Fills pictures that are still missing in recent chat answers, plans and reviews (last 30 days), so every exercise
 * the coach names ends up with a picture. Returns how many stored items were updated.
 */
export async function backfillPictures(db: Db, dir = mediaDir): Promise<number> {
  let updated = 0;
  const msgs = db
    .prepare("SELECT id, user_id, text, parsed FROM messages WHERE role = 'assistant' AND parsed LIKE '%\"format\":\"markdown\"%' AND created_at >= datetime('now', '-30 days')")
    .all() as { id: number; user_id: number; text: string; parsed: string }[];
  for (const m of msgs) {
    const p = json.parse<{ pictures?: Record<string, Picture> }>(m.parsed, {});
    const names = marked(m.text);
    if (!names.some((n) => needs(p.pictures?.[n]))) continue;
    const have = { ...real(p.pictures), ...(await exercisePictures(db, m.user_id, names.filter((n) => needs(p.pictures?.[n])), dir)) };
    const all = await fillMissingPictures(db, m.user_id, names, have, dir, true);
    db.prepare('UPDATE messages SET parsed = ? WHERE id = ?').run(JSON.stringify({ ...p, exercises: names, pictures: all }), m.id);
    updated++;
  }
  const docs: { table: 'coach_reports' | 'coach_reviews'; names: (c: Record<string, unknown>) => string[] }[] = [
    { table: 'coach_reports', names: (c) => [...((c.today as { exercises?: { name: string }[] })?.exercises ?? []).map((e) => e.name), ...((c.fixes as { exercises?: string[] }[]) ?? []).flatMap((f) => f.exercises ?? [])] },
    { table: 'coach_reviews', names: (c) => [...((c.exercises as { name: string }[]) ?? []).map((e) => e.name), ...((c.adjust_exercises as string[]) ?? []), ...((c.next as { exercise: string }[]) ?? []).map((n) => n.exercise)] },
  ];
  for (const d of docs) {
    const rows = db.prepare(`SELECT id, user_id, content FROM ${d.table} WHERE date >= date('now', '-30 days')`).all() as { id: number; user_id: number; content: string }[];
    for (const r of rows) {
      const c = json.parse<Record<string, unknown> & { pictures?: Record<string, Picture> }>(r.content, {});
      const names = d.names(c);
      if (!names.some((n) => needs(c.pictures?.[n]))) continue;
      const have = { ...real(c.pictures), ...(await exercisePictures(db, r.user_id, names.filter((n) => needs(c.pictures?.[n])), dir)) };
      c.pictures = await fillMissingPictures(db, r.user_id, names, have, dir, true);
      db.prepare(`UPDATE ${d.table} SET content = ? WHERE id = ?`).run(JSON.stringify(c), r.id);
      updated++;
    }
  }
  return updated;
}
