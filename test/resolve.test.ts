import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchLibrary } from '../src/library.js';
import { createExercise, findExercise, addAlias } from '../src/exercises/resolve.js';
import { testDb } from './helpers.js';

test('Hebrew, transliterated and English names resolve to one exercise', () => {
  const { db, userId } = testDb();
  const ex = createExercise(db, userId, { name_en: 'Bench Press', name_he: 'לחיצת חזה', aliases: ['bench', "בנץ'"], kind: 'weight' });
  for (const q of ['בנץ', 'BENCH', 'bench press', 'לחיצת  חזה', 'בנץ׳']) assert.equal(findExercise(db, userId, q)?.id, ex.id, q);
  assert.equal(findExercise(db, userId, 'squat'), null);
});

test('creating an exercise whose name already exists returns the existing one', () => {
  const { db, userId } = testDb();
  const a = createExercise(db, userId, { name_en: 'Bench Press', aliases: ['bench'], kind: 'weight' });
  const b = createExercise(db, userId, { name_en: 'bench', aliases: ['בנץ'], kind: 'weight' });
  assert.equal(a.id, b.id);
  assert.equal(findExercise(db, userId, 'בנץ')?.id, a.id, 'new aliases are merged');
  assert.equal((db.prepare('select count(*) n from exercises').get() as any).n, 1);
});

test('addAlias makes a new name findable', () => {
  const { db, userId } = testDb();
  const a = createExercise(db, userId, { name_en: 'Lat Pulldown', kind: 'weight' });
  addAlias(db, a.id, 'פולי עליון');
  assert.equal(findExercise(db, userId, 'פולי עליון')?.id, a.id);
});

test('library search finds the bench press', () => {
  const r = searchLibrary('bench press');
  assert.ok(r.length > 0);
  assert.match(r[0]!.id, /Bench_Press/);
});
