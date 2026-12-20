import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDate, localHour, setTimeZone, weekStart, addDays, dayOfWeek } from '../src/time.js';

test('localDate follows the configured timezone', () => {
  setTimeZone('America/New_York');
  assert.equal(localDate(new Date('2026-03-10T04:30:00Z')), '2026-03-10'); // 00:30 in New York
  assert.equal(localDate(new Date('2026-03-10T03:30:00Z')), '2026-03-09');
  assert.equal(localHour(new Date('2026-03-10T04:30:00Z')), 0);
  setTimeZone('Asia/Jerusalem');
  assert.equal(localDate(new Date('2026-03-09T22:30:00Z')), '2026-03-10');
  assert.equal(localDate(new Date('2026-07-15T21:30:00Z')), '2026-07-16'); // summer time (UTC+3)
  assert.throws(() => setTimeZone('Mars/Base'), RangeError);
  assert.equal(localDate(new Date('2026-03-09T22:30:00Z')), '2026-03-10', 'a bad name leaves the zone as it was');
});
test('weeks start on Sunday', () => {
  assert.equal(weekStart('2026-12-16'), '2026-12-13');
  assert.equal(weekStart('2026-12-13'), '2026-12-13');
  assert.equal(weekStart('2026-12-19'), '2026-12-13');
});
test('addDays crosses months', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(dayOfWeek('2026-12-13'), 0);
});
