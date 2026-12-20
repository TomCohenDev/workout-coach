import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { type AskOptions, ClaudeError } from './claude.js';

/**
 * One AI backend: a prompt and a schema in, checked JSON out. Today only Claude Code; other subscription agents
 * (Codex CLI, Gemini CLI) can be added as more implementations of this.
 */
export interface Agent {
  name: string;
  ask<T>(opts: AskOptions<T>): Promise<{ data: T; costUsd: number }>;
}

interface AgentConfig {
  /** The subscription token to run the agent with, or null (then the agent uses whatever login it has). */
  token: () => string | null;
  /** The default model when a call doesn't name one. */
  model: () => 'opus' | 'sonnet';
}

let config: AgentConfig = { token: () => process.env.CLAUDE_CODE_OAUTH_TOKEN || null, model: () => 'opus' };

export function setAgentConfig(c: AgentConfig): void {
  config = c;
}

export function agentToken(): string | null {
  return config.token();
}

const resultLine = z.object({
  is_error: z.boolean().optional(),
  subtype: z.string().optional(),
  result: z.string().optional(),
  structured_output: z.unknown().optional(),
  total_cost_usd: z.number().optional(),
});

export const claudeCode: Agent = {
  name: 'claude-code',
  ask: askOnce,
};

async function askOnce<T>(opts: AskOptions<T>): Promise<{ data: T; costUsd: number }> {
  const jsonSchema = z.toJSONSchema(opts.schema, { target: 'draft-7' });
  const cwd = await mkdtemp(path.join(tmpdir(), 'workout-claude-'));
  try {
    for (const f of opts.files ?? []) await writeFile(path.join(cwd, path.basename(f.name)), f.data);
    const tools = [...(opts.tools ?? []), ...(opts.files?.length ? ['Read'] : [])];
    const args = [
      '-p',
      '--output-format', 'json',
      '--json-schema', JSON.stringify(jsonSchema),
      '--model', opts.model ?? config.model(),
      '--effort', opts.effort ?? 'low',
      '--system-prompt', opts.system,
      '--tools', tools.join(','),
      ...(tools.length ? ['--allowedTools', ...tools] : []),
      '--setting-sources', '',
      '--strict-mcp-config',
      '--no-session-persistence',
    ];
    const bin = process.env.CLAUDE_BIN ?? 'claude';
    const pre = process.env.CLAUDE_BIN_ARGS ? [process.env.CLAUDE_BIN_ARGS] : [];
    const token = config.token();
    const env = token ? { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: token } : process.env;
    const stdout = await run(bin, [...pre, ...args], opts.prompt, cwd, opts.timeoutMs ?? 5 * 60_000, env);
    let parsedLine: unknown;
    try {
      parsedLine = JSON.parse(stdout.trim().split('\n').at(-1) ?? '{}');
    } catch {
      throw new ClaudeError('Claude Code printed something that is not JSON', false);
    }
    const line = resultLine.safeParse(parsedLine);
    if (!line.success) throw new ClaudeError('Claude Code returned something unexpected', false);
    const out = line.data;
    if (!out.is_error && out.structured_output === undefined) throw new ClaudeError(`Claude answered without the JSON: ${(out.result ?? '').slice(0, 300)}`, false);
    if (out.is_error) {
      throw new ClaudeError(`Claude did not return the JSON (${out.subtype ?? 'error'}): ${(out.result ?? '').slice(0, 300)}`);
    }
    const parsed = opts.schema.safeParse(out.structured_output);
    if (!parsed.success) throw new ClaudeError(`The answer didn't match the schema: ${z.prettifyError(parsed.error).slice(0, 800)}`, false);
    return { data: parsed.data, costUsd: out.total_cost_usd ?? 0 };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

function run(bin: string, args: string[], input: string, cwd: string, timeoutMs: number, env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(hard);
      fn();
    };
    let hard: NodeJS.Timeout | undefined;
    // On timeout: ask Claude Code to stop, then kill it, and never leave the queue waiting on a hung process.
    const timer = setTimeout(() => {
      child.kill('SIGINT');
      hard = setTimeout(() => {
        child.kill('SIGKILL');
        finish(() => reject(new ClaudeError(`Claude Code timed out after ${Math.round(timeoutMs / 1000)}s`)));
      }, 5_000);
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.stdin.on('error', () => undefined);
    child.on('error', (e) => finish(() => reject(new ClaudeError(`Couldn't start Claude Code (${bin}): ${e.message}`))));
    child.on('close', (code) =>
      finish(() => (out.trim() ? resolve(out) : reject(new ClaudeError(`Claude Code exited with ${code}: ${err.slice(0, 500)}`)))),
    );
    child.stdin.end(input);
  });
}
