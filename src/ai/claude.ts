import { z } from 'zod';
import type { Db } from '../db.js';
import { agentToken, claudeCode } from './agent.js';

/**
 * Claude through the owner's own subscription: Claude Code headless (`claude -p`) with CLAUDE_CODE_OAUTH_TOKEN, a token from
 * `claude setup-token`. One prompt in, JSON out, checked against a zod schema. No settings, no MCP, no saved session,
 * and only the tools a call names.
 */

export interface AskOptions<T> {
  purpose: string;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  model?: string;
  effort?: 'low' | 'medium' | 'high';
  /** Built-in tools to allow, e.g. ["WebSearch", "WebFetch"]. Default: none. */
  tools?: string[];
  /** Files placed in Claude's working folder (Claude may Read them). */
  files?: { name: string; data: Buffer | string }[];
  timeoutMs?: number;
}

export interface ClaudeResult<T> {
  data: T;
  costUsd: number;
  ms: number;
}

export class ClaudeError extends Error {
  /** true: Claude couldn't be reached or refused (try again later). false: it answered, but not in the expected shape. */
  readonly unavailable: boolean;
  constructor(message: string, unavailable = true) {
    super(message);
    this.name = 'ClaudeError';
    this.unavailable = unavailable;
  }
}


let logDb: Db | null = null;
/** Every call is logged to claude_calls (time and Claude Code's cost estimate), so Tom can see the load. */
export function setClaudeLog(db: Db | null): void {
  logDb = db;
}

/** Claude can be called: a token (from env or saved in the app), a local login, or a test stand-in. */
export function claudeConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(agentToken() || env.CLAUDE_LOCAL_LOGIN || env.CLAUDE_BIN_ARGS);
}

export async function askClaude<T>(opts: AskOptions<T>): Promise<ClaudeResult<T>> {
  const started = Date.now();
  try {
    const result = await claudeCode.ask(opts);
    log(opts.purpose, Date.now() - started, result.costUsd, true, null);
    return { ...result, ms: Date.now() - started };
  } catch (e) {
    const err = e instanceof ClaudeError ? e : new ClaudeError(String((e as Error)?.message ?? e));
    log(opts.purpose, Date.now() - started, 0, false, err.message.slice(0, 500));
    throw err;
  }
}

function log(purpose: string, ms: number, cost: number, ok: boolean, error: string | null) {
  try {
    logDb?.prepare('INSERT INTO claude_calls (purpose, ms, cost_usd, ok, error) VALUES (?,?,?,?,?)').run(purpose, ms, cost, ok ? 1 : 0, error);
  } catch {
    /* logging never breaks a call */
  }
}

