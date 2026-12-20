# Changelog

## 2026-12-20: Faster coach replies

- Chat messages are read with Sonnet instead of the copy's default model, so the coach starts answering a few
  seconds sooner.
- The daily coach report and the evening review think at medium effort instead of high.

## 2026-12-20: Exercise photos instead of stick figures

- Every exercise now gets a real photo: when the library has no exact match, the closest movement is used (e.g. a
  chest-supported machine row shows an incline-bench dumbbell row). Stick-figure drawings are no longer made.
- Existing stick figures, in the exercise list and in past coach messages and plans, are replaced in the background.
- An exercise with nothing similar in the library shows its name only.

## 2026-12-20: Muscle parts

- Shoulders, chest, biceps, triceps, neck, calves and abs are now split into parts: front, side and rear delts; upper
  and mid chest; biceps long head, short head and brachialis; triceps long, lateral and medial heads; neck flexors,
  extensors and sides; gastrocnemius and soleus; abs and obliques.
- Exercises are tagged with parts. A set still counts once for its whole muscle, so muscle totals don't inflate.
- Progress: tap a split muscle to see each part's sets this week and last week, the coach's suggested target (sets
  and reps) and its reason. A part with no target yet says "coach sets this".
- The coach decides the per-part targets. It sets them within a day of updating, then revises them at the weekly
  review or when you ask in the chat. Plans name the part each exercise is for.
- Exercises logged before this update are re-tagged once, in the background, as soon as Claude is connected.
  Anything that can't be re-tagged still counts under its whole muscle ("not split yet").
- Per-part targets are the coach's judgment, not research numbers, so they're shown as "suggested".
