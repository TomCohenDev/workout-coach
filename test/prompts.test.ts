import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PARSE_SYSTEM, COACH_SYSTEM } from '../src/ai/prompts.js';
import { profileSchema } from '../src/coach/profile.js';

const promptSources = ['src/ai/prompts.ts', 'src/food-photo.ts', 'src/photo-message.ts', 'src/physique.ts', 'src/food.ts',
  ...readdirSync('src/coach').map((f) => path.join('src/coach', f)), ...readdirSync('src/log').map((f) => path.join('src/log', f))];

test("prompts don't assume Israel or one person's diet", () => {
  for (const f of promptSources) assert.doesNotMatch(readFileSync(f, 'utf8'), /ISRAEL|Israeli|lives in Israel|Tnuva|Tara\/|Strauss/, f);
  assert.doesNotMatch(readFileSync('src/coach/daily.ts', 'utf8'), /their low-carb preference/);
  assert.match(PARSE_SYSTEM, /PROFILE\.country/);
  assert.match(PARSE_SYSTEM, /TIMEZONE/);
  assert.doesNotMatch(COACH_SYSTEM, /low-carb/);
});

test('the profile can hold a country', () => {
  const p = profileSchema.parse({ goal: 'strength', days_per_week: 3, injuries: 'none', equipment: 'gym', working_weights: [], country: 'Canada' });
  assert.equal(p.country, 'Canada');
});

test('exercise tagging and the coach use muscle parts', () => {
  assert.match(PARSE_SYSTEM, /side delts/);
  assert.match(PARSE_SYSTEM, /triceps long head/);
  assert.match(COACH_SYSTEM, /muscle_parts/);
  assert.match(readFileSync('src/photo-message.ts', 'utf8'), /muscleVocabulary\(\)/);
});
