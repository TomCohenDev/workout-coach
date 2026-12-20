import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUserMessage, processMessage, type MessageRow } from '../src/log/handle.js';
import { processBacklog } from '../src/log/backlog.js';
import { applyLog, undoLast } from '../src/log/apply.js';
import { createExercise, findExercise } from '../src/exercises/resolve.js';
import { userFor } from '../src/db.js';
import { fakeClaude, noClaude } from './fake.js';
import { testDb } from './helpers.js';

const logOut = { kind: 'log', date_offset_days: 0, reply: 'ok', entries: [{ exercise: 'Bench Press', said_as: 'bench', kind: 'weight', muscles: ['chest'], sets: [{ reps: 3, weight_kg: 100 }] }] };
const setCount = (db: any) => (db.prepare('select count(*) n from sets').get() as any).n;

test('a message being parsed is not parsed again by the backlog', async () => {
  fakeClaude([{ ...logOut, sleep: 300 }, logOut]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const live = handleUserMessage(db, user, 'bench', new Date('2026-12-16T10:00:00Z'));
  await new Promise((r) => setTimeout(r, 50));
  await processBacklog(db);
  await live;
  assert.equal(setCount(db), 1);
});

test('the same client message id is only logged once', async () => {
  fakeClaude([logOut, logOut]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const a = await handleUserMessage(db, user, 'bench', new Date(), { clientId: 'abc' });
  const b = await handleUserMessage(db, user, 'bench', new Date(), { clientId: 'abc' });
  assert.equal(a.message.id, b.message.id);
  assert.equal(b.result.type, 'duplicate');
  assert.equal(setCount(db), 1);
});

test('an offline message keeps the date it was written, within 3 days', async () => {
  noClaude();
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const now = new Date('2026-12-16T22:10:00Z'); // 00:10 on the 17th in Israel
  const r = await handleUserMessage(db, user, 'bench', now, { createdAt: Date.parse('2026-12-16T21:50:00Z') }); // 23:50 on the 16th
  assert.equal(r.message.for_date, '2026-12-16');
  const old = await handleUserMessage(db, user, 'bench old', now, { createdAt: Date.parse('2026-12-01T10:00:00Z') });
  assert.equal(old.message.for_date, '2026-12-14', 'clamped to 3 days back');
  const future = await handleUserMessage(db, user, 'bench future', now, { createdAt: Date.parse('2027-01-01T10:00:00Z') });
  assert.equal(future.message.for_date, '2026-12-17');
});

test('undo removes the most recent log even when it was for yesterday', () => {
  const { db, userId } = testDb();
  const msg = (d: string) => Number(db.prepare("insert into messages (user_id, role, channel, text, status, for_date) values (?, 'user', 'log', 'x', 'done', ?)").run(userId, d).lastInsertRowid);
  const today = msg('2026-12-16');
  applyLog(db, userId, today, logOut as any, '2026-12-16');
  const late = msg('2026-12-16');
  applyLog(db, userId, late, { ...logOut, entries: [{ ...logOut.entries[0], exercise: 'Squat', said_as: 'squat' }] } as any, '2026-12-15');
  assert.equal(undoLast(db, userId).undone, true);
  assert.equal((db.prepare('select status from messages where id=?').get(late) as any).status, 'undone');
  assert.equal((db.prepare('select status from messages where id=?').get(today) as any).status, 'done');
});

test('an answer Claude gets wrong marks that message failed and the backlog moves on', async () => {
  noClaude();
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const bad = await handleUserMessage(db, user, 'weird', new Date());
  const good = await handleUserMessage(db, user, 'bench', new Date());
  fakeClaude([{ kind: 'log', date_offset_days: -45, entries: [], reply: '' }, logOut]);
  await processBacklog(db);
  assert.equal((db.prepare('select status from messages where id=?').get(bad.message.id) as any).status, 'failed');
  assert.equal((db.prepare('select status from messages where id=?').get(good.message.id) as any).status, 'done');
});

test('curly quotes from phone keyboards do not create a second exercise', () => {
  const { db, userId } = testDb();
  const a = createExercise(db, userId, { name_en: 'Bench Press', aliases: ["בנץ'"], kind: 'weight' });
  assert.equal(findExercise(db, userId, 'בנץ’')?.id, a.id);
  assert.equal(findExercise(db, userId, '“bench press”')?.id, a.id);
});

test('a long coach job does not block logging (separate lanes)', async () => {
  const { enqueue } = await import('../src/ai/queue.js');
  const order: string[] = [];
  const slow = enqueue(async () => { await new Promise((r) => setTimeout(r, 200)); order.push('coach'); }, 'slow');
  const fast = enqueue(async () => { order.push('parse'); });
  await Promise.all([slow, fast]);
  assert.deepEqual(order, ['parse', 'coach']);
});

test('the answer to a clarifying question is read together with the recent chat', async () => {
  const f = fakeClaude([{ kind: 'other', date_offset_days: 0, entries: [], reply: '', clarification: 'Which exercise was 3×6 @ 73 kg?' }, logOut]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  await handleUserMessage(db, user, '3 sets 73 6 reps', new Date());
  await handleUserMessage(db, user, 'Kneeling cable crunch', new Date());
  const prompt = f.calls()[1]!.input;
  assert.match(prompt, /3 sets 73 6 reps/);
  assert.match(prompt, /Which exercise was 3×6 @ 73 kg\?/);
});

test('the same text sent again within 45 s is a duplicate, later it is a new set', async () => {
  fakeClaude([logOut, logOut]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const t = Date.parse('2026-12-16T10:00:00Z');
  await handleUserMessage(db, user, '80 for 10', new Date(t));
  db.prepare("update messages set created_at = datetime(?, 'unixepoch') where role = 'user'").run(Math.floor(t / 1000));
  assert.equal((await handleUserMessage(db, user, '80 for 10', new Date(t + 20_000))).result.type, 'duplicate');
  assert.equal((await handleUserMessage(db, user, '80 for 10', new Date(t + 120_000))).result.type, 'logged');
});

test('"remove the dumbbell bench press from today" deletes only that exercise, not the last log', async () => {
  fakeClaude([logOut, { kind: 'log', date_offset_days: 0, reply: 'ok', entries: [{ exercise: 'Dumbbell Bench Press', said_as: 'db bench', kind: 'weight', muscles: ['chest'], sets: [{ reps: 6, weight_kg: 27 }] }] }, { kind: 'log', date_offset_days: -1, reply: 'ok', entries: [{ exercise: 'Plate Pinch', said_as: 'pinch', kind: 'timed', muscles: ['forearms'], sets: [{ weight_kg: 5 }] }] }, { kind: 'delete', date_offset_days: 0, entries: [], delete_exercises: ['Dumbbell Bench Press'], reply: '' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const now = new Date('2026-12-16T10:00:00Z');
  await handleUserMessage(db, user, 'bench 100 3', now);
  await handleUserMessage(db, user, 'db bench 27 6', new Date(now.getTime() + 60_000));
  await handleUserMessage(db, user, 'yesterday pinch 5', new Date(now.getTime() + 120_000));
  const r = await handleUserMessage(db, user, 'remove the dumbbell bench press from today', new Date(now.getTime() + 180_000));
  assert.equal(r.result.type, 'deleted');
  assert.match((r.result as any).reply, /Dumbbell Bench Press/);
  const names = (db.prepare('select e.name_en from sets st join exercises e on e.id = st.exercise_id').all() as any[]).map((x) => x.name_en).sort();
  assert.deepEqual(names, ['Bench Press', 'Plate Pinch']);
});

test('undo says what it removed and from which day', async () => {
  fakeClaude([logOut, { kind: 'undo', date_offset_days: 0, entries: [], reply: '' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  await handleUserMessage(db, user, 'bench', new Date('2026-12-16T10:00:00Z'));
  const r = await handleUserMessage(db, user, 'undo that', new Date('2026-12-16T10:05:00Z'));
  assert.match((r.result as any).reply, /Bench Press.*16 Dec|16 Dec.*Bench Press/);
});

test('"did #2" is read against today\'s numbered plan and the recent chat (all channels)', async () => {
  const f = fakeClaude([logOut]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  db.prepare("insert into coach_reports (user_id, date, kind, content) values (?, '2026-12-17', 'daily', ?)").run(user.id, JSON.stringify({ today: { train: true, title: 'Back', why: '', exercises: [{ name: 'Lat Pulldown', sets: 4, reps: '6-10', target_kg: 60 }, { name: 'Seated Cable Row', sets: 3, reps: '10-12', target_kg: 50 }] }, fixes: [], progress: [], sources: [], research_notes: [] }));
  db.prepare("insert into messages (user_id, role, channel, text, status) values (?, 'assistant', 'coach', '1. [[Back Squat]] · 4×6-8 · **70 kg**', 'done')").run(user.id);
  await handleUserMessage(db, user, 'did #2 with 55 kg 3x10', new Date('2026-12-17T10:00:00Z'));
  const prompt = f.calls()[0]!.input;
  assert.match(prompt, /2\. Seated Cable Row/);
  assert.match(prompt, /1\. \[\[Back Squat\]\]/);
});
