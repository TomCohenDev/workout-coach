import { mkdirSync } from 'node:fs';
import path from 'node:path';
import multipart from '@fastify/multipart';
import { createAccessCheck } from './access.js';
import { setClaudeLog } from './ai/claude.js';
import { claudeConfigured } from './ai/claude.js';
import { answerCoachQuestion, startScheduler } from './coach/daily.js';
import { needsRetag, retagExercises } from './exercises/retag.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { assignImage, detachChatPictures, exercisesMissingImages } from './exercises/image.js';
import { processBacklog } from './log/backlog.js';
import { analyzePhysique, pendingPhysique } from './physique.js';
import { setLateQuestionHook, setNewExerciseHook } from './log/handle.js';

import { userFor } from './db.js';
import { registerApi } from './routes/api.js';
import { registerAuth } from './routes/auth.js';
import { registerCopy } from './routes/copy.js';
import { ensureSetupCode } from './auth.js';
import { registerStatic } from './routes/media.js';
import { buildServer } from './server.js';
import { backfillPictures, setMediaDir } from './exercises/pictures.js';
import { fillFoodPictures } from './food.js';
import { applySeeds, seedDirFrom } from './seed.js';
import { copySettings } from './settings.js';
import { setTimeZone } from './time.js';

const cfg = loadConfig();
mkdirSync(cfg.DATA_DIR, { recursive: true });
const mediaDir = path.join(cfg.DATA_DIR, 'media');
mkdirSync(mediaDir, { recursive: true });
process.env.CLAUDE_BIN ??= cfg.CLAUDE_BIN;

const db = openDb(path.join(cfg.DATA_DIR, 'workout.db'));
setTimeZone(copySettings(db, cfg).timezone);
setMediaDir(mediaDir);
setClaudeLog(db);
const seedDir = seedDirFrom(cfg);
// Workouts logged with Claude before the app was live go to the owner: the first OWNER_EMAILS entry, or else the
// first person to sign in (only Tom can, through Cloudflare Access).
if (seedDir && cfg.OWNER_EMAILS[0]) applySeeds(db, cfg.OWNER_EMAILS[0], seedDir);

const fillImages = (ids: number[]) => {
  for (const id of ids) assignImage(db, id, mediaDir).catch(() => undefined);
};
detachChatPictures(db);
setNewExerciseHook(fillImages);
// A message saved while Claude was down that turns out to be a question gets its answer in the coach chat.
setLateQuestionHook((msg, moveToCoach) => {
  if (moveToCoach) db.prepare("UPDATE messages SET channel = 'coach' WHERE id = ?").run(msg.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(msg.user_id) as ReturnType<typeof userFor>;
  answerCoachQuestion(db, user, msg.text, false).catch(() => undefined);
});

const catchUp = () => {
  processBacklog(db)
    .then(() => fillImages(exercisesMissingImages(db)))
    .then(async () => {
      for (const id of pendingPhysique(db)) await analyzePhysique(db, id, mediaDir);
      await backfillPictures(db, mediaDir);
      await fillFoodPictures(db, mediaDir);
    })
    .catch(() => undefined);
};

let seeded = !seedDir || Boolean(cfg.OWNER_EMAILS[0]);
let scheduler: ReturnType<typeof startScheduler> | undefined;
const app = await buildServer({
  cfg,
  db,
  access: createAccessCheck(cfg),
  onUser: (user) => {
    if (seeded) return;
    seeded = true;
    const first = db.prepare('SELECT email FROM users ORDER BY id LIMIT 1').get() as { email: string };
    applySeeds(db, first.email === user.email ? user.email : first.email, seedDir!);
  },
});
await app.register(multipart, { limits: { fileSize: 12 * 1024 * 1024, files: 4 } });
registerAuth(app, { db, cfg });
registerCopy(app, { db, cfg, onChange: () => scheduler?.reschedule() });
registerApi(app, { db, mediaDir, onAfterClaude: () => processBacklog(db).catch(() => undefined) });
await registerStatic(app, mediaDir, cfg.WEB_DIR);

await app.listen({ port: cfg.PORT, host: cfg.HOST });
console.log(`workout listening on http://${cfg.HOST}:${cfg.PORT}`);
const setupCode = ensureSetupCode(db, cfg);
if (setupCode) {
  const line = `Setup code: ${setupCode}   (open this app in a browser to finish setup)`;
  const bar = '='.repeat(line.length + 4);
  console.log(`\n${bar}\n| ${line} |\n${bar}\n`);
}
scheduler = startScheduler(db, cfg);
setTimeout(catchUp, 3_000);
setInterval(catchUp, 10 * 60_000);
// One-time: re-tag exercises logged before muscle parts existed (waits until Claude is connected).
let retagging = false;
const retag = () => {
  if (retagging || !claudeConfigured() || !needsRetag(db).length) return;
  retagging = true;
  retagExercises(db)
    .then((n) => n && console.log(`re-tagged ${n} exercises with muscle parts`))
    .catch((e) => console.error('re-tag failed', e))
    .finally(() => (retagging = false));
};
setTimeout(retag, 5_000);
setInterval(retag, 10 * 60_000);
