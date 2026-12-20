import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { handlePhotoMessage } from '../src/photo-message.js';
import { dayNutrition } from '../src/food.js';
import { userFor } from '../src/db.js';
import { fakeClaude } from './fake.js';
import { testDb } from './helpers.js';

const jpg = { data: Buffer.from('jpg'), mime: 'image/jpeg' };

test('a photo of supplements is logged as food with micronutrients from the label', async () => {
  const f = fakeClaude([{ kind: 'food', reply: 'Multivitamin logged: 1 tablet', food: { meal: 'breakfast', items: [{ name: 'Multivitamin (Solgar)', amount: '1 tablet', kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, micros: { vitamin_d_ug: 25, zinc_mg: 15, magnesium_mg: 100 } }] } }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await handlePhotoMessage(db, user, mkdtempSync(path.join(tmpdir(), 'm-')), [jpg, jpg], 'my pills this morning', new Date('2026-12-16T08:00:00Z'));
  assert.equal(r.type, 'food');
  assert.equal(f.calls()[0]!.args.includes('Read'), true);
  assert.match(f.calls()[0]!.input, /photo-1\.jpg.*photo-2\.jpg/s, 'both photos go to Claude in one message');
  const day = dayNutrition(db, user.id, '2026-12-16');
  assert.equal(day.totals.micros.vitamin_d_ug, 25);
  assert.ok(day.meals[0]!.photo_path);
});

test('a photo of a machine names the exercise and becomes its picture', async () => {
  fakeClaude([{ kind: 'machine', reply: 'That is a pec deck', machine: { exercise_en: 'Pec Deck Fly', exercise_he: 'פרפר', muscles: ['chest'], equipment: 'machine', kind: 'weight', confident: true } }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await handlePhotoMessage(db, user, mkdtempSync(path.join(tmpdir(), 'm-')), [jpg], '', new Date());
  assert.equal(r.type, 'machine');
  const ex = db.prepare("select image_source from exercises where name_en = 'Pec Deck Fly'").get() as any;
  assert.equal(ex.image_source, 'photo');
});

test('a photo the AI is not sure is an exercise never creates one; it asks instead', async () => {
  fakeClaude([{ kind: 'machine', reply: 'Not sure', machine: { exercise_en: 'No exercise identified', muscles: [], kind: 'weight', confident: false } }]);
  const { db } = testDb();
  const user = userFor(db, 'tom@example.com');
  const r = await handlePhotoMessage(db, user, mkdtempSync(path.join(tmpdir(), 'm-')), [jpg], '', new Date());
  assert.equal(r.type, 'other');
  assert.equal((db.prepare('select count(*) n from exercises').get() as any).n, 0);
});

test('the old photo button (/api/photos without exerciseId) goes through the same AI decision', async () => {
  const { buildServer } = await import('../src/server.js');
  const { loadConfig } = await import('../src/config.js');
  const { openDb } = await import('../src/db.js');
  const { registerApi } = await import('../src/routes/api.js');
  const multipart = (await import('@fastify/multipart')).default;
  fakeClaude([{ kind: 'food', reply: 'Multivitamin logged', food: { items: [{ name: 'Multivitamin', amount: '1 tablet', kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, micros: { zinc_mg: 15 } }] } }]);
  const data = mkdtempSync(path.join(tmpdir(), 'api-'));
  const db = openDb(':memory:');
  const a = await buildServer({ cfg: loadConfig({ DATA_DIR: data, OWNER_EMAILS: 'tom@example.com' }), db, access: async () => ({ email: 'tom@example.com' }) });
  await a.register(multipart);
  registerApi(a, { db, mediaDir: path.join(data, 'media') });
  const b = 'XB';
  const body = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="photo"; filename="p.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`), Buffer.from('jpg'), Buffer.from(`\r\n--${b}--\r\n`)]);
  const res = await a.inject({ method: 'POST', url: '/api/photos', payload: body, headers: { 'content-type': `multipart/form-data; boundary=${b}` } });
  assert.equal(res.statusCode, 200);
  assert.equal((db.prepare('select count(*) n from exercises').get() as any).n, 0);
  assert.equal((db.prepare('select count(*) n from food_items').get() as any).n, 1);
});

test('a photo message keeps the id the app gave it, so the app never shows it twice while the AI looks', async () => {
  const { buildServer } = await import('../src/server.js');
  const { loadConfig } = await import('../src/config.js');
  const { openDb } = await import('../src/db.js');
  const { registerApi } = await import('../src/routes/api.js');
  const multipart = (await import('@fastify/multipart')).default;
  fakeClaude([{ kind: 'other', reply: 'What is this?' }]);
  const data = mkdtempSync(path.join(tmpdir(), 'api-'));
  const db = openDb(':memory:');
  const a = await buildServer({ cfg: loadConfig({ DATA_DIR: data, OWNER_EMAILS: 'tom@example.com' }), db, access: async () => ({ email: 'tom@example.com' }) });
  await a.register(multipart);
  registerApi(a, { db, mediaDir: path.join(data, 'media') });
  const b = 'XB';
  const body = Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="photo"; filename="p.jpg"\r\nContent-Type: image/jpeg\r\n\r\njpg\r\n--${b}\r\nContent-Disposition: form-data; name="clientId"\r\n\r\nphoto-1\r\n--${b}--\r\n`);
  const res = await a.inject({ method: 'POST', url: '/api/messages/photos', payload: body, headers: { 'content-type': `multipart/form-data; boundary=${b}` } });
  assert.equal(res.statusCode, 200);
  const { messages } = (await a.inject({ url: '/api/messages' })).json();
  assert.deepEqual(messages.map((m: any) => [m.role, m.client_id]), [['user', 'photo-1'], ['assistant', null]]);
});
