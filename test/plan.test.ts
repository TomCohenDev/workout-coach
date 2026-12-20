import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerCoachQuestion, getReport, runDailyCoach } from '../src/coach/daily.js';
import { upcomingPlans } from '../src/coach/plan.js';
import { muscleTargets } from '../src/coach/targets.js';
import { userFor } from '../src/db.js';
import { handleUserMessage } from '../src/log/handle.js';
import { addDays, localDate } from '../src/time.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

const legs = { train: true, title: 'Lower A', why: '• legs', exercises: [{ name: 'Back Squat', sets: 4, reps: '6-8', target_kg: 70 }] };
const report = (today = legs) => ({ today, fixes: [], progress: [], sources: [], research_notes: [] });

test('"today is rest day" goes to the coach instead of a reply saying the plan cannot change', async () => {
  fakeClaude([{ kind: 'plan', plan_request: 'today is rest day', reply: '' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await handleUserMessage(db, user, 'Today is rest day. Log that into the plan', new Date());
  assert.equal(r.result.type, 'question');
});

test('a message that logs food and changes the plan does both', async () => {
  fakeClaude([{ kind: 'food', food: { meal: 'lunch', items: [{ name: 'Egg', amount: '2 eggs', kcal: 140, protein_g: 12, carbs_g: 1, fat_g: 10, fiber_g: 0 }] }, plan_request: 'skip legs today', reply: 'Lunch ✓' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await handleUserMessage(db, user, 'ate 2 eggs, and skip legs today', new Date());
  assert.equal(r.result.type, 'food');
  assert.equal(r.result.askCoach, true);
});

test('the coach rewrites today and moves the workout to tomorrow; the daily coach keeps the moved plan', async () => {
  const today = localDate();
  const tomorrow = addDays(today, 1);
  const rest = { train: false, title: 'Rest day', why: '• you asked', exercises: [] };
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  db.prepare("INSERT INTO coach_reports (user_id, date, kind, content, sources) VALUES (?, ?, 'daily', ?, '[]')").run(user.id, today, JSON.stringify(report()));
  fakeClaude([
    { reply: '**Today** · rest\n**Tomorrow** · Lower A', sources: [], plan_days: [{ date: today, ...rest }, { date: tomorrow, ...legs }, { date: addDays(today, -1), ...legs }] },
    report({ ...legs, title: 'Upper B' }),
  ]);
  const m = await answerCoachQuestion(db, user, 'Today is rest day');
  assert.deepEqual(JSON.parse(m.parsed!).plan_changed.dates, [today, tomorrow], 'past days are not changed');
  assert.equal(getReport(db, user.id, today)!.content.today.train, false, "today's plan is now a rest day");
  assert.equal((db.prepare('SELECT count(*) n FROM coach_report_history').get() as { n: number }).n, 1, 'the old plan is kept in history');
  assert.equal(upcomingPlans(db, user.id, today)[tomorrow]!.title, 'Lower A');
  await runDailyCoach(db, user.id, tomorrow);
  assert.equal(getReport(db, user.id, tomorrow)!.content.today.title, 'Lower A', 'the plan set in chat wins');
});

test('the coach can set part targets from the chat', async () => {
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  fakeClaude([{ reply: 'Side delts get 10-16 sets', sources: [], muscle_targets: { 'side delts': { min: 10, max: 16, reps: '12-20' } } }]);
  await answerCoachQuestion(db, user, 'my side delts are lagging');
  assert.equal(muscleTargets(db, user.id)['side delts']!.max, 16);
});
