import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildServer } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { openDb, type Db } from '../src/db.js';
import { createAccessCheck } from '../src/access.js';
import { registerApi } from '../src/routes/api.js';
import { registerAuth } from '../src/routes/auth.js';
import { registerStatic } from '../src/routes/media.js';
import { ensureSetupCode, isOwner, loginLimiter } from '../src/auth.js';
import { userFor } from '../src/db.js';
import { writeFileSync, mkdirSync } from 'node:fs';

async function builtin(env: Record<string, string> = {}) {
  const data = mkdtempSync(path.join(tmpdir(), 'auth-'));
  const web = path.join(data, 'web');
  mkdirSync(web);
  writeFileSync(path.join(web, 'index.html'), '<!doctype html><title>app</title>');
  const cfg = loadConfig({ DATA_DIR: data, ...env });
  const db = openDb(':memory:');
  const code = ensureSetupCode(db)!;
  const app = await buildServer({ cfg, db, access: createAccessCheck(cfg) });
  registerAuth(app, { db, cfg });
  registerApi(app, { db, mediaDir: path.join(data, 'media') });
  await registerStatic(app, path.join(data, 'media'), web);
  return { app, db, code, cfg };
}

const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie'] ?? '').split(';')[0]!;
let ipCounter = 1;
const freshIp = () => `198.18.0.${ipCounter++}`;

async function setUp(env: Record<string, string> = {}) {
  const t = await builtin(env);
  const res = await t.app.inject({ method: 'POST', url: '/api/setup/account', remoteAddress: freshIp(), payload: { code: t.code, email: 'Me@Example.com', password: 'correct horse' } });
  assert.equal(res.statusCode, 200, res.body);
  return { ...t, cookie: cookieOf(res) };
}

test('setup needs the code and works once', async () => {
  const { app, code } = await builtin();
  const wrong = await app.inject({ method: 'POST', url: '/api/setup/account', payload: { code: 'AAAA-AAAA', email: 'a@b.c', password: 'long enough pw' } });
  assert.equal(wrong.statusCode, 403);
  const ok = await app.inject({ method: 'POST', url: '/api/setup/account', payload: { code, email: 'a@b.c', password: 'long enough pw' } });
  assert.equal(ok.statusCode, 200);
  const cookie = String(ok.headers['set-cookie']);
  assert.match(cookie, /workout_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  const again = await app.inject({ method: 'POST', url: '/api/setup/account', payload: { code, email: 'x@b.c', password: 'long enough pw' } });
  assert.equal(again.statusCode, 403);
  const state = (await app.inject({ url: '/api/auth/state' })).json();
  assert.equal(state.setupNeeded, false);
  assert.equal(state.mode, 'builtin');
});

test('setup refuses a short password', async () => {
  const { app, code } = await builtin();
  const res = await app.inject({ method: 'POST', url: '/api/setup/account', payload: { code, email: 'a@b.c', password: 'short' } });
  assert.equal(res.statusCode, 400);
});

test('signed-out requests get 401, the bundle and health stay open', async () => {
  const { app } = await builtin();
  assert.equal((await app.inject({ url: '/api/today' })).statusCode, 401);
  assert.equal((await app.inject({ url: '/media/x.jpg' })).statusCode, 401);
  assert.equal((await app.inject({ url: '/health' })).statusCode, 200);
  assert.equal((await app.inject({ url: '/' })).statusCode, 200);
  assert.equal((await app.inject({ url: '/Today' })).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/auth/state' })).json().setupNeeded, true);
});

test('login, use, logout', async () => {
  const { app } = await setUp();
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: freshIp(), payload: { email: 'me@example.com', password: 'correct horse' } });
  assert.equal(login.statusCode, 200);
  const cookie = cookieOf(login);
  assert.equal((await app.inject({ url: '/api/today', headers: { cookie } })).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/auth/state', headers: { cookie } })).json().signedIn, true);
  assert.equal((await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } })).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/today', headers: { cookie } })).statusCode, 401);
});

test('wrong password 10 times then 429', async () => {
  const { app } = await setUp();
  const ip = freshIp();
  for (let i = 0; i < 10; i++) {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: ip, payload: { email: 'me@example.com', password: 'nope nope nope' } });
    assert.equal(r.statusCode, 401);
  }
  const blocked = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: ip, payload: { email: 'me@example.com', password: 'correct horse' } });
  assert.equal(blocked.statusCode, 429);
});

