import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage } from '../src/log/parse.js';
import { fakeClaude } from './fake.js';

test('reading a message uses the faster Sonnet model, not the copy default', async () => {
  const fake = fakeClaude([{}]);
  await parseMessage('bench 3x8 60kg', { today: '2026-12-20', exercises: [], recent: '', todaySets: '', recentChat: '' }).catch(() => {});
  const args = fake.calls()[0].args;
  assert.equal(args[args.indexOf('--model') + 1], 'sonnet');
});
