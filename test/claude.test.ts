import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { askClaude, ClaudeError } from '../src/ai/claude.js';
import { enqueue } from '../src/ai/queue.js';
import { setAgentConfig } from '../src/ai/agent.js';
import { fakeClaude, noClaude } from './fake.js';

const schema = z.object({ answer: z.number() });

test('returns structured output that matches the schema, with tools and effort flags', async () => {
  const f = fakeClaude([{ answer: 42 }]);
  const r = await askClaude({ purpose: 't', system: 's', prompt: 'p', schema, effort: 'high', tools: ['WebSearch', 'WebFetch'] });
  assert.equal(r.data.answer, 42);
  const args = f.calls()[0]!.args;
  assert.ok(args.includes('--effort') && args.includes('high'));
  assert.equal(args[args.indexOf('--tools') + 1], 'WebSearch,WebFetch');
});
test('no tools means --tools ""', async () => {
  const f = fakeClaude([{ answer: 1 }]);
  await askClaude({ purpose: 't', system: 's', prompt: 'p', schema });
  const args = f.calls()[0]!.args;
  assert.equal(args[args.indexOf('--tools') + 1], '');
});
test('is_error result throws ClaudeError', async () => {
  fakeClaude([{ is_error: true, subtype: 'error_during_execution', result: 'limit reached' }]);
  await assert.rejects(askClaude({ purpose: 't', system: 's', prompt: 'p', schema }), ClaudeError);
});
test('schema mismatch throws ClaudeError', async () => {
  fakeClaude([{ answer: 'nope' }]);
  await assert.rejects(askClaude({ purpose: 't', system: 's', prompt: 'p', schema }), ClaudeError);
});
test('missing binary throws ClaudeError', async () => {
  noClaude();
  await assert.rejects(askClaude({ purpose: 't', system: 's', prompt: 'p', schema }), ClaudeError);
});
test('queued jobs never overlap', async () => {
  let running = 0;
  let max = 0;
  const job = () => enqueue(async () => {
    running++;
    max = Math.max(max, running);
    await new Promise((r) => setTimeout(r, 20));
    running--;
  });
  await Promise.all([job(), job(), job()]);
  assert.equal(max, 1);
});

test('model setting is the default model', async () => {
  const f = fakeClaude([{ answer: 1 }, { answer: 2 }]);
  setAgentConfig({ token: () => null, model: () => 'sonnet' });
  try {
    await askClaude({ purpose: 't', system: 's', prompt: 'p', schema });
    await askClaude({ purpose: 't', system: 's', prompt: 'p', schema, model: 'haiku' });
  } finally {
    setAgentConfig({ token: () => null, model: () => 'opus' });
  }
  const [a, b] = f.calls();
  assert.equal(a!.args[a!.args.indexOf('--model') + 1], 'sonnet');
  assert.equal(b!.args[b!.args.indexOf('--model') + 1], 'haiku');
});
