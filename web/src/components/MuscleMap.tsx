import { BACK, FRONT, type Region } from "../bodymap";

/** Which body-map regions (front/back) show each muscle name the app uses. */
const REGIONS: Record<string, { front?: string[]; back?: string[] }> = {
  chest: { front: ["chest"] },
  lats: { back: ["upper-back"] },
  "middle back": { back: ["upper-back", "trapezius"] },
  quadriceps: { front: ["quadriceps"] },
  hamstrings: { back: ["hamstring"] },
  glutes: { back: ["gluteal"] },
  shoulders: { front: ["front-deltoids"], back: ["back-deltoids"] },
  biceps: { front: ["biceps"] },
  triceps: { back: ["triceps"], front: ["triceps"] },
  calves: { back: ["calves", "left-soleus", "right-soleus"], front: ["calves"] },
  forearms: { front: ["forearm"], back: ["forearm"] },
  abdominals: { front: ["abs", "obliques"] },
  adductors: { back: ["adductor"] },
  abductors: { front: ["abductors"] },
  traps: { back: ["trapezius"] },
  "lower back": { back: ["lower-back"] },
  neck: { front: ["neck"] },
  // Parts of split muscles: the closest region of the outline (it has no shapes for single heads).
  "front delts": { front: ["front-deltoids"] },
  "side delts": { front: ["front-deltoids"], back: ["back-deltoids"] },
  "rear delts": { back: ["back-deltoids"] },
  "upper chest": { front: ["chest"] },
  "mid chest": { front: ["chest"] },
  "biceps long head": { front: ["biceps"] },
  "biceps short head": { front: ["biceps"] },
  brachialis: { front: ["biceps"] },
  "triceps long head": { back: ["triceps"] },
  "triceps lateral head": { back: ["triceps"] },
  "triceps medial head": { back: ["triceps"] },
  "neck flexors": { front: ["neck"] },
  "neck lateral": { front: ["neck"] },
  "neck extensors": { back: ["trapezius"] },
  gastrocnemius: { back: ["calves"], front: ["calves"] },
  soleus: { back: ["left-soleus", "right-soleus"] },
  abs: { front: ["abs"] },
  obliques: { front: ["obliques"] },
};

function Body({ regions, lit, title }: { regions: Region[]; lit: string[]; title: string }) {
  return (
    <svg viewBox="0 0 100 200" className="body-map" role="img" aria-label={title}>
      {regions.map(([muscle, polygons]) =>
        polygons.map((points, i) => (
          <polygon key={muscle + i} points={points} className={lit.includes(muscle) ? "lit" : undefined} />
        )),
      )}
    </svg>
  );
}

/**
 * A small body silhouette with the muscle lit up, so it's clear where that muscle is. `both` shows front and back side
 * by side (for the detail view); otherwise the side where the muscle is most visible.
 */
export function MuscleMap({ muscle, both = false }: { muscle: string; both?: boolean }) {
  const r = REGIONS[muscle.toLowerCase()];
  if (!r) return null;
  const front = r.front ?? [],
    back = r.back ?? [];
  if (both)
    return (
      <span className="muscle-map both">
        <Body regions={FRONT} lit={front} title={muscle + ", front view"} />
        <Body regions={BACK} lit={back} title={muscle + ", back view"} />
      </span>
    );
  const useFront = front.length >= back.length;
  return (
    <span className="muscle-map">
      <Body regions={useFront ? FRONT : BACK} lit={useFront ? front : back} title={muscle + (useFront ? ", front view" : ", back view")} />
    </span>
  );
}
