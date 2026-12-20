import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { addPhysiquePhotos, analyzePhysique, listPhysique } from '../src/physique.js';
import { buildCoachContext } from '../src/coach/daily.js';
import { userFor } from '../src/db.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

const analysis = { summary: '• Lean, strong upper chest', strong: ['Upper chest'], weak_points: ['Rear delts lag behind front delts'], suggestions: ['Add 6 sets/week rear delt flyes'], compared_to_previous: null };

test('physique photos are saved with the date, analysed, and the coach sees the analysis', async () => {
  const f = fakeClaude([analysis]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const media = mkdtempSync(path.join(tmpdir(), 'media-'));
  const entry = await addPhysiquePhotos(db, user, media, [{ data: Buffer.from('jpg'), mime: 'image/jpeg' }, { data: Buffer.from('jpg2'), mime: 'image/jpeg' }], 'front and side, morning', new Date('2026-12-16T08:00:00Z'));
  assert.equal(entry.date, '2026-12-16');
  assert.equal(entry.photos.length, 2);
  await analyzePhysique(db, entry.id, media);
  const [saved] = listPhysique(db, user.id);
  assert.deepEqual(saved!.analysis!.weak_points, ['Rear delts lag behind front delts']);
  assert.ok(f.calls()[0]!.args.includes('Read'), 'Claude can read the photo files');
  const ctx = JSON.parse(buildCoachContext(db, user.id, '2026-12-17'));
  assert.match(JSON.stringify(ctx.physique), /Rear delts/);
});
