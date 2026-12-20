import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMemory, listMemory, learnFromWeek, memoryForCoach } from '../src/coach/memory.js';
import { buildCoachContext } from '../src/coach/daily.js';
import { handleUserMessage } from '../src/log/handle.js';
import { userFor } from '../src/db.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

test('a lasting preference said in chat is remembered and the coach sees it', async () => {
  fakeClaude([{ kind: 'other', date_offset_days: 0, entries: [], reply: 'Noted', remember: [{ kind: 'preference', text: 'Dislikes the leg press; prefers hack squat' }] }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  await handleUserMessage(db, user, 'I hate the leg press, give me hack squats instead', new Date());
  assert.deepEqual(listMemory(db, user.id).map((m) => m.text), ['Dislikes the leg press; prefers hack squat']);
  const ctx = JSON.parse(buildCoachContext(db, user.id, '2026-12-17'));
  assert.match(JSON.stringify(ctx.memory), /leg press/);
});

test('the weekly learning pass adds, updates and retires notes', async () => {
  const { db, userId } = testDb();
  const a = addMemory(db, userId, 'schedule', 'Trains Mon/Wed/Fri', 'chat');
  const b = addMemory(db, userId, 'response', 'Bench stalls above 100 kg', 'week');
  fakeClaude([{ add: [{ kind: 'habit', text: 'Skips hamstring work on leg days', evidence: '0 hamstring sets in 2 leg sessions' }], update: [{ id: a, text: 'Trains Sun/Mon/Wed/Sat (4 days)' }], retire: [b] }]);
  await learnFromWeek(db, userId, '2026-12-20');
  const texts = listMemory(db, userId).map((m) => m.text).sort();
  assert.deepEqual(texts, ['Skips hamstring work on leg days', 'Trains Sun/Mon/Wed/Sat (4 days)']);
  assert.equal(memoryForCoach(db, userId).length, 2);
});

test('the coach gets detail for 8 weeks plus a whole-history summary per exercise', () => {
  const { db, userId } = testDb();
  const ex = db.prepare("insert into exercises (user_id,name_en) values (?, 'Bench Press')").run(userId).lastInsertRowid;
  for (const [date, w] of [['2026-06-01', 80], ['2026-12-14', 100]] as const) {
    const s = db.prepare('insert into sessions (user_id,date) values (?,?)').run(userId, date).lastInsertRowid;
    db.prepare('insert into sets (session_id,exercise_id,position,reps,weight_kg) values (?,?,0,3,?)').run(s, ex, w);
  }
  const ctx = JSON.parse(buildCoachContext(db, userId, '2026-12-16'));
  assert.deepEqual(Object.keys(ctx.log), ['2026-12-14'], 'only the last 8 weeks in full');
  const h = ctx.history_by_exercise.find((x: any) => x.exercise === 'Bench Press');
  assert.equal(h.sessions, 2);
  assert.equal(h.first_date, '2026-06-01');
  assert.equal(h.best_e1rm, 110);
});
