import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDailyReview, getReview, listReviews } from '../src/coach/review.js';
import { buildCoachContext } from '../src/coach/daily.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

const review = { verdict: 'solid', headline: 'Strong bench, flys too heavy', went_well: ['Bench 100×3 then 80×10 twice'], adjust_next_time: ['Pec deck 70 kg × 12-15'], exercises: [{ name: 'Pec Deck Fly', note: '86×5 is too heavy for a fly' }] };

function logSet(db: any, userId: number, date: string) {
  const ex = db.prepare("insert into exercises (user_id, name_en) values (?, 'Bench Press')").run(userId).lastInsertRowid;
  const s = db.prepare('insert into sessions (user_id, date) values (?, ?)').run(userId, date).lastInsertRowid;
  db.prepare('insert into sets (session_id, exercise_id, position, reps, weight_kg) values (?,?,0,3,100)').run(s, ex);
}

test("a day with training gets one review, kept in history; tomorrow's coach sees it", async () => {
  const f = fakeClaude([review, { ...review, headline: 'Second take' }]);
  const { db, userId } = testDb();
  logSet(db, userId, '2026-12-16');
  await runDailyReview(db, userId, '2026-12-16');
  await runDailyReview(db, userId, '2026-12-16');
  assert.equal(f.calls().length, 1, 'no second run without force');
  await runDailyReview(db, userId, '2026-12-16', { force: true });
  assert.equal(getReview(db, userId, '2026-12-16')!.content.headline, 'Second take');
  assert.equal(listReviews(db, userId).length, 1);
  const ctx = JSON.parse(buildCoachContext(db, userId, '2026-12-17'));
  assert.equal(ctx.recent_reviews[0].date, '2026-12-16');
});

test('a rest day gets no review and no Claude call', async () => {
  const f = fakeClaude([review]);
  const { db, userId } = testDb();
  assert.equal(await runDailyReview(db, userId, '2026-12-16'), null);
  assert.equal(f.calls().length, 0);
});
