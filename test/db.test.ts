import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, userFor } from '../src/db.js';

test('migrations create every table and can run twice', () => {
  const db = openDb(':memory:');
  openDb(':memory:');
  const tables = db.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%'").all().map((r: any) => r.name).sort();
  assert.deepEqual(tables, ['athlete_memory', 'auth_sessions', 'bodyweight', 'claude_calls', 'coach_report_history', 'coach_reports', 'coach_reviews', 'exercises', 'food_items', 'meals', 'messages', 'muscle_targets', 'physique', 'picture_cache', 'plan_days', 'programs', 'research_notes', 'schema_version', 'seeds', 'sessions', 'sets', 'settings', 'users']);
});

test('userFor returns the same user for the same email', () => {
  const db = openDb(':memory:');
  const a = userFor(db, 'Tom@Example.com');
  const b = userFor(db, 'tom@example.com');
  assert.equal(a.id, b.id);
});
