/**
 * Forgotten password: `docker compose exec app node dist/reset-password.js you@example.com`, then type the new password
 * (or pipe it in). Signs that account out everywhere.
 */
import path from 'node:path';
import { createInterface } from 'node:readline';
import { deleteAllSessions, hashPassword, MIN_PASSWORD } from './auth.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';

async function readPassword(): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdin.isTTY ? process.stdout : undefined, terminal: Boolean(process.stdin.isTTY) });
  if (process.stdin.isTTY) {
    // Hide what is typed.
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
      if (s.includes('New password')) process.stdout.write(s);
    };
  }
  return new Promise((resolve) => {
    rl.question('New password: ', (answer) => {
      rl.close();
      if (process.stdin.isTTY) process.stdout.write('\n');
      resolve(answer.replace(/\r?\n$/, ''));
    });
  });
}

async function main(): Promise<number> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error('Usage: node dist/reset-password.js <email>');
    return 1;
  }
  const cfg = loadConfig();
  const db = openDb(path.join(cfg.DATA_DIR, 'workout.db'));
  const user = db.prepare('SELECT id FROM users WHERE email = ? AND password_hash IS NOT NULL').get(email) as { id: number } | undefined;
  if (!user) {
    console.error(`No account with the email ${email}.`);
    return 1;
  }
  const pw = await readPassword();
  if (pw.length < MIN_PASSWORD) {
    console.error(`Use at least ${MIN_PASSWORD} characters.`);
    return 1;
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(pw), user.id);
  deleteAllSessions(db, user.id);
  console.log('Password changed. All sessions signed out.');
  return 0;
}

main().then((code) => process.exit(code));
