import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildServer } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { openDb, type Db } from '../src/db.js';
import { registerAuth } from '../src/routes/auth.js';
import { registerCopy } from '../src/routes/copy.js';
import { setTimeZone, timeZone } from '../src/time.js';
import { fakeClaude } from './fake.js';

const ACCESS = { KITSHN_ACCESS_TEAM_DOMAIN: 't.example.com', KITSHN_ACCESS_AUDIENCES: 'a' };

/** Access-mode app where `who()` decides the caller; the first caller becomes the owner. */
async function app(env: Record<string, string> = {}, who = () => 'owner@example.com') {
  const cfg = loadConfig({ DATA_DIR: mkdtempSync(path.join(tmpdir(), 'copy-')), ...ACCESS, ...env });
  const db: Db = openDb(':memory:');
  let changes = 0;
  const a = await buildServer({ cfg, db, access: async () => ({ email: who() }) });
  registerAuth(a, { db, cfg });
  registerCopy(a, { db, cfg, onChange: () => changes++ });
  return { a, db, changes: () => changes };
}

afterEach(() => {
  delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
  setTimeZone('Asia/Jerusalem');
});

test('token is saved, reported, never returned', async () => {
  const { a } = await app();
  assert.equal((await a.inject({ method: 'PUT', url: '/api/copy/claude-token', payload: { token: '  sk-ant-oat-test  ' } })).statusCode, 200);
  const res = await a.inject({ url: '/api/copy' });
  const body = res.json();
  assert.equal(body.claude.connected, true);
  assert.equal(body.claude.source, 'saved');
  assert.ok(body.claude.savedAt);
  assert.ok(!res.body.includes('sk-ant-oat-test'));
  assert.equal((await a.inject({ method: 'DELETE', url: '/api/copy/claude-token' })).statusCode, 200);
  assert.equal((await a.inject({ url: '/api/copy' })).json().claude.connected, false);
});

test('empty token is refused', async () => {
  const { a } = await app();
  assert.equal((await a.inject({ method: 'PUT', url: '/api/copy/claude-token', payload: { token: '   ' } })).statusCode, 400);
});

test('env token wins and is locked', async () => {
  process.env.CLAUDE_CODE_OAUTH_TOKEN = 'from-env';
  const { a } = await app();
  const body = (await a.inject({ url: '/api/copy' })).json();
  assert.equal(body.claude.source, 'env');
  assert.equal(body.locked.claudeToken, true);
  assert.equal((await a.inject({ method: 'PUT', url: '/api/copy/claude-token', payload: { token: 'x' } })).statusCode, 409);
});

test('the saved token reaches Claude', async () => {
  const f = fakeClaude([{ ok: true }]);
  const { a } = await app();
  await a.inject({ method: 'PUT', url: '/api/copy/claude-token', payload: { token: 'sk-ant-oat-saved' } });
  const res = await a.inject({ method: 'POST', url: '/api/copy/claude-test' });
  assert.deepEqual(res.json(), { ok: true });
  assert.equal(f.calls()[0]!.env_token, 'sk-ant-oat-saved');
});

test('the test reports a missing connection in plain words', async () => {
  fakeClaude([{ ok: true }]);
  const { a } = await app();
  const saved = process.env.CLAUDE_BIN_ARGS;
  delete process.env.CLAUDE_BIN_ARGS;
  try {
    assert.deepEqual((await a.inject({ method: 'POST', url: '/api/copy/claude-test' })).json(), { ok: false, error: 'Not connected' });
  } finally {
    process.env.CLAUDE_BIN_ARGS = saved;
  }
});

test('non-owner cannot change copy settings', async () => {
  let email = 'owner@example.com';
  const { a } = await app({}, () => email);
  await a.inject({ url: '/api/copy' }); // the owner signs in first
  email = 'friend@example.com';
  const res = await a.inject({ url: '/api/copy' });
  assert.equal(res.json().isOwner, false);
  assert.equal((await a.inject({ method: 'PUT', url: '/api/copy', payload: { coachHour: 7 } })).statusCode, 403);
  assert.equal((await a.inject({ method: 'PUT', url: '/api/copy/claude-token', payload: { token: 'x' } })).statusCode, 403);
  assert.equal((await a.inject({ method: 'POST', url: '/api/copy/claude-test' })).statusCode, 403);
});

test('locked field refuses change', async () => {
  const { a } = await app({ TZ_NAME: 'Europe/Berlin' });
  assert.equal((await a.inject({ method: 'PUT', url: '/api/copy', payload: { timezone: 'Asia/Tokyo' } })).statusCode, 409);
});

test('bad values are refused', async () => {
  const { a } = await app();
  assert.equal((await a.inject({ method: 'PUT', url: '/api/copy', payload: { timezone: 'Mars/Base' } })).statusCode, 400);
  assert.equal((await a.inject({ method: 'PUT', url: '/api/copy', payload: { coachHour: 24 } })).statusCode, 400);
  assert.equal((await a.inject({ method: 'PUT', url: '/api/copy', payload: { model: 'gpt' } })).statusCode, 400);
});

test('changing the timezone applies now', async () => {
  const { a, changes } = await app();
  const res = await a.inject({ method: 'PUT', url: '/api/copy', payload: { timezone: 'America/New_York', coachHour: 6, model: 'sonnet' } });
  assert.equal(res.statusCode, 200);
  assert.equal(timeZone(), 'America/New_York');
  assert.equal(changes(), 1);
  const body = (await a.inject({ url: '/api/copy' })).json();
  assert.equal(body.coachHour, 6);
  assert.equal(body.model, 'sonnet');
});
