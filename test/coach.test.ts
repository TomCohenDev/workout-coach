import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDailyCoach, buildCoachContext } from '../src/coach/daily.js';
import { activeProgram } from '../src/coach/program.js';
import { muscleTargets } from '../src/coach/targets.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

const report = (withProgram: boolean) => ({
  today: { train: true, title: 'Upper', why: 'because', exercises: [{ name: 'Bench Press', sets: 3, reps: '5', target_kg: 102.5 }] },
  fixes: [], progress: ['Bench up 5 kg'], sources: [{ id: 1, title: 'Schoenfeld 2017', url: 'https://example.org' }],
  research_notes: [{ topic: 'volume', summary: 's', urls: ['https://example.org'] }],
  ...(withProgram ? { weekly: { summary: 'ok', volume_notes: [], lift_trends: [] }, program: { split: 'Upper/Lower', block_weeks: 4, weeks: [] } } : {}),
});

test('one report per day; a second run without force does not call Claude', async () => {
  const f = fakeClaude([report(true), report(false)]);
  const { db, userId } = testDb();
  await runDailyCoach(db, userId, '2026-12-16');
  await runDailyCoach(db, userId, '2026-12-16');
  assert.equal(f.calls().length, 1);
  assert.equal((db.prepare('select count(*) n from research_notes').get() as any).n, 1);
});

test('on Sunday a new program replaces the old one', async () => {
  fakeClaude([report(true), report(true)]);
  const { db, userId } = testDb();
  await runDailyCoach(db, userId, '2026-12-13');
  const first = activeProgram(db, userId)!;
  await runDailyCoach(db, userId, '2026-12-20');
  assert.notEqual(activeProgram(db, userId)!.id, first.id);
  assert.equal((db.prepare("select count(*) n from programs where status='past'").get() as any).n, 1);
});

test('context counts rest days since training started', () => {
  const { db, userId } = testDb();
  const ex = db.prepare("insert into exercises (user_id,name_en) values (?, 'Squat')").run(userId).lastInsertRowid;
  const s = db.prepare("insert into sessions (user_id,date) values (?, '2026-12-12')").run(userId).lastInsertRowid;
  db.prepare('insert into sets (session_id,exercise_id,position,reps,weight_kg) values (?,?,0,5,100)').run(s, ex);
  const ctx = JSON.parse(buildCoachContext(db, userId, '2026-12-16'));
  assert.equal(ctx.days_since_last_workout, 4);
  assert.equal(ctx.rest_days_last_14, 3);
});

test("the coach context includes the athlete's own recent messages", () => {
  const { db, userId } = testDb();
  db.prepare("insert into messages (user_id, role, channel, text, status, for_date, created_at) values (?, 'user', 'log', 'held 20 kg with two fingers until failure', 'done', '2026-12-15', datetime('now'))").run(userId);
  const ctx = JSON.parse(buildCoachContext(db, userId, '2026-12-16'));
  assert.match(JSON.stringify(ctx.athlete_messages), /two fingers/);
});

test('refreshing a report keeps the earlier version in history', async () => {
  fakeClaude([report(false), { ...report(false), today: { ...report(false).today, title: 'Second' } }]);
  const { db, userId } = testDb();
  db.prepare("insert into programs (user_id, split, block_start, block_weeks, weeks) values (?, 'x', '2026-12-13', 4, '[]')").run(userId);
  await runDailyCoach(db, userId, '2026-12-16');
  await runDailyCoach(db, userId, '2026-12-16', { force: true });
  const { reportHistory, listSources } = await import('../src/coach/daily.js');
  const h = reportHistory(db, userId);
  assert.equal(h.length, 1);
  assert.equal(h[0]!.content.today.title, 'Upper');
  const s = listSources(db, userId);
  assert.equal(s[0]!.url, 'https://example.org');
  assert.equal(s[0]!.times_cited, 2);
});

test('chat answers: markdown with [[Exercise]] markers; pictures for every marked exercise; no sources shown', async () => {
  const { answerCoachQuestion } = await import('../src/coach/daily.js');
  const { userFor } = await import('../src/db.js');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(new Uint8Array([1]))) as typeof fetch;
  try {
    fakeClaude([{ reply: '**Tomorrow: legs**\n- [[Back Squat]] 4×6-8 @ 70 kg\n- [[Romanian Deadlift]] 3×8-10', sources: [{ id: 1, title: 'X 2016', url: 'https://x' }] }]);
    const { db } = testDb();
    const user = userFor(db, 'tom@example.com');
    const m = await answerCoachQuestion(db, user, 'what tomorrow?');
    const parsed = JSON.parse(m.parsed!);
    assert.deepEqual(parsed.exercises, ['Back Squat', 'Romanian Deadlift']);
    assert.ok(parsed.pictures['Romanian Deadlift'], 'marked exercise has a picture');
    assert.equal(parsed.show_sources, false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('daily report can set part targets', async () => {
  const { db, userId } = testDb();
  fakeClaude([report(true), { ...report(false), muscle_targets: { 'side delts': { min: 8, max: 12, reps: '12-20', why: 'lagging' } } }]);
  await runDailyCoach(db, userId, '2026-12-13');
  await runDailyCoach(db, userId, '2026-12-16');
  assert.equal(muscleTargets(db, userId)['side delts']!.min, 8);
});

test('the daily prompt asks for part targets only until some exist', async () => {
  const { db, userId } = testDb();
  const f = fakeClaude([report(true), report(false), report(false)]);
  await runDailyCoach(db, userId, '2026-12-13');
  await runDailyCoach(db, userId, '2026-12-14');
  assert.match(f.calls()[1]!.input, /No muscle part has a target yet/);
  db.prepare("insert into muscle_targets (user_id, muscle, min, max) values (?, 'side delts', 8, 12)").run(userId);
  await runDailyCoach(db, userId, '2026-12-15');
  assert.doesNotMatch(f.calls()[2]!.input, /No muscle part has a target yet/);
});

test("coach context lists muscle parts and this week's sets", () => {
  const { db, userId } = testDb();
  const ex = db.prepare(`insert into exercises (user_id,name_en,muscles) values (?, 'Lateral Raise', '["side delts"]')`).run(userId).lastInsertRowid;
  const s = db.prepare("insert into sessions (user_id,date) values (?, '2026-12-14')").run(userId).lastInsertRowid;
  db.prepare('insert into sets (session_id,exercise_id,position,reps,weight_kg) values (?,?,0,12,10)').run(s, ex);
  const ctx = JSON.parse(buildCoachContext(db, userId, '2026-12-16'));
  assert.equal(ctx.muscle_parts.split.shoulders.length, 3);
  assert.equal(ctx.sets_this_week.parts['side delts'], 1);
  assert.equal(ctx.sets_this_week.muscles.shoulders, 1);
});
