import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, SPLIT, UNSPLIT, wholeOf, isPart, muscleVocabulary } from '../src/muscles.js';

test('parts map to their whole muscle', () => {
  assert.equal(wholeOf('side delts'), 'shoulders');
  assert.equal(wholeOf('lats'), 'lats');
  assert.equal(wholeOf('Soleus'), 'calves');
  assert.ok(isPart('neck flexors'));
  assert.ok(!isPart('shoulders'));
  assert.deepEqual(SPLIT.triceps, ['triceps long head', 'triceps lateral head', 'triceps medial head']);
  for (const whole of Object.values(PARTS)) assert.ok(SPLIT[whole], whole);
  assert.ok(UNSPLIT.includes('middle back'));
  assert.match(muscleVocabulary(), /shoulders: front delts, side delts, rear delts/);
});

test('common spellings map to the vocabulary', async () => {
  const { canonicalMuscle } = await import('../src/muscles.js');
  assert.equal(canonicalMuscle('Rear Delts'), 'rear delts');
  assert.equal(canonicalMuscle('rear deltoids'), 'rear delts');
  assert.equal(canonicalMuscle('Rhomboids'), 'middle back');
  assert.equal(canonicalMuscle('middle trapezius'), 'middle back');
  assert.equal(canonicalMuscle('Upper traps'), 'traps');
  assert.equal(canonicalMuscle('quads'), 'quadriceps');
  assert.equal(wholeOf('rear deltoids'), 'shoulders');
});
