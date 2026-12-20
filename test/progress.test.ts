import { test } from 'node:test';
import assert from 'node:assert/strict';
import { e1rm, setVolume, detectPRs, weekStats, exerciseSeries } from '../src/progress.js';
import { testDb } from './helpers.js';

test('Epley estimated 1RM', () => {
  assert.equal(e1rm(100, 3), 110);
  assert.equal(e1rm(100, 1), 100);
  assert.equal(e1rm(100, 0), 0);
});
test('volume counts added weight for body-weight moves', () => {
  assert.equal(setVolume({ reps: 3, weight_kg: 100 }), 300);
  assert.equal(setVolume({ reps: 10, weight_kg: null, added_weight_kg: 10 }), 100);
  assert.equal(setVolume({ reps: null, weight_kg: 50 }), 0);
});
test('PRs: heavier weight at same reps counts, lighter does not', () => {
  const hist = [{ exercise_id: 1, reps: 3, weight_kg: 100 }, { exercise_id: 1, reps: 5, weight_kg: 100 }];
  assert.ok(detectPRs(hist, [{ exercise_id: 1, reps: 3, weight_kg: 105 }]).length > 0);
  assert.equal(detectPRs(hist, [{ exercise_id: 1, reps: 5, weight_kg: 95 }]).length, 0);
  assert.equal(detectPRs([], [{ exercise_id: 2, reps: 5, weight_kg: 50 }]).length, 0, 'first time ever is not a PR');
});
test('week stats and exercise series from the DB', () => {
  const { db, userId } = testDb();
  const ex = db.prepare("insert into exercises (user_id,name_en,muscles) values (?, 'Bench Press', '[\"chest\",\"triceps\"]')").run(userId).lastInsertRowid;
  for (const [date, w] of [['2026-12-14', 100], ['2026-12-16', 105]] as const) {
    const s = db.prepare('insert into sessions (user_id,date) values (?,?)').run(userId, date).lastInsertRowid;
    for (let i = 0; i < 3; i++) db.prepare('insert into sets (session_id,exercise_id,position,reps,weight_kg) values (?,?,?,?,?)').run(s, ex, i, 3, w);
  }
  const st = weekStats(db, userId, '2026-12-13');
  assert.deepEqual(st.days, ['2026-12-14', '2026-12-16']);
  assert.equal(st.sets, 6);
  assert.equal(st.volumeByMuscle.chest, 900 + 945);
  assert.equal(st.setsByMuscle.chest, 6);
  assert.equal(st.setsByMuscle.triceps, 3);
  assert.equal(st.volume, 1845);
  const series = exerciseSeries(db, userId, Number(ex));
  assert.equal(series.length, 2);
  assert.equal(series[1]!.e1rm, 115.5);
  assert.deepEqual(series[1]!.bestSet, { reps: 3, weightKg: 105 });
});

test('sets logged without reps still give each day a top weight (and timed holds their best time)', () => {
  const { db, userId } = testDb();
  const ex = db.prepare("insert into exercises (user_id,name_en) values (?, 'Hip Abduction Machine')").run(userId).lastInsertRowid;
  const s = db.prepare("insert into sessions (user_id,date) values (?, '2026-12-14')").run(userId).lastInsertRowid;
  db.prepare('insert into sets (session_id,exercise_id,position,reps,weight_kg) values (?,?,0,null,55)').run(s, ex);
  db.prepare('insert into sets (session_id,exercise_id,position,reps,weight_kg,duration_s) values (?,?,1,null,50,40)').run(s, ex);
  const [p] = exerciseSeries(db, userId, Number(ex));
  assert.equal(p!.e1rm, 0);
  assert.equal(p!.topKg, 55);
  assert.equal(p!.bestSeconds, 40);
});

function week(db: any, userId: number, tags: string[], sets: number, date = '2026-12-14') {
  const ex = db.prepare('insert into exercises (user_id,name_en,muscles) values (?,?,?)').run(userId, tags.join('+'), JSON.stringify(tags)).lastInsertRowid;
  const s = db.prepare('insert into sessions (user_id,date) values (?,?)').run(userId, date).lastInsertRowid;
  for (let i = 0; i < sets; i++) db.prepare('insert into sets (session_id,exercise_id,position,reps,weight_kg) values (?,?,?,?,?)').run(s, ex, i, 8, 50);
}

test('close-grip bench counts once for triceps', () => {
  const { db, userId } = testDb();
  week(db, userId, ['mid chest', 'triceps lateral head', 'triceps medial head'], 3);
  const st = weekStats(db, userId, '2026-12-13');
  assert.equal(st.setsByMuscle.chest, 3);
  assert.equal(st.setsByMuscle.triceps, 1.5);
  assert.equal(st.setsByPart['triceps lateral head'], 1.5);
  assert.equal(st.setsByPart['triceps medial head'], 1.5);
  assert.equal(st.setsByPart['mid chest'], 3);
});

test('legacy whole tag counts as not split yet', () => {
  const { db, userId } = testDb();
  week(db, userId, ['shoulders', 'triceps'], 2);
  week(db, userId, ['side delts'], 3, '2026-12-15');
  const st = weekStats(db, userId, '2026-12-13');
  assert.equal(st.setsByMuscle.shoulders, 5);
  assert.equal(st.setsByPart['side delts'], 3);
  assert.equal(st.setsByPart['shoulders (not split yet)'], 2);
  assert.equal(st.setsByPart['triceps (not split yet)'], 1);
  assert.equal(st.setsByPart.lats, undefined);
});

test('old spellings count under the right muscle and part', () => {
  const { db, userId } = testDb();
  week(db, userId, ['Rear Delts', 'Rhomboids'], 2);
  const st = weekStats(db, userId, '2026-12-13');
  assert.equal(st.setsByMuscle.shoulders, 2);
  assert.equal(st.setsByPart['rear delts'], 2);
  assert.equal(st.setsByMuscle['middle back'], 1);
});
