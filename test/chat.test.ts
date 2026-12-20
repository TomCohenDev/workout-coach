import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUserMessage } from '../src/log/handle.js';
import { getProfile } from '../src/coach/profile.js';
import { listBodyweight } from '../src/bodyweight.js';
import { findExercise } from '../src/exercises/resolve.js';
import { userFor } from '../src/db.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

test('"I am 84 kg now" updates the profile and the weight history', async () => {
  fakeClaude([{ kind: 'profile', date_offset_days: 0, entries: [], profile_update: { bodyweight_kg: 84 }, reply: 'Weight updated to 84 kg' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  db.prepare('update users set profile = ? where id = ?').run(JSON.stringify({ goal: 'hypertrophy', bodyweight_kg: 83 }), user.id);
  const r = await handleUserMessage(db, user, 'I am 84 kg now', new Date('2026-12-17T08:00:00Z'));
  assert.equal(r.result.type, 'profile');
  assert.equal(getProfile(db, user.id).bodyweight_kg, 84);
  assert.equal(getProfile(db, user.id).start_bodyweight_kg, 83, 'the first known weight becomes the start weight');
  assert.deepEqual(listBodyweight(db, user.id).map((e) => [e.date, e.kg]), [['2026-12-17', 84]]);
});

test('"add an exercise" creates it without sets', async () => {
  fakeClaude([{ kind: 'exercise', date_offset_days: 0, entries: [], new_exercise: { name_en: 'Seated Cable Row', name_he: 'חתירה בכבל', muscles: ['lats'], equipment: 'cable', kind: 'weight' }, reply: 'Added Seated Cable Row' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await handleUserMessage(db, user, 'add seated cable row to my exercises', new Date());
  assert.equal(r.result.type, 'exercise');
  assert.ok(findExercise(db, user.id, 'Seated Cable Row'));
  assert.equal((db.prepare('select count(*) n from sets').get() as any).n, 0);
});