test('forwarded-for from a public address is ignored', async () => {
  const { app } = await setUp();
  for (let i = 0; i < 10; i++) {
    await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '203.0.113.9', headers: { 'x-forwarded-for': `100.64.${i}.1` }, payload: { email: 'me@example.com', password: 'nope nope nope' } });
  }
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '203.0.113.9', headers: { 'x-forwarded-for': '100.64.99.1' }, payload: { email: 'me@example.com', password: 'nope nope nope' } });
  assert.equal(r.statusCode, 429);
});

test('forwarded-for from the local proxy is used', async () => {
  const { app } = await setUp();
  for (let i = 0; i < 10; i++) {
    await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': '198.51.100.1' }, payload: { email: 'me@example.com', password: 'nope nope nope' } });
  }
  const other = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': '198.51.100.2' }, payload: { email: 'me@example.com', password: 'nope nope nope' } });
  assert.equal(other.statusCode, 401);
});

test('Secure cookie behind an HTTPS proxy', async () => {
  const { app } = await setUp();
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': freshIp(), 'x-forwarded-proto': 'https' }, payload: { email: 'me@example.com', password: 'correct horse' } });
  assert.match(String(r.headers['set-cookie']), /Secure/);
});

test('expired session is refused', async () => {
  const { app, db, cookie } = await setUp();
  db.prepare('UPDATE auth_sessions SET expires_at = 1').run();
  assert.equal((await app.inject({ url: '/api/today', headers: { cookie } })).statusCode, 401);
});

test('password change signs out other sessions', async () => {
  const { app, cookie } = await setUp();
  const second = cookieOf(await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: freshIp(), payload: { email: 'me@example.com', password: 'correct horse' } }));
  const bad = await app.inject({ method: 'POST', url: '/api/auth/password', headers: { cookie }, payload: { current: 'wrong wrong wrong', next: 'brand new password' } });
  assert.equal(bad.statusCode, 403);
  const ok = await app.inject({ method: 'POST', url: '/api/auth/password', headers: { cookie }, payload: { current: 'correct horse', next: 'brand new password' } });
  assert.equal(ok.statusCode, 200);
  assert.equal((await app.inject({ url: '/api/today', headers: { cookie } })).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/today', headers: { cookie: second } })).statusCode, 401);
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: freshIp(), payload: { email: 'me@example.com', password: 'brand new password' } });
  assert.equal(login.statusCode, 200);
});

test('Access mode never asks for setup', async () => {
  const cfg = loadConfig({ DATA_DIR: '.tmp-test', KITSHN_ACCESS_TEAM_DOMAIN: 'team.example.com', KITSHN_ACCESS_AUDIENCES: 'aud' });
  const db = openDb(':memory:');
  assert.equal(ensureSetupCode(db, cfg), null);
  const app = await buildServer({ cfg, db, access: async () => ({ email: 'tom@example.com' }) });
  registerAuth(app, { db, cfg });
  const state = (await app.inject({ url: '/api/auth/state' })).json();
  assert.equal(state.mode, 'access');
  assert.equal(state.setupNeeded, false);
  assert.equal(state.signedIn, true);
  assert.equal((await app.inject({ method: 'POST', url: '/api/setup/account', payload: {} })).statusCode, 404);
});

test('owner rules', () => {
  const access = loadConfig({ DATA_DIR: '.tmp-test', KITSHN_ACCESS_TEAM_DOMAIN: 't.example.com', KITSHN_ACCESS_AUDIENCES: 'a' });
  const db: Db = openDb(':memory:');
  const first = userFor(db, 'first@example.com');
  const second = userFor(db, 'second@example.com');
  assert.equal(isOwner(db, access, first), true);
  assert.equal(isOwner(db, access, second), false);
  const named = loadConfig({ DATA_DIR: '.tmp-test', KITSHN_ACCESS_TEAM_DOMAIN: 't.example.com', KITSHN_ACCESS_AUDIENCES: 'a', OWNER_EMAILS: 'second@example.com' });
  assert.equal(isOwner(db, named, second), true);
  assert.equal(isOwner(db, named, first), false);
  const builtinCfg = loadConfig({ DATA_DIR: '.tmp-test' });
  assert.equal(isOwner(db, builtinCfg, first), false);
  db.prepare("UPDATE users SET password_hash = 'x' WHERE id = ?").run(first.id);
  assert.equal(isOwner(db, builtinCfg, { ...first, password_hash: 'x' } as typeof first), true);
});

