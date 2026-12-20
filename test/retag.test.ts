import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsRetag, retagExercises } from '../src/exercises/retag.js';
import { fakeClaude, noClaude } from './fake.js';
import { testDb } from './helpers.js';

const add = (db: any, userId: number, name: string, muscles: string[]) =>
  Number(db.prepare('insert into exercises (user_id,name_en,muscles) values (?,?,?)').run(userId, name, JSON.stringify(muscles)).lastInsertRowid);
const row = (db: any, id: number) => db.prepare('select muscles, parts_checked from exercises where id = ?').get(id) as { muscles: string; parts_checked: number };

test('retag rewrites old whole-muscle tags', async () => {
  const { db, userId } = testDb();
  const id = add(db, userId, 'Lateral Raise', ['shoulders']);
  fakeClaude([{ exercises: [{ id, muscles: ['Side Delts'] }] }]);
  assert.equal(await retagExercises(db), 1);
  assert.deepEqual(JSON.parse(row(db, id).muscles), ['side delts']);
  assert.equal(row(db, id).parts_checked, 1);
});

test('retag marks attempted exercises', async () => {
  const { db, userId } = testDb();
  const a = add(db, userId, 'Lateral Raise', ['shoulders']);
  const b = add(db, userId, 'Mystery Move', ['chest']);
  const f = fakeClaude([{ exercises: [{ id: a, muscles: ['side delts'] }, { id: 999, muscles: ['abs'] }] }]);
  await retagExercises(db);
  assert.deepEqual(JSON.parse(row(db, b).muscles), ['chest']);
  assert.equal(row(db, b).parts_checked, 1);
  assert.equal(await retagExercises(db), 0);
  assert.equal(f.calls().length, 1);
});

test('unsplit exercises are never sent', () => {
  const { db, userId } = testDb();
  add(db, userId, 'Pull-Up', ['lats', 'biceps']);
  add(db, userId, 'Row', ['lats', 'middle back']);
  assert.deepEqual(needsRetag(db).map((e) => e.name_en), ['Pull-Up']);
});

test('retag without claude is a no-op', async () => {
  const { db, userId } = testDb();
  const id = add(db, userId, 'Lateral Raise', ['shoulders']);
  noClaude();
  assert.equal(await retagExercises(db), 0);
  assert.equal(row(db, id).parts_checked, 0);
});

test('a re-tag answer with unknown muscle names keeps the old tags', async () => {
  const { db, userId } = testDb();
  const id = add(db, userId, 'Arnold Press', ['shoulders', 'triceps']);
  fakeClaude([{ exercises: [{ id, muscles: ['front deltoid thing', 'triceps lateral head'] }] }]);
  assert.equal(await retagExercises(db), 0);
  assert.deepEqual(JSON.parse(row(db, id).muscles), ['shoulders', 'triceps']);
  assert.equal(row(db, id).parts_checked, 1);
});

test('a batch that keeps failing is given up after 3 tries', async () => {
  const { db, userId } = testDb();
  const id = add(db, userId, 'Lateral Raise', ['shoulders']);
  const f = fakeClaude([{ nope: 1 }, { nope: 1 }, { nope: 1 }, { nope: 1 }]);
  for (let i = 0; i < 4; i++) await retagExercises(db);
  assert.equal(f.calls().length, 3);
  assert.equal(row(db, id).parts_checked, 1);
  assert.deepEqual(JSON.parse(row(db, id).muscles), ['shoulders']);
});
