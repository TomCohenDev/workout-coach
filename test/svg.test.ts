import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sanitizeSvg } from '../src/svg.js';
import { assignImage } from '../src/exercises/image.js';
import { createExercise, getExercise } from '../src/exercises/resolve.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

test('dangerous SVG parts are removed', () => {
  const s = sanitizeSvg('<svg onload="x()"><script>a</script><a href="http://e"><circle r="1"/></a><use href="#ok"/></svg>')!;
  assert.match(s, /<circle/);
  for (const bad of ['onload', '<script', 'http://e']) assert.ok(!s.includes(bad), bad);
  assert.match(s, /href="#ok"/);
  assert.equal(sanitizeSvg('<div/>'), null);
});

test('no library match → Claude draws an SVG that is stored as generated', async () => {
  fakeClaude([{ library_id: null }, { start: '<svg viewBox="0 0 512 512"><circle r="9"/></svg>', end: '<svg viewBox="0 0 512 512"><circle r="20"/></svg>' }]);
  const { db, userId } = testDb();
  const ex = createExercise(db, userId, { name_en: 'Sled Gizmo Shove', kind: 'weight' });
  await assignImage(db, ex.id, mkdtempSync(path.join(tmpdir(), 'media-')));
  const after = getExercise(db, ex.id)!;
  assert.equal(after.image_source, 'generated');
  assert.match(after.image_path!, /^generated\/.+\.svg$/);
  assert.equal(after.image_frames.length, 2, 'start and end frames show the motion');
});

test('a clear library match needs no Claude call at all', async () => {
  const { noClaude } = await import('./fake.js');
  noClaude();
  const { db, userId } = testDb();
  const ex = createExercise(db, userId, { name_en: 'Dumbbell Bench Press', equipment: 'dumbbell', kind: 'weight' });
  const media = mkdtempSync(path.join(tmpdir(), 'media-'));
  const { pickLibraryEntry } = await import('../src/exercises/image.js');
  assert.equal(pickLibraryEntry(getExercise(db, ex.id)!)?.id, 'Dumbbell_Bench_Press');
  db.prepare("update exercises set library_id = 'Butterfly' where id = ?").run(ex.id);
  assert.equal(pickLibraryEntry(getExercise(db, ex.id)!)?.id, 'Butterfly', 'a stored library_id wins');
  void media;
});
