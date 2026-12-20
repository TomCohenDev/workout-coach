import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** Point the Claude wrapper at the fake CLI, answering with these structured outputs in order. */
export function fakeClaude(outputs: unknown[]): { calls: () => { args: string[]; input: string }[] } {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-claude-'));
  const file = path.join(dir, 'responses.json');
  const log = path.join(dir, 'log.jsonl');
  writeFileSync(file, JSON.stringify(outputs.map((o) => (o && typeof o === 'object' && ('is_error' in o || 'exit' in o) ? o : { is_error: false, structured_output: o, total_cost_usd: 0.01, sleep: (o as { sleep?: number })?.sleep }))));
  process.env.FAKE_CLAUDE_RESPONSES = file;
  process.env.FAKE_CLAUDE_LOG = log;
  process.env.CLAUDE_BIN = process.execPath;
  process.env.CLAUDE_BIN_ARGS = path.resolve('test/fixtures/fake-claude.mjs');
  return {
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []),
  };
}

export function noClaude() {
  process.env.CLAUDE_BIN = path.join(tmpdir(), 'definitely-not-claude-' + Date.now());
  delete process.env.CLAUDE_BIN_ARGS;
}
