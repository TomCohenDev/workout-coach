import { z } from 'zod';
import type { Db } from './db.js';
import { json } from './db.js';

/** Food tracking: meals said in the chat or photographed, with nutrient estimates, against daily targets. */

export const MICROS = [
  'saturated_fat_g', 'sugar_g', 'sodium_mg', 'potassium_mg', 'calcium_mg', 'magnesium_mg', 'iron_mg', 'zinc_mg',
  'vitamin_c_mg', 'vitamin_d_ug', 'vitamin_b12_ug', 'omega3_g',
] as const;
export type Micro = (typeof MICROS)[number];

export const foodItemSchema = z.object({
  name: z.string().min(1),
  name_he: z.string().optional(),
  amount: z.string().optional(),
  kcal: z.number().min(0),
  protein_g: z.number().min(0),
  carbs_g: z.number().min(0),
  fat_g: z.number().min(0),
  fiber_g: z.number().min(0).optional(),
  micros: z.object(Object.fromEntries(MICROS.map((m) => [m, z.number().min(0).optional()])) as Record<Micro, z.ZodOptional<z.ZodNumber>>).partial().default({}),
});
export type FoodItem = z.infer<typeof foodItemSchema>;

export const mealSchema = z.object({
  meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack', 'pre-workout', 'post-workout']).optional(),
  note: z.string().optional(),
  items: z.array(foodItemSchema).min(1),
});
export type MealInput = z.infer<typeof mealSchema>;

export interface Totals {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  micros: Partial<Record<Micro, number>>;
}

export interface Targets extends Totals {
  /** Nutrients where the number is a ceiling, not a goal. */
  limits: Micro[];
  source: 'default' | 'coach';
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Daily targets. Defaults: protein ~1.8 g/kg (hypertrophy), energy ~33 kcal/kg plus ~250 kcal for a lean bulk, fat
 * ~1 g/kg, carbs the rest (capped at 150 g for a low-carb diet, the difference moved to fat), fiber 38 g, adult-male
 * reference intakes for micronutrients. The coach can override any of them (profile.nutrition_targets).
 */
export function nutritionTargets(profile: Record<string, unknown>): Targets {
  const bw = typeof profile.bodyweight_kg === 'number' ? profile.bodyweight_kg : 80;
  const bulk = profile.goal === 'hypertrophy' || /bulk|bigger|size|big/i.test(String(profile.goal_details ?? ''));
  const lowCarb = /low.?carb|keto|few carbs|not a lot of carbs/i.test(String(profile.diet ?? ''));
  const kcal = Math.round(bw * 33 + (bulk ? 250 : 0));
  const protein = Math.round(bw * 1.8);
  let fat = Math.round(bw * 1.0);
  let carbs = Math.round((kcal - protein * 4 - fat * 9) / 4);
  if (lowCarb && carbs > 150) {
    carbs = 150;
    fat = Math.round((kcal - protein * 4 - carbs * 4) / 9);
  }
  const base: Targets = {
    kcal,
    protein_g: protein,
    carbs_g: carbs,
    fat_g: fat,
    fiber_g: 38,
    micros: {
      saturated_fat_g: Math.round((kcal * 0.1) / 9),
      sugar_g: 36,
      sodium_mg: 2300,
      potassium_mg: 3400,
      calcium_mg: 1000,
      magnesium_mg: 420,
      iron_mg: 8,
      zinc_mg: 11,
      vitamin_c_mg: 90,
      vitamin_d_ug: 15,
      vitamin_b12_ug: 2.4,
      omega3_g: 1.6,
    },
    limits: ['saturated_fat_g', 'sugar_g', 'sodium_mg'],
    source: 'default',
  };
  const custom = profile.nutrition_targets as Partial<Totals> | undefined;
  if (custom && typeof custom === 'object') {
    return { ...base, ...custom, micros: { ...base.micros, ...(custom.micros ?? {}) }, limits: base.limits, source: 'coach' };
  }
  return base;
}

export function saveMeal(db: Db, userId: number, date: string, input: MealInput, opts: { messageId?: number; photo?: string | null } = {}): number {
  return db.transaction(() => {
    const id = Number(
      db
        .prepare('INSERT INTO meals (user_id, date, meal, note, photo_path, message_id) VALUES (?,?,?,?,?,?)')
        .run(userId, date, input.meal ?? null, input.note ?? null, opts.photo ?? null, opts.messageId ?? null).lastInsertRowid,
    );
    const ins = db.prepare('INSERT INTO food_items (meal_id, name, name_he, amount, kcal, protein_g, carbs_g, fat_g, fiber_g, micros) VALUES (?,?,?,?,?,?,?,?,?,?)');
    for (const it of input.items) ins.run(id, it.name, it.name_he ?? null, it.amount ?? null, it.kcal, it.protein_g, it.carbs_g, it.fat_g, it.fiber_g ?? 0, JSON.stringify(it.micros ?? {}));
    return id;
  })();
}

export interface MealRow {
  id: number;
  date: string;
  meal: string | null;
  note: string | null;
  photo_path: string | null;
  created_at: string;
  items: (FoodItem & { id: number; picture?: string | null })[];
  totals: Totals;
}

function sum(items: FoodItem[]): Totals {
  const t: Totals = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, micros: {} };
  for (const it of items) {
    t.kcal += it.kcal;
    t.protein_g += it.protein_g;
    t.carbs_g += it.carbs_g;
    t.fat_g += it.fat_g;
    t.fiber_g += it.fiber_g ?? 0;
    for (const [k, v] of Object.entries(it.micros ?? {})) if (typeof v === 'number') t.micros[k as Micro] = (t.micros[k as Micro] ?? 0) + v;
  }
  t.kcal = Math.round(t.kcal);
  t.protein_g = r1(t.protein_g);
  t.carbs_g = r1(t.carbs_g);
  t.fat_g = r1(t.fat_g);
  t.fiber_g = r1(t.fiber_g);
  for (const k of Object.keys(t.micros) as Micro[]) t.micros[k] = r1(t.micros[k]!);
  return t;
}

