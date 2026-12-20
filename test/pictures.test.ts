import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { exercisePictures } from '../src/exercises/pictures.js';
import { createExercise } from '../src/exercises/resolve.js';
import { testDb } from './helpers.js';

test('suggested exercises get pictures: own exercise first, then the library, none when unknown', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(new Uint8Array([1, 2, 3]))) as typeof fetch;
  try {
    const { db, userId } = testDb();
    const own = createExercise(db, userId, { name_en: 'Pec Deck Fly', kind: 'weight' });
    db.prepare("update exercises set image_path = 'photos/me.jpg', image_source = 'photo' where id = ?").run(own.id);
    const media = mkdtempSync(path.join(tmpdir(), 'media-'));
    const pics = await exercisePictures(db, userId, ['Pec Deck Fly', 'Romanian Deadlift', 'Zorbo Wiggle'], media);
    assert.equal(pics['Pec Deck Fly']!.image_path, 'photos/me.jpg');
    assert.match(pics['Romanian Deadlift']!.image_path!, /^library\/Romanian_Deadlift/);
    assert.equal(pics['Romanian Deadlift']!.image_frames.length, 2);
    assert.equal(pics['Zorbo Wiggle'], undefined);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('plural and common-alias names still find their library picture', async () => {
  const { pickLibraryEntry } = await import('../src/exercises/image.js');
  const pick = (n: string) => pickLibraryEntry({ name_en: n, equipment: null, library_id: null })?.id;
  assert.match(pick('Lying Leg Curl') ?? '', /Lying_Leg_Curls/);
  assert.match(pick('Seated Cable Row') ?? '', /Seated_Cable_Rows/);
  assert.match(pick('Back Squat') ?? '', /Barbell_(Full_)?Squat/);
  assert.match(pick('Standing Calf Raise') ?? '', /Calf_Raise/);
});

test('names the quick match misses get a picture chosen by Claude from library candidates, then stored', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(new Uint8Array([1]))) as typeof fetch;
  try {
    const { fillMissingPictures } = await import('../src/exercises/pictures.js');
    const { fakeClaude } = await import('./fake.js');
    const f = fakeClaude([{ picks: [{ name: 'Chest-Supported Row', library_id: 'Dumbbell_Incline_Row' }, { name: 'Zorbo Wiggle', library_id: null }] }]);
    const { db, userId } = testDb();
    const media = mkdtempSync(path.join(tmpdir(), 'media-'));
    const pics = await fillMissingPictures(db, userId, ['Chest-Supported Row', 'Zorbo Wiggle'], {}, media, true);
    assert.match(f.calls()[0]!.input, /Chest-Supported Row/, 'one batched pick call for all names first');
    assert.match(pics['Chest-Supported Row']!.image_path!, /Dumbbell_Incline_Row/);
    assert.equal(pics['Zorbo Wiggle'], undefined);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('no library match: no drawn picture; backfill replaces old drawn pictures with a library photo', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(new Uint8Array([1]))) as typeof fetch;
  try {
    const { fillMissingPictures, exercisePictures, backfillPictures } = await import('../src/exercises/pictures.js');
    const { fakeClaude } = await import('./fake.js');
    const f = fakeClaude([{ picks: [{ name: 'Zorbo Wiggle', library_id: null }] }, { picks: [{ name: 'Chest-Supported Row', library_id: 'Dumbbell_Incline_Row' }] }]);
    const { db, userId } = testDb();
    const media = mkdtempSync(path.join(tmpdir(), 'media-'));
    assert.equal((await fillMissingPictures(db, userId, ['Zorbo Wiggle'], {}, media, true))['Zorbo Wiggle'], undefined);
    const drawn = { image_path: 'generated/old-0.svg', image_frames: [], image_source: 'generated' };
    db.prepare("insert into picture_cache (name, image_path, image_frames, image_source) values ('chest supported row', 'generated/old-0.svg', '[]', 'generated')").run();
    const id = db.prepare("insert into messages (user_id, role, channel, text, status, parsed) values (?, 'assistant', 'coach', '- [[Chest-Supported Row]] · 4×8 · ~40 kg', 'done', ?)").run(userId, JSON.stringify({ format: 'markdown', pictures: { 'Chest-Supported Row': drawn } })).lastInsertRowid;
    assert.equal(await backfillPictures(db, media), 1);
    const parsed = JSON.parse((db.prepare('select parsed from messages where id = ?').get(id) as any).parsed);
    assert.match(parsed.pictures['Chest-Supported Row'].image_path, /Dumbbell_Incline_Row/);
    assert.equal(f.calls().length, 2, 'no drawing calls');
    const again = await exercisePictures(db, userId, ['chest supported row'], media);
    assert.match(again['chest supported row']!.image_path!, /Dumbbell_Incline_Row/, 'the cache now holds the photo');
  } finally {
    globalThis.fetch = realFetch;
  }
});