test('limiter forgets after a success', () => {
  const ip = freshIp();
  for (let i = 0; i < 9; i++) assert.equal(loginLimiter.hit(ip), true);
  loginLimiter.reset(ip);
  for (let i = 0; i < 10; i++) assert.equal(loginLimiter.hit(ip), true);
  assert.equal(loginLimiter.hit(ip), false);
});

test('percent-encoded paths do not get past sign-in', async () => {
  const { app } = await builtin();
  for (const url of ['/%61pi/today', '/%61pi/exercises', '/%61pi/copy', '/%61pi/exercises/1', '/%2561pi/today']) {
    const r = await app.inject({ url });
    assert.ok(r.statusCode === 401 || r.statusCode === 404 || (r.statusCode === 200 && r.headers['content-type']?.toString().includes('text/html')), `${url} → ${r.statusCode} ${r.body.slice(0, 80)}`);
    assert.notEqual(r.statusCode, 500, url);
  }
  assert.equal((await app.inject({ url: '/%61pi/today' })).statusCode, 401);
});

test('a media file is never served signed out, however the path is written', async () => {
  const t = await builtin();
  const mediaDir = path.join(t.cfg.DATA_DIR, 'media');
  mkdirSync(mediaDir, { recursive: true });
  writeFileSync(path.join(mediaDir, 'secret.jpg'), 'SECRET-PHOTO');
  for (const url of ['/media/secret.jpg', '/%6Dedia/secret.jpg', '/media/%73ecret.jpg', '//media/secret.jpg', '/MEDIA/secret.jpg']) {
    const r = await t.app.inject({ url });
    assert.ok(!r.body.includes('SECRET-PHOTO'), `${url} leaked`);
  }
});

test('parallel wrong passwords still hit the limit', async () => {
  const { app } = await setUp();
  const ip = freshIp();
  const all = await Promise.all(
    Array.from({ length: 30 }, () => app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: ip, payload: { email: 'me@example.com', password: 'nope nope nope' } })),
  );
  assert.equal(all.filter((r) => r.statusCode === 401).length, 10);
  assert.equal(all.filter((r) => r.statusCode === 429).length, 20);
});

test('forwarded-for from a private address is not trusted by default', async () => {
  const { app } = await setUp();
  for (let i = 0; i < 10; i++) {
    await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '172.17.0.1', headers: { 'x-forwarded-for': `9.9.9.${i}` }, payload: { email: 'me@example.com', password: 'nope nope nope' } });
  }
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '172.17.0.1', headers: { 'x-forwarded-for': '9.9.9.99' }, payload: { email: 'me@example.com', password: 'nope nope nope' } });
  assert.equal(r.statusCode, 429);
});

test('TRUST_PROXY widens who may forward addresses', async () => {
  const { app } = await setUp({ TRUST_PROXY: '172.16.0.0/12' });
  for (let i = 0; i < 10; i++) {
    await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '172.17.0.1', headers: { 'x-forwarded-for': '198.51.100.7' }, payload: { email: 'me@example.com', password: 'nope nope nope' } });
  }
  const other = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '172.17.0.1', headers: { 'x-forwarded-for': '198.51.100.8' }, payload: { email: 'me@example.com', password: 'nope nope nope' } });
  assert.equal(other.statusCode, 401);
});

test('a forged forwarded loopback address never gets the dev shortcut', async () => {
  const { app } = await builtin({ DEV_USER_EMAIL: 'dev@local' });
  const r = await app.inject({ url: '/api/today', remoteAddress: '203.0.113.5', headers: { 'x-forwarded-for': '127.0.0.1' } });
  assert.equal(r.statusCode, 401);
  const viaLocalProxy = await app.inject({ url: '/api/today', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': '203.0.113.5' } });
  assert.equal(viaLocalProxy.statusCode, 401, 'a visitor relayed by a local proxy is not the developer');
});
