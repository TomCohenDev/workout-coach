import { timeZone } from '../time.js';
import { z } from 'zod';
import { askClaude } from '../ai/claude.js';
import { PARSE_SYSTEM } from '../ai/prompts.js';
import { enqueue } from '../ai/queue.js';
import { foodEditSchema, mealSchema } from '../food.js';

const setSchema = z.object({
  reps: z.number().int().min(0).optional(),
  weight_kg: z.number().min(0).optional(),
  duration_s: z.number().int().min(0).optional(),
  added_weight_kg: z.number().optional(),
});

export const parsedLogSchema = z.object({
  kind: z.enum(['log', 'food', 'correction', 'undo', 'delete', 'question', 'plan', 'profile', 'exercise', 'other']),
  date_offset_days: z.number().int().max(0).min(-30).default(0),
  entries: z
    .array(
      z.object({
        exercise: z.string().min(1),
        exercise_he: z.string().optional(),
        said_as: z.string(),
        kind: z.enum(['weight', 'bodyweight', 'timed']),
        muscles: z.array(z.string()),
        equipment: z.string().optional(),
        sets: z.array(setSchema).min(1),
      }),
    )
    .default([]),
  /** Fixes to sets already logged, one per set. */
  corrections: z
    .array(z.object({ exercise: z.string(), set_index: z.number().int().optional(), reps: z.number().int().optional(), weight_kg: z.number().optional() }))
    .optional(),
  clarification: z.string().optional(),
  /** Food eaten that isn't logged yet, with nutrient estimates. */
  food: mealSchema.optional(),
  /** Changes to foods already logged (by id), one per food. */
  food_edits: z.array(foodEditSchema).optional(),
  /** Lasting facts about the athlete worth remembering (any kind of message): preferences, schedule, injuries… */
  remember: z
    .array(z.object({ kind: z.enum(['preference', 'habit', 'schedule', 'response', 'injury', 'other']), text: z.string() }))
    .max(3)
    .optional(),
  /** Exercises whose sets to remove on the day given by date_offset_days. */
  delete_exercises: z.array(z.string()).optional(),
  /** Only the fields the user changed. */
  profile_update: z
    .object({
      height_cm: z.number().optional(),
      bodyweight_kg: z.number().optional(),
      target_bodyweight_kg: z.number().optional(),
      goal: z.enum(['strength', 'hypertrophy', 'general', 'mixed']).optional(),
      goal_details: z.string().optional(),
      days_per_week: z.number().int().min(1).max(7).optional(),
      session_minutes: z.number().int().optional(),
      experience: z.string().optional(),
      injuries: z.string().optional(),
      equipment: z.string().optional(),
      diet: z.string().optional(),
      notes: z.string().optional(),
    })
    .optional(),
  /** kind "exercise": an exercise to add to the catalogue without logging sets. */
  new_exercise: z
    .object({ name_en: z.string().min(1), name_he: z.string().optional(), muscles: z.array(z.string()), equipment: z.string().optional(), kind: z.enum(['weight', 'bodyweight', 'timed']) })
    .optional(),
  /** The part of the message that asks to change a training plan (any day, or the program), in the user's words. The coach applies it. */
  plan_request: z.string().optional(),
  /** Anything beyond the numbers, for the coach: grip, technique, supersets, failure, how it felt, pain, setup. */
  session_note: z.string().optional(),
  reply: z.string().default(''),
});

export type ParsedLog = z.infer<typeof parsedLogSchema>;

export interface ParseContext {
  today: string;
  exercises: { name_en: string; name_he: string | null; aliases: string[] }[];
  recent: string;
  todaySets: string;
  /** The last few chat messages, so an answer to a clarifying question is read with the question. */
  recentChat: string;
  /** Foods logged in the last days with their ids (one JSON per line), so they can be changed or removed. */
  loggedFoods?: string;
  /** Foods this athlete logged before (one JSON per line), to reuse their exact products and nutrients. */
  knownFoods?: string;
  /** Today's coach plan, numbered, so "#2" / "exercise 2" can be resolved. */
  todayPlan?: string;
  /** The current profile, so edits like "add 2 kg to my target" apply correctly. */
  profile?: string;
}

export async function parseMessage(text: string, ctx: ParseContext): Promise<ParsedLog> {
  const prompt = `TODAY: ${ctx.today}
KNOWN EXERCISES:
<data>${JSON.stringify(ctx.exercises)}</data>
RECENT SESSIONS:
<data>${ctx.recent || 'none'}</data>
LOGGED TODAY:
<data>${ctx.todaySets || 'nothing yet'}</data>
LOGGED FOODS (last 3 days, with the id to use in food_edits):
<data>${ctx.loggedFoods || 'none'}</data>
FOODS THEY LOGGED BEFORE (newest first):
<data>${ctx.knownFoods || 'none'}</data>
TODAY'S PLAN (numbered):
<data>${ctx.todayPlan || 'none'}</data>
PROFILE:
<data>${ctx.profile || '{}'}</data>
TIMEZONE:
<data>${timeZone()}</data>
RECENT CHAT (oldest first; the MESSAGE below may answer a question asked here):
<data>${ctx.recentChat || 'none'}</data>

MESSAGE:
<data>${text}</data>`;
  const r = await enqueue(() => askClaude({ purpose: 'parse', system: PARSE_SYSTEM, prompt, schema: parsedLogSchema, model: 'sonnet', effort: 'low', timeoutMs: 90_000 }));
  return r.data;
}
