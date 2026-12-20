import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLog, applyCorrection, undoLast } from '../src/log/apply.js';
import type { ParsedLog } from '../src/log/parse.js';
import { testDb } from './helpers.js';

const bench = (sets: { reps: number; weight_kg: number }[]): ParsedLog => ({
  kind: 'log', date_offset_days: 0, reply: 'Logged',
  entries: [{ exercise: 'Bench Press', exercise_he: 'לחיצת חזה', said_as: "בנץ'", kind: 'weight', muscles: ['chest'], equipment: 'barbell', sets }],
});
const msg = (db: any, userId: number) => Number(db.prepare("insert into messages (user_id, role, channel, text, status, for_date) values (?, 'user', 'log', 'x', 'pending', '2026-12-16')").run(userId).lastInsertRowid);
const setCount = (db: any) => (db.prepare('select count(*) n from sets').get() as any).n;

test('a log creates the session and the sets, and the said-as name becomes an alias', () => {
  const { db, userId } = testDb();
  const r = applyLog(db, userId, msg(db, userId), bench([{ reps: 3, weight_kg: 100 }, { reps: 3, weight_kg: 100 }, { reps: 3, weight_kg: 100 }]), '2026-12-16');
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0]!.sets.length, 3);
  assert.equal(r.newExerciseIds.length, 1);
  assert.equal(setCount(db), 3);
  const ex = db.prepare('select aliases from exercises').get() as any;
  assert.ok(JSON.parse(ex.aliases).includes('בנץ'));
});

test('a heavier set later is reported as a PR', () => {
  const { db, userId } = testDb();
  applyLog(db, userId, msg(db, userId), bench([{ reps: 3, weight_kg: 100 }]), '2026-12-14');
  const r = applyLog(db, userId, msg(db, userId), bench([{ reps: 3, weight_kg: 105 }]), '2026-12-16');
  assert.ok(r.prs.some((p) => p.kind === 'weight' && p.value === 105));
  assert.equal(r.newExerciseIds.length, 0);
});

test('undo removes the last log of the day, and a second undo says there is nothing left', () => {
  const { db, userId } = testDb();
  const m1 = msg(db, userId);
  applyLog(db, userId, m1, bench([{ reps: 3, weight_kg: 100 }]), '2026-12-16');
  db.prepare("update messages set status='done' where id=?").run(m1);
  const m2 = msg(db, userId);
  applyLog(db, userId, m2, bench([{ reps: 5, weight_kg: 80 }, { reps: 5, weight_kg: 80 }]), '2026-12-16');
  db.prepare("update messages set status='done' where id=?").run(m2);
  assert.equal(undoLast(db, userId).undone, true);
  assert.equal(setCount(db), 1);
  assert.equal((db.prepare('select status from messages where id=?').get(m2) as any).status, 'undone');
  assert.equal(undoLast(db, userId).undone, true);
  assert.deepEqual(undoLast(db, userId), { undone: false, reason: 'Nothing to undo' });
});

test('a correction changes only the last set', () => {
  const { db, userId } = testDb();
  applyLog(db, userId, msg(db, userId), bench([{ reps: 3, weight_kg: 100 }, { reps: 3, weight_kg: 100 }]), '2026-12-16');
  const r = applyCorrection(db, userId, { exercise: 'bench', set_index: -1, reps: 2 }, '2026-12-16');
  assert.equal(r.corrected, true);
  const reps = (db.prepare('select reps from sets order by position').all() as any[]).map((x) => x.reps);
  assert.deepEqual(reps, [3, 2]);
});

test('a correction with nothing logged today changes nothing', () => {
  const { db, userId } = testDb();
  assert.deepEqual(applyCorrection(db, userId, { exercise: 'bench', reps: 2 }, '2026-12-16'), { corrected: false, reason: 'Nothing logged today to correct' });
});

test("a log's details (grip, supersets, failure) are added to the day's notes", () => {
  const { db, userId } = testDb();
  applyLog(db, userId, msg(db, userId), { ...bench([{ reps: 3, weight_kg: 100 }]), session_note: 'Paused reps, close grip' }, '2026-12-16');
  applyLog(db, userId, msg(db, userId), { ...bench([{ reps: 5, weight_kg: 80 }]), session_note: 'Back-to-back with flys' }, '2026-12-16');
  const notes = (db.prepare('select notes from sessions').get() as any).notes;
  assert.match(notes, /Paused reps, close grip/);
  assert.match(notes, /Back-to-back with flys/);
});