export function mealsOn(db: Db, userId: number, date: string): MealRow[] {
  const meals = db.prepare('SELECT id, date, meal, note, photo_path, created_at FROM meals WHERE user_id = ? AND date = ? ORDER BY id').all(userId, date) as Omit<MealRow, 'items' | 'totals'>[];
  return meals.map((m) => {
    const items = (db.prepare('SELECT * FROM food_items WHERE meal_id = ? ORDER BY id').all(m.id) as (FoodItem & { id: number; micros: string })[]).map((i) => ({
      id: i.id,
      name: i.name,
      name_he: (i as { name_he?: string }).name_he ?? undefined,
      amount: i.amount ?? undefined,
      kcal: i.kcal,
      protein_g: i.protein_g,
      carbs_g: i.carbs_g,
      fat_g: i.fat_g,
      fiber_g: i.fiber_g,
      micros: json.parse(i.micros as unknown as string, {}),
      picture: foodPicture(db, i.name),
    }));
    return { ...m, items, totals: sum(items) };
  });
}

export function profileOf(db: Db, userId: number): Record<string, unknown> {
  return json.parse((db.prepare('SELECT profile FROM users WHERE id = ?').get(userId) as { profile: string | null } | undefined)?.profile, {});
}

/** One day: meals, totals, targets, and what's still missing (below 80% of a target, or over a limit). */
export function dayNutrition(db: Db, userId: number, date: string) {
  const meals = mealsOn(db, userId, date);
  const totals = sum(meals.flatMap((m) => m.items));
  const targets = nutritionTargets(profileOf(db, userId));
  const short: string[] = [];
  const over: string[] = [];
  for (const k of ['kcal', 'protein_g', 'fiber_g'] as const) if (totals[k] < targets[k] * 0.8) short.push(k);
  for (const [k, v] of Object.entries(targets.micros) as [Micro, number][]) {
    const got = totals.micros[k] ?? 0;
    if (targets.limits.includes(k)) {
      if (got > v) over.push(k);
    } else if (got < v * 0.8) short.push(k);
  }
  return { date, meals, totals, targets, short, over };
}

export function nutritionDays(db: Db, userId: number, from: string, to: string): { date: string; totals: Totals }[] {
  const dates = (db.prepare('SELECT DISTINCT date FROM meals WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date').all(userId, from, to) as { date: string }[]).map((r) => r.date);
  return dates.map((d) => ({ date: d, totals: sum(mealsOn(db, userId, d).flatMap((m) => m.items)) }));
}

