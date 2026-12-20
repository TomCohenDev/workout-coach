import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeTargets, muscleTargets } from '../src/coach/targets.js';
import { saveProgram } from '../src/coach/program.js';
import { testDb } from './helpers.js';

test('defaults: major muscles 10-20, small muscles a light suggested range marked as not evidence-based', () => {
  const { db, userId } = testDb();
  const t = muscleTargets(db, userId);
  assert.deepEqual([t.chest!.min, t.chest!.max, t.chest!.source], [10, 20, 'default']);
  assert.equal(t.forearms!.basis, 'practice');
  assert.equal(t.chest!.basis, 'evidence');
});

test("the coach's per-muscle targets from the active program win", () => {
  const { db, userId } = testDb();
  saveProgram(db, userId, { split: 'Upper/Lower', block_weeks: 5, weeks: [], muscle_targets: { hamstrings: { min: 14, max: 18, why: 'lagging: 0 sets last week' } } } as any, '2026-12-13');
  const t = muscleTargets(db, userId);
  assert.deepEqual([t.hamstrings!.min, t.hamstrings!.max, t.hamstrings!.source], [14, 18, 'coach']);
  assert.equal(t.hamstrings!.why, 'lagging: 0 sets last week');
  assert.equal(t.chest!.source, 'default');
});

test('part targets are stored and shown as suggested', () => {
  const { db, userId } = testDb();
  assert.deepEqual(mergeTargets(db, userId, { 'Side Delts': { min: 8, max: 14, reps: '12-20', why: 'lagging' } }), ['side delts']);
  const t = muscleTargets(db, userId);
  assert.deepEqual(t['side delts'], { min: 8, max: 14, reps: '12-20', why: 'lagging', basis: 'practice', source: 'coach' });
  assert.equal(t['rear delts'], undefined);
  assert.equal(t.shoulders!.source, 'default');
});

test('program save keeps part targets', () => {
  const { db, userId } = testDb();
  mergeTargets(db, userId, { 'side delts': { min: 8, max: 14 } });
  saveProgram(db, userId, { split: 'PPL', block_weeks: 4, weeks: [] }, '2026-12-13');
  saveProgram(db, userId, { split: 'PPL', block_weeks: 4, weeks: [], muscle_targets: { chest: { min: 12, max: 16 } } }, '2026-12-20');
  const t = muscleTargets(db, userId);
  assert.equal(t['side delts']!.min, 8);
  assert.equal(t.chest!.min, 12);
});

test('null removes a target', () => {
  const { db, userId } = testDb();
  mergeTargets(db, userId, { 'side delts': { min: 8, max: 14 }, chest: { min: 12, max: 16 } });
  mergeTargets(db, userId, { 'side delts': null, chest: null });
  const t = muscleTargets(db, userId);
  assert.equal(t['side delts'], undefined);
  assert.equal(t.chest!.source, 'default');
});

test('bad target keys and bands are dropped', () => {
  const { db, userId } = testDb();
  assert.deepEqual(mergeTargets(db, userId, { wings: { min: 1, max: 2 }, 'rear delts': { min: 9, max: 3 }, neck: { min: -1, max: 3 } }), []);
  assert.equal(muscleTargets(db, userId)['rear delts'], undefined);
});

test('target names in other spellings are stored under the vocabulary name', () => {
  const { db, userId } = testDb();
  assert.deepEqual(mergeTargets(db, userId, { quads: { min: 12, max: 16 }, 'Rear Deltoids': { min: 6, max: 10 } }), ['quadriceps', 'rear delts']);
});
