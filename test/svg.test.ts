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

test('no exact match → the closest library photo, picked from the whole library; never a drawing', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(new Uint8Array([1]))) as typeof fetch;
  try {
    const f = fakeClaude([{ picks: [{ name: 'Chest-Supported Machine Row', library_id: 'Dumbbell_Incline_Row' }] }]);
    const { db, userId } = testDb();
    const ex = createExercise(db, userId, { name_en: 'Chest-Supported Machine Row', equipment: 'machine', kind: 'weight' });
    await assignImage(db, ex.id, mkdtempSync(path.join(tmpdir(), 'media-')));
    const after = getExercise(db, ex.id)!;
    assert.equal(after.image_source, 'library');
    assert.match(after.image_path!, /^library\/Dumbbell_Incline_Row/);
    assert.equal(after.library_id, 'Dumbbell_Incline_Row');
    assert.match(f.calls()[0]!.input, /Dumbbell_Incline_Row \| /, 'the whole library is offered');
    assert.equal(f.calls().length, 1, 'no drawing call');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('nothing similar in the library → no picture, no drawing', async () => {
  const f = fakeClaude([{ picks: [{ name: 'Sled Gizmo Shove', library_id: null }] }]);
  const { db, userId } = testDb();
  const ex = createExercise(db, userId, { name_en: 'Sled Gizmo Shove', kind: 'weight' });
  await assignImage(db, ex.id, mkdtempSync(path.join(tmpdir(), 'media-')));
  const after = getExercise(db, ex.id)!;
  assert.equal(after.image_source, 'none');
  assert.equal(after.image_path, null);
  assert.equal(f.calls().length, 1);
});

test('exercises with drawn pictures are picked up for a real photo', async () => {
  const { exercisesMissingImages } = await import('../src/exercises/image.js');
  const { db, userId } = testDb();
  const ex = createExercise(db, userId, { name_en: 'Hiking', kind: 'bodyweight' });
  db.prepare("update exercises set image_path = 'generated/1-0.svg', image_source = 'generated' where id = ?").run(ex.id);
  assert.deepEqual(exercisesMissingImages(db), [ex.id]);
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
