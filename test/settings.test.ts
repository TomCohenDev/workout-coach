import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { loadConfig } from '../src/config.js';
import { copySettings, getSetting, setSetting } from '../src/settings.js';

test('env wins over saved settings and is locked', () => {
  const db = openDb(':memory:');
  setSetting(db, 'timezone', 'Asia/Tokyo');
  const s = copySettings(db, loadConfig({ TZ_NAME: 'Europe/Berlin' }));
  assert.equal(s.timezone, 'Europe/Berlin');
  assert.equal(s.locked.timezone, true);
});

test('saved settings apply when env is empty', () => {
  const db = openDb(':memory:');
  const none = copySettings(db, loadConfig({}));
  assert.deepEqual(
    { timezone: none.timezone, coachHour: none.coachHour, reviewHour: none.reviewHour, model: none.model },
    { timezone: 'UTC', coachHour: 5, reviewHour: 21, model: 'opus' },
  );
  setSetting(db, 'timezone', 'Asia/Tokyo');
  setSetting(db, 'coach_hour', '6');
  const s = copySettings(db, loadConfig({}));
  assert.equal(s.timezone, 'Asia/Tokyo');
  assert.equal(s.coachHour, 6);
  assert.equal(s.locked.timezone, false);
  assert.equal(s.locked.coachHour, false);
});

test('setSetting null deletes', () => {
  const db = openDb(':memory:');
  setSetting(db, 'model', 'sonnet');
  assert.equal(getSetting(db, 'model'), 'sonnet');
  setSetting(db, 'model', null);
  assert.equal(getSetting(db, 'model'), null);
});
