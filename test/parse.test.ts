import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUserMessage } from '../src/log/handle.js';
import { processBacklog } from '../src/log/backlog.js';
import { fakeClaude, noClaude } from './fake.js';
import { testDb } from './helpers.js';
import { userFor } from '../src/db.js';

const logOut = { kind: 'log', date_offset_days: 0, reply: 'Logged bench', entries: [{ exercise: 'Bench Press', said_as: 'bench', kind: 'weight', muscles: ['chest'], sets: [{ reps: 3, weight_kg: 100 }] }] };
const now = new Date('2026-12-16T08:00:00Z');

test('when Claude is unavailable the message is kept pending', async () => {
  noClaude();
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await handleUserMessage(db, user, 'bench 100 3x1', now);
  assert.equal(r.result.type, 'pending');
  assert.equal((db.prepare('select status from messages where id=?').get(r.message.id) as any).status, 'pending');
});

test('the backlog parses pending messages once Claude is back, on the day they were said', async () => {
  noClaude();
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await handleUserMessage(db, user, 'bench 100 3x1', new Date('2026-12-15T21:30:00Z'));
  fakeClaude([logOut]);
  assert.equal(await processBacklog(db), 1);
  assert.equal((db.prepare('select status from messages where id=?').get(r.message.id) as any).status, 'done');
  assert.equal((db.prepare('select date from sessions').get() as any).date, '2026-12-15');
});

test('a log message is saved, and the assistant reply is stored', async () => {
  fakeClaude([logOut]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await handleUserMessage(db, user, 'bench 100 3x1', now);
  assert.equal(r.result.type, 'logged');
  assert.equal((db.prepare("select text from messages where role='assistant'").get() as any).text, 'Logged bench');
});

test('a question is handed to the coach, a clarification is asked back', async () => {
  fakeClaude([{ kind: 'question', date_offset_days: 0, entries: [], reply: '' }, { kind: 'other', date_offset_days: 0, entries: [], reply: '', clarification: 'How much weight?' }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  assert.equal((await handleUserMessage(db, user, 'what should I do tomorrow?', now)).result.type, 'question');
  const c = await handleUserMessage(db, user, 'did bench', now);
  assert.deepEqual(c.result, { type: 'clarify', reply: 'How much weight?' });
});