/** For the coach: targets, the last 7 logged days' totals, and today's meals. */
export function nutritionForCoach(db: Db, userId: number, date: string) {
  const from = new Date(`${date}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 7);
  const today = dayNutrition(db, userId, date);
  return {
    targets: today.targets,
    today: { meals: today.meals.map((m) => ({ meal: m.meal, items: m.items.map((i) => `${i.name}${i.amount ? ` (${i.amount})` : ''}`), totals: m.totals })), totals: today.totals, short: today.short, over: today.over },
    last_days: nutritionDays(db, userId, from.toISOString().slice(0, 10), date),
  };
}

export const foodEditSchema = z.object({
  id: z.number().int(),
  remove: z.boolean().optional(),
  /** The new amount text ("2 large (100 g)"). */
  amount: z.string().optional(),
  /** New amount / logged amount; multiplies every nutrient. */
  scale: z.number().positive().optional(),
  /** Replaces the whole food (another product). */
  item: foodItemSchema.optional(),
});
export type FoodEdit = z.infer<typeof foodEditSchema>;

interface FoodRow {
  id: number;
  meal_id: number;
  name: string;
  name_he: string | null;
  amount: string | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  micros: string;
}
/** How a food looked before an edit (and its meal, when the edit removed the food), so undo can put it back. */
export interface FoodBefore {
  row: FoodRow;
  removedFrom?: Record<string, unknown>;
}

const updateFood = (db: Db, f: FoodRow) =>
  db
    .prepare('UPDATE food_items SET name = ?, name_he = ?, amount = ?, kcal = ?, protein_g = ?, carbs_g = ?, fat_g = ?, fiber_g = ?, micros = ? WHERE id = ?')
    .run(f.name, f.name_he, f.amount, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.fiber_g, f.micros, f.id);

/** Changes or removes logged foods by id. failed: the ids that aren't this user's logged foods, or edits that say nothing. */
export function applyFoodEdits(db: Db, userId: number, edits: FoodEdit[]): { changed: string[]; failed: number[]; before: FoodBefore[] } {
  const changed: string[] = [];
  const failed: number[] = [];
  const before: FoodBefore[] = [];
  db.transaction(() => {
    for (const e of edits) {
      const row = db.prepare('SELECT fi.* FROM food_items fi JOIN meals m ON m.id = fi.meal_id WHERE fi.id = ? AND m.user_id = ?').get(e.id, userId) as FoodRow | undefined;
      if (!row || (!e.remove && !e.item && !e.scale && !e.amount)) {
        failed.push(e.id);
        continue;
      }
      if (e.remove) {
        before.push({ row, removedFrom: db.prepare('SELECT * FROM meals WHERE id = ?').get(row.meal_id) as Record<string, unknown> });
        db.prepare('DELETE FROM food_items WHERE id = ?').run(row.id);
        db.prepare('DELETE FROM meals WHERE id = ? AND NOT EXISTS (SELECT 1 FROM food_items WHERE meal_id = meals.id)').run(row.meal_id);
        changed.push(`${row.name} removed`);
        continue;
      }
      before.push({ row });
      let next: FoodRow;
      if (e.item) {
        const i = e.item;
        next = { ...row, name: i.name, name_he: i.name_he ?? null, amount: i.amount ?? e.amount ?? null, kcal: i.kcal, protein_g: i.protein_g, carbs_g: i.carbs_g, fat_g: i.fat_g, fiber_g: i.fiber_g ?? 0, micros: JSON.stringify(i.micros) };
      } else {
        const x = (n: number) => r1(n * (e.scale ?? 1));
        const micros = Object.fromEntries(Object.entries(json.parse<Record<string, number>>(row.micros, {})).map(([k, v]) => [k, Math.round(v * (e.scale ?? 1) * 100) / 100]));
        next = { ...row, amount: e.amount ?? row.amount, kcal: x(row.kcal), protein_g: x(row.protein_g), carbs_g: x(row.carbs_g), fat_g: x(row.fat_g), fiber_g: x(row.fiber_g), micros: JSON.stringify(micros) };
      }
      updateFood(db, next);
      changed.push([next.name, next.amount].filter(Boolean).join(' · '));
    }
  })();
  return { changed, failed, before };
}

/** Undoes applyFoodEdits, last change first. */
export function restoreFoods(db: Db, before: FoodBefore[]): void {
  db.transaction(() => {
    const meals = new Map<number, number>();
    for (const { row, removedFrom: meal } of [...before].reverse()) {
      if (!meal) {
        updateFood(db, row);
        continue;
      }
      // Ids of deleted rows can be reused, so a meal that went away comes back under a new id.
      let mealId = meals.get(row.meal_id);
      if (!mealId) {
        const same = db.prepare('SELECT id FROM meals WHERE id = ? AND created_at = ? AND message_id IS ?').get(row.meal_id, meal.created_at, meal.message_id) as { id: number } | undefined;
        mealId =
          same?.id ??
          Number(
            db
              .prepare('INSERT INTO meals (user_id, date, meal, note, photo_path, message_id, created_at) VALUES (?,?,?,?,?,?,?)')
              .run(meal.user_id, meal.date, meal.meal, meal.note, meal.photo_path, meal.message_id, meal.created_at).lastInsertRowid,
          );
        meals.set(row.meal_id, mealId);
      }
      db.prepare('INSERT INTO food_items (meal_id, name, name_he, amount, kcal, protein_g, carbs_g, fat_g, fiber_g, micros) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(mealId, row.name, row.name_he, row.amount, row.kcal, row.protein_g, row.carbs_g, row.fat_g, row.fiber_g, row.micros);
    }
  })();
}

/** The foods logged from one day to another with their ids, one JSON per line, for the chat AI. */
export function loggedFoodLines(db: Db, userId: number, from: string, to: string): string {
  const rows = db
    .prepare(
      `SELECT fi.id, m.date, m.meal, time(m.created_at) AS logged_utc, fi.name, fi.amount, fi.kcal, fi.protein_g, fi.carbs_g, fi.fat_g FROM food_items fi
       JOIN meals m ON m.id = fi.meal_id WHERE m.user_id = ? AND m.date BETWEEN ? AND ? ORDER BY m.date, fi.id`,
    )
    .all(userId, from, to);
  return rows.map((r) => JSON.stringify(r)).join('\n');
}

/** "Cottage cheese 5% (some brand, ~95 kcal…)" → "cottage cheese 5%": one picture per food, whatever the label details. */
export function foodKey(name: string): string {
  return `food:${name.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9%֐-׿ ]+/g, ' ').replace(/\s+/g, ' ').trim()}`;
}

export function foodPicture(db: Db, name: string): string | null {
  return (db.prepare('SELECT image_path FROM picture_cache WHERE name = ?').get(foodKey(name)) as { image_path: string } | undefined)?.image_path ?? null;
}

const FOOD_SVG = `Draw ONE simple, appetising icon of this food as a single inline SVG: viewBox="0 0 512 512", no width/height,
transparent background, flat shapes with 2-4 muted natural colours plus soft white highlights, rounded shapes, recognisable
at 40 px (show the typical package or serving when that is how it looks, e.g. a cottage cheese tub), no text, no
scripts, no gradients. Return JSON {"svg": "<svg ...>...</svg>"}.`;

/** Draws a picture for every logged food that has none yet (one per food name, reused afterwards). Returns how many. */
export async function fillFoodPictures(db: Db, dir: string): Promise<number> {
  const { askClaude } = await import('./ai/claude.js');
  const { enqueue } = await import('./ai/queue.js');
  const { sanitizeSvg } = await import('./svg.js');
  const { mkdir, writeFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const names = (db.prepare("SELECT DISTINCT name FROM food_items WHERE meal_id IN (SELECT id FROM meals WHERE date >= date('now', '-30 days'))").all() as { name: string }[]).map((r) => r.name);
  const seen = new Set<string>();
  let made = 0;
  for (const name of names) {
    const key = foodKey(name);
    if (seen.has(key) || foodPicture(db, name)) continue;
    seen.add(key);
    try {
      const r = await enqueue(() => askClaude({ purpose: 'food-picture', system: FOOD_SVG, prompt: `Food: ${key.slice(5)}`, schema: z.object({ svg: z.string() }), effort: 'low', timeoutMs: 90_000 }));
      const clean = sanitizeSvg(r.data.svg);
      if (!clean) continue;
      await mkdir(path.join(dir, 'generated'), { recursive: true });
      const rel = `generated/food-${key.slice(5).replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${Date.now()}.svg`;
      await writeFile(path.join(dir, rel), clean);
      db.prepare("INSERT OR REPLACE INTO picture_cache (name, image_path, image_frames, image_source) VALUES (?, ?, '[]', 'generated')").run(key, rel);
      made++;
    } catch {
      /* try again on the next pass */
    }
  }
  return made;
}
