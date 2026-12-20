import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { applySeeds, seedDirFrom } from '../src/seed.js';
import { openDb } from '../src/db.js';
import { loadConfig } from '../src/config.js';

const dir = path.resolve('test/fixtures/seed');

test('seeds are applied once to the owner', () => {
  const db = openDb(':memory:');
  assert.equal(applySeeds(db, 'me@example.com', dir), 2);
  assert.equal(applySeeds(db, 'me@example.com', dir), 0);
  const sets = db.prepare("select st.reps, st.weight_kg from sets st join sessions s on s.id = st.session_id where s.date = '2026-01-05' order by st.position").all();
  assert.deepEqual(sets.map((s: any) => `${s.weight_kg}x${s.reps}`), ['60x8', '60x8', '60x8', '40xnull', '40xnull', '40xnull']);
  assert.match((db.prepare("select notes from sessions where date = '2026-01-05'").get() as any).notes, /Sample seed/);
});

test('older days land on their own dates, sorted, with unknown reps allowed', () => {
  const db = openDb(':memory:');
  applySeeds(db, 'me@example.com', dir);
  const dates = db.prepare('select date from sessions order by date').all().map((r: any) => r.date);
  assert.deepEqual(dates, ['2026-01-03', '2026-01-05']);
  const ohp = db.prepare("select count(*) n from sets st join exercises e on e.id = st.exercise_id where e.name_en = 'Overhead Press' and st.reps is null").get() as any;
  assert.equal(ohp.n, 3);
});

test('seeds need SEED_DIR', () => {
  assert.equal(seedDirFrom(loadConfig({})), null);
  assert.equal(seedDirFrom(loadConfig({ SEED_DIR: '/app/assets/seed' })), '/app/assets/seed');
});
