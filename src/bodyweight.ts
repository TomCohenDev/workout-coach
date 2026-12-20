import type { Db } from './db.js';

/** Body-weight history (one value per day), for the goal bar and the coach. */
export function logBodyweight(db: Db, userId: number, date: string, kg: number): void {
  db.prepare('INSERT INTO bodyweight (user_id, date, kg) VALUES (?,?,?) ON CONFLICT (user_id, date) DO UPDATE SET kg = excluded.kg').run(userId, date, kg);
}

export function listBodyweight(db: Db, userId: number): { date: string; kg: number }[] {
  return db.prepare('SELECT date, kg FROM bodyweight WHERE user_id = ? ORDER BY date').all(userId) as { date: string; kg: number }[];
}

/** Merges fields into the stored profile; a new body weight is also logged, and the first known weight becomes the start. */
export function updateProfile(db: Db, userId: number, patch: Record<string, unknown>, date: string): Record<string, unknown> {
  const row = db.prepare('SELECT profile FROM users WHERE id = ?').get(userId) as { profile: string | null };
  let cur: Record<string, unknown> = {};
  try {
    cur = row?.profile ? JSON.parse(row.profile) : {};
  } catch {
    cur = {};
  }
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const next = { ...cur, ...clean };
  if (typeof clean.bodyweight_kg === 'number') {
    if (next.start_bodyweight_kg === undefined) next.start_bodyweight_kg = typeof cur.bodyweight_kg === 'number' ? cur.bodyweight_kg : clean.bodyweight_kg;
    logBodyweight(db, userId, date, clean.bodyweight_kg);
  }
  db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify(next), userId);
  return next;
}
