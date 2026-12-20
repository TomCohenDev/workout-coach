import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUserMessage } from '../src/log/handle.js';
import { dayNutrition } from '../src/food.js';
import { undoLast } from '../src/log/apply.js';
import { type Db, userFor } from '../src/db.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

const item = (name: string, amount: string, kcal: number, protein_g = 0, fat_g = 0) => ({ name, amount, kcal, protein_g, carbs_g: 0, fat_g, micros: { zinc_mg: 3 } });
const base = { date_offset_days: 0, entries: [], reply: '' };
const breakfast = { ...base, kind: 'food', reply: 'ok', food: { meal: 'breakfast', items: [item('Large eggs', '4 large', 286, 25, 19)] } };
const dinner = { ...base, kind: 'food', reply: 'ok', food: { meal: 'dinner', items: [item('Eggs', '3 large (150 g)', 215, 19, 14.5), item('Olive oil', '3 tbsp, shakshuka', 354, 0, 40), item('Olive oil', '4 tbsp, hummus', 478, 0, 54)] } };
const bench = { ...base, kind: 'log', reply: 'ok', entries: [{ exercise: 'Bench Press', said_as: 'bench', kind: 'weight', muscles: ['chest'], sets: [{ reps: 5, weight_kg: 100 }, { reps: 5, weight_kg: 100 }] }] };
const at = (min: number) => new Date(Date.parse('2026-12-17T16:00:00Z') + min * 60_000);
const foods = (db: Db, userId: number) => dayNutrition(db, userId, '2026-12-17').meals.flatMap((m) => m.items).map((i) => `${i.name} ${i.amount} ${i.kcal}`);

async function dayWithDinner(...next: unknown[]) {
  const f = fakeClaude([breakfast, dinner, ...next]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  await handleUserMessage(db, user, 'four eggs', at(0));
  await handleUserMessage(db, user, 'shakshuka', at(1));
  return { f, db, user };
}

const edits = { ...base, kind: 'correction', reply: 'Fixed', food_edits: [{ id: 2, amount: '2 large (100 g)', scale: 2 / 3 }, { id: 3, amount: '2 tbsp, shakshuka', scale: 2 / 3 }, { id: 4, amount: '2 tbsp, hummus', scale: 0.5 }] };

test('one message changes several foods in place: nothing is counted twice, other meals stay', async () => {
  const { f, db, user } = await dayWithDinner(edits);
  const r = await handleUserMessage(db, user, 'change to 2 eggs and 2 spoons of oil in both cases', at(2));
  assert.equal(r.result.type, 'corrected');
  assert.deepEqual(foods(db, user.id), ['Large eggs 4 large 286', 'Eggs 2 large (100 g) 143.3', 'Olive oil 2 tbsp, shakshuka 236', 'Olive oil 2 tbsp, hummus 239']);
  assert.equal(dayNutrition(db, user.id, '2026-12-17').meals[1]!.items[0]!.micros.zinc_mg, 2);
  assert.match(f.calls()[2]!.input, /"id":2,.*"name":"Eggs"/, 'the AI sees the logged foods with their ids');
});

test('undo after an edit puts the old amounts back instead of removing the meal', async () => {
  const { db, user } = await dayWithDinner({ ...edits, food_edits: [...edits.food_edits.slice(0, 2), { id: 4, remove: true }] });
  const before = foods(db, user.id).sort();
  await handleUserMessage(db, user, 'change it', at(2));
  assert.equal(foods(db, user.id).length, 3);
  assert.equal(undoLast(db, user.id).undone, true);
  assert.deepEqual(foods(db, user.id).sort(), before);
  undoLast(db, user.id);
  assert.deepEqual(foods(db, user.id), ['Large eggs 4 large 286'], 'the next undo removes the dinner');
});

test('removing every food of a meal removes the meal, and undo brings it back', async () => {
  const { db, user } = await dayWithDinner({ ...base, kind: 'delete', reply: 'Removed', food_edits: [{ id: 1, remove: true }] });
  await handleUserMessage(db, user, 'remove breakfast', at(2));
  assert.equal(dayNutrition(db, user.id, '2026-12-17').meals.length, 1);
  undoLast(db, user.id);
  assert.ok(dayNutrition(db, user.id, '2026-12-17').meals.some((m) => m.meal === 'breakfast' && m.items.length === 1));
});

test('food, sets, corrections and removals in one message are all applied', async () => {
  const row = { ...bench, entries: [{ ...bench.entries[0]!, exercise: 'Cable Row', said_as: 'row' }] };
  const { db, user } = await dayWithDinner(bench, row, {
    ...base, kind: 'log', reply: 'All done',
    entries: [{ exercise: 'Squat', said_as: 'squat', kind: 'weight', muscles: ['quadriceps'], sets: [{ reps: 5, weight_kg: 120 }] }],
    food: { meal: 'snack', items: [item('Banana', '1', 105)] }, food_edits: [{ id: 2, remove: true }],
    corrections: [{ exercise: 'Bench Press', set_index: 1, reps: 4 }, { exercise: 'Bench Press', set_index: 2, reps: 3 }], delete_exercises: ['Cable Row'],
    profile_update: { bodyweight_kg: 84 },
  });
  await handleUserMessage(db, user, 'bench', at(2));
  await handleUserMessage(db, user, 'row', at(3));
  const r = await handleUserMessage(db, user, 'everything at once', at(4));
  assert.equal(r.result.type, 'logged');
  const sets = db.prepare('select e.name_en n, st.reps r from sets st join exercises e on e.id = st.exercise_id order by st.id').all() as any[];
  assert.deepEqual(sets.map((s) => `${s.n} ${s.r}`), ['Bench Press 4', 'Bench Press 3', 'Squat 5']);
  const day = foods(db, user.id).join();
  assert.match(day, /Banana/);
  assert.doesNotMatch(day, /,Eggs/);
  assert.equal(JSON.parse((db.prepare('select profile from users').get() as any).profile).bodyweight_kg, 84);
});

test('a change that could not be made is never confirmed', async () => {
  const { db, user } = await dayWithDinner(
    { ...base, kind: 'correction', reply: 'Eggs fixed ✓', food_edits: [{ id: 999, scale: 0.5 }] },
    { ...base, kind: 'correction', reply: 'Eggs fixed ✓', food_edits: [{ id: 2, remove: true }, { id: 999, remove: true }] },
  );
  const none = (await handleUserMessage(db, user, 'a', at(2))).result as { reply: string };
  assert.doesNotMatch(none.reply, /fixed ✓/);
  const some = (await handleUserMessage(db, user, 'b', at(3))).result as { reply: string };
  assert.match(some.reply, /Eggs fixed ✓[\s\S]*Not changed/);
});

test("an edit can't touch someone else's food", async () => {
  const { db, user } = await dayWithDinner({ ...base, kind: 'delete', reply: 'x', food_edits: [{ id: 1, remove: true }] });
  const other = userFor(db, 'other@example.com');
  await handleUserMessage(db, other, 'remove it', at(2));
  assert.equal(foods(db, user.id).length, 4);
});
