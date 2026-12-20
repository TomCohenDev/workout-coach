#!/usr/bin/env node
// A stand-in for `claude -p` in tests. FAKE_CLAUDE_RESPONSES is a JSON file holding an array of responses;
// each call takes the next one (a counter file next to it). A response is the result line Claude Code prints,
// or {"sleep": ms, ...} to wait first. Arguments and stdin are appended to FAKE_CLAUDE_LOG.
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
const file = process.env.FAKE_CLAUDE_RESPONSES;
const counter = file + '.n';
const n = existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0;
writeFileSync(counter, String(n + 1));
const all = JSON.parse(readFileSync(file, 'utf8'));
const res = all[Math.min(n, all.length - 1)];
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  if (process.env.FAKE_CLAUDE_LOG) appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args: process.argv.slice(2), input, cwdFiles: [], env_token: process.env.CLAUDE_CODE_OAUTH_TOKEN ?? null }) + '\n');
  setTimeout(() => {
    if (res.exit) process.exit(res.exit);
    process.stdout.write(JSON.stringify(res) + '\n');
  }, res.sleep ?? 0);
});
