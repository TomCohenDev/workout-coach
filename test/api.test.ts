import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import multipart from '@fastify/multipart';
import { buildServer } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { registerApi } from '../src/routes/api.js';
import { registerStatic } from '../src/routes/media.js';
import { fakeClaude } from './fake.js';

async function app(email = 'tom@example.com') {
  const data = mkdtempSync(path.join(tmpdir(), 'api-'));
  const cfg = loadConfig({ DATA_DIR: data, OWNER_EMAILS: 'tom@example.com' });
  const db = openDb(':memory:');
  const a = await buildServer({ cfg, db, access: async () => ({ email }) });
  await a.register(multipart);
  registerApi(a, { db, mediaDir: path.join(data, 'media') });
  await registerStatic(a, path.join(data, 'media'), path.join(data, 'nope'));
  return a;
}

test('log, see it today, undo it', async () => {
  fakeClaude([{ kind: 'log', date_offset_days: 0, reply: 'ok', entries: [{ exercise: 'Bench Press', said_as: 'bench', kind: 'weight', muscles: ['chest'], sets: [{ reps: 3, weight_kg: 100 }, { reps: 3, weight_kg: 100 }] }] }]);
  const a = await app();
  const post = await a.inject({ method: 'POST', url: '/api/messages', payload: { text: 'bench 100 2x3', channel: 'log' } });
  assert.equal(post.json().result.type, 'logged');
  const today = (await a.inject({ url: '/api/today' })).json();
  assert.equal(today.sessions[0].sets.length, 2);
  assert.equal(today.onboarded, false);
  assert.equal((await a.inject({ method: 'POST', url: '/api/undo' })).json().undone, true);
  assert.equal((await a.inject({ url: '/api/today' })).json().sessions.length, 0);
  const ex = (await a.inject({ url: '/api/exercises' })).json().exercises;
  assert.equal(ex.length, 1);
  assert.equal((await a.inject({ url: `/api/exercises/${ex[0].id}` })).statusCode, 200);
  const progress = (await a.inject({ url: '/api/progress' })).json();
  assert.deepEqual(progress.parts.shoulders, ['front delts', 'side delts', 'rear delts']);
  assert.equal(typeof progress.thisWeek.setsByPart, 'object');
});

test('strangers are refused and media paths cannot escape', async () => {
  const s = await app('x@evil.com');
  assert.equal((await s.inject({ url: '/api/today' })).statusCode, 403);
  const a = await app();
  assert.equal((await a.inject({ url: '/media/../workout.db' })).statusCode, 404);
});

test('physique photos upload as multipart and list back', async () => {
  fakeClaude([{ summary: '• ok', strong: [], weak_points: ['Calves'], suggestions: [], compared_to_previous: null }]);
  const a = await app();
  const boundary = 'XBOUNDARY';
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="note"\r\n\r\nfront, morning\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="a.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
    Buffer.from('fakejpg'),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await a.inject({ method: 'POST', url: '/api/physique', payload: body, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } });
  assert.equal(res.statusCode, 202);
  assert.equal(res.json().entry.photos.length, 1);
  const list = (await a.inject({ url: '/api/physique' })).json().entries;
  assert.equal(list[0].note, 'front, morning');
});

test('/api/today says when a coach answer is still being written', async () => {
  fakeClaude([{ reply: '**ok**', sources: [], sleep: 400 }]);
  const a = await app();
  const ask = a.inject({ method: 'POST', url: '/api/messages', payload: { text: 'should I deload?', channel: 'coach' } });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await a.inject({ url: '/api/today' })).json().answering, true);
  await ask;
  assert.equal((await a.inject({ url: '/api/today' })).json().answering, false);
});
