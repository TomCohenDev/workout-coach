import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUserMessage } from '../src/log/handle.js';
import { dayNutrition, nutritionTargets } from '../src/food.js';
import { userFor } from '../src/db.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

const meal = {
  kind: 'food', date_offset_days: 0, entries: [], reply: 'Lunch logged',
  food: { meal: 'lunch', items: [
    { name: 'Chicken breast', amount: '150 g', kcal: 248, protein_g: 46, carbs_g: 0, fat_g: 5.4, fiber_g: 0, micros: { iron_mg: 1.5, zinc_mg: 1.5, potassium_mg: 384 } },
    { name: 'Olive oil', amount: '1 tbsp', kcal: 119, protein_g: 0, carbs_g: 0, fat_g: 13.5, micros: {} },
  ] },
};

test('food said in the same chat is logged as a meal with nutrients, and the day adds up', async () => {
  fakeClaude([meal]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  db.prepare('update users set profile = ? where id = ?').run(JSON.stringify({ bodyweight_kg: 83, goal: 'hypertrophy' }), user.id);
  const r = await handleUserMessage(db, user, '150 g chicken breast with a spoon of olive oil for lunch', new Date('2026-12-16T11:00:00Z'));
  assert.equal(r.result.type, 'food');
  const day = dayNutrition(db, user.id, '2026-12-16');
  assert.equal(day.meals.length, 1);
  assert.equal(day.totals.kcal, 367);
  assert.equal(day.totals.protein_g, 46);
  assert.equal(day.totals.micros.potassium_mg, 384);
  assert.ok(day.targets.protein_g >= 140, 'lean bulk at 83 kg: protein target ~1.8 g/kg');
});

test('undo removes the last meal when the meal was logged last', async () => {
  fakeClaude([meal, { kind: 'undo', date_offset_days: 0, entries: [], reply: '' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  await handleUserMessage(db, user, 'chicken for lunch', new Date('2026-12-16T11:00:00Z'));
  const u = await handleUserMessage(db, user, 'undo', new Date('2026-12-16T11:05:00Z'));
  assert.equal(u.result.type, 'undone');
  assert.equal(dayNutrition(db, user.id, '2026-12-16').meals.length, 0);
});

test('targets: protein from bodyweight, low-carb diet keeps carbs low', () => {
  const t = nutritionTargets({ bodyweight_kg: 83, goal: 'hypertrophy', diet: 'Low carb: mostly protein and fats' });
  assert.ok(t.protein_g >= 140 && t.protein_g <= 185);
  assert.ok(t.carbs_g <= 150);
  assert.equal(t.micros.vitamin_d_ug, 15);
});

test('a food photo becomes a meal; the Food API returns the day; the coach sees nutrition', async () => {
  const { identifyFoodPhoto } = await import('../src/food-photo.js');
  const { buildCoachContext } = await import('../src/coach/daily.js');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const f = fakeClaude([{ ...meal.food, reply: 'Chicken and oil' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await identifyFoodPhoto(db, user, mkdtempSync(path.join(tmpdir(), 'm-')), Buffer.from('jpg'), 'image/jpeg', 'lunch', new Date('2026-12-16T11:00:00Z'));
  assert.ok(f.calls()[0]!.args.includes('Read'));
  const day = dayNutrition(db, user.id, '2026-12-16');
  assert.equal(day.meals[0]!.photo_path, r.photo);
  assert.equal(day.totals.kcal, 367);
  const ctx = JSON.parse(buildCoachContext(db, user.id, '2026-12-16'));
  assert.equal(ctx.nutrition.today.totals.kcal, 367);
});

test('foods get a drawn picture once per food name, and the day view carries it', async () => {
  const { fillFoodPictures } = await import('../src/food.js');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { setAutoPictureFill } = await import('../src/exercises/pictures.js');
  const f = fakeClaude([meal, { svg: '<svg viewBox="0 0 512 512"><circle r="9"/></svg>' }, { svg: '<svg viewBox="0 0 512 512"><rect width="9" height="9"/></svg>' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  await handleUserMessage(db, user, 'chicken + oil', new Date('2026-12-16T11:00:00Z'));
  setAutoPictureFill(true);
  try {
    assert.equal(await fillFoodPictures(db, mkdtempSync(path.join(tmpdir(), 'm-'))), 2);
  } finally {
    setAutoPictureFill(false);
  }
  const items = dayNutrition(db, user.id, '2026-12-16').meals[0]!.items;
  assert.match(items[0]!.picture!, /^generated\/food-/);
  assert.equal(f.calls().length, 3);
});
