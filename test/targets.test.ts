import { test } from 'node:test';
import assert from 'node:assert/strict';
import { muscleTargets } from '../src/coach/targets.js';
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
