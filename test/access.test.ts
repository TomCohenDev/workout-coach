import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAccessCheck } from '../src/access.js';
import { buildServer } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';

const cfg = loadConfig({ DATA_DIR: '.tmp-test', OWNER_EMAILS: 'tom@example.com' });

test('loopback is not signed in without DEV_USER_EMAIL', async () => {
  assert.equal(await createAccessCheck(cfg)({}, '127.0.0.1'), null);
  const dev = createAccessCheck(loadConfig({ DATA_DIR: '.tmp-test', DEV_USER_EMAIL: 'me@local' }));
  assert.deepEqual(await dev({}, '127.0.0.1'), { email: 'me@local' });
  assert.equal(await dev({}, '10.0.0.5'), null);
});

test('a non-owner email gets 403, health needs no auth', async () => {
  const app = await buildServer({ cfg, db: openDb(':memory:'), access: async () => ({ email: 'stranger@example.com' }) });
  assert.equal((await app.inject({ url: '/api/today' })).statusCode, 403);
  assert.equal((await app.inject({ url: '/health' })).statusCode, 200);
  const none = await buildServer({ cfg, db: openDb(':memory:'), access: async () => null });
  assert.equal((await none.inject({ url: '/api/today' })).statusCode, 401);
});

test('with no OWNER_EMAILS, anyone Access lets in gets through', async () => {
  const open = loadConfig({ DATA_DIR: '.tmp-test' });
  const app = await buildServer({ cfg: open, db: openDb(':memory:'), access: async () => ({ email: 'tom@example.com' }) });
  assert.notEqual((await app.inject({ url: '/api/today' })).statusCode, 403);
});

test('an owner email gets through', async () => {
  const app = await buildServer({ cfg, db: openDb(':memory:'), access: async () => ({ email: 'tom@example.com' }) });
  app.get('/api/whoami', async (req) => ({ email: req.user.email }));
  const res = await app.inject({ url: '/api/whoami' });
  assert.equal(res.json().email, 'tom@example.com');
});
