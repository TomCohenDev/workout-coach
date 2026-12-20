/**
 * The muscle vocabulary. Big muscles whose parts need different exercises are split into parts; exercises are tagged
 * with part names for those, and whole-muscle totals are rolled up from the parts.
 */
export const SPLIT: Record<string, string[]> = {
  shoulders: ['front delts', 'side delts', 'rear delts'],
  chest: ['upper chest', 'mid chest'],
  biceps: ['biceps long head', 'biceps short head', 'brachialis'],
  triceps: ['triceps long head', 'triceps lateral head', 'triceps medial head'],
  neck: ['neck flexors', 'neck extensors', 'neck lateral'],
  calves: ['gastrocnemius', 'soleus'],
  abdominals: ['abs', 'obliques'],
};

export const UNSPLIT = ['lats', 'middle back', 'traps', 'lower back', 'quadriceps', 'hamstrings', 'glutes', 'forearms', 'adductors', 'abductors'];

/** part -> whole muscle */
export const PARTS: Record<string, string> = Object.fromEntries(Object.entries(SPLIT).flatMap(([whole, parts]) => parts.map((p) => [p, whole])));

/** Other spellings seen in logs and AI answers, mapped to the vocabulary. */
const ALIASES: Record<string, string> = {
  'front delt': 'front delts', 'front deltoid': 'front delts', 'front deltoids': 'front delts', 'anterior delts': 'front delts',
  'side delt': 'side delts', 'side deltoid': 'side delts', 'side deltoids': 'side delts', 'lateral delts': 'side delts', 'lateral deltoids': 'side delts',
  'rear delt': 'rear delts', 'rear deltoid': 'rear delts', 'rear deltoids': 'rear delts', 'posterior delts': 'rear delts',
  delts: 'shoulders', deltoids: 'shoulders', shoulder: 'shoulders',
  'upper pecs': 'upper chest', 'lower chest': 'mid chest', pecs: 'chest',
  bicep: 'biceps', tricep: 'triceps', calf: 'calves', abdominal: 'abdominals', core: 'abdominals', oblique: 'obliques',
  rhomboids: 'middle back', 'middle traps': 'middle back', 'middle trapezius': 'middle back', 'mid traps': 'middle back', 'upper back': 'middle back',
  'upper traps': 'traps', trapezius: 'traps', lat: 'lats', quads: 'quadriceps', quad: 'quadriceps', hamstring: 'hamstrings',
  glute: 'glutes', forearm: 'forearms', adductor: 'adductors', abductor: 'abductors',
};

/** The vocabulary name for a muscle written any common way ("Rear Deltoids" -> "rear delts"). */
export const canonicalMuscle = (name: string) => {
  const n = name.trim().toLowerCase().replace(/\s+/g, ' ');
  return ALIASES[n] ?? n;
};
export const isPart = (name: string) => canonicalMuscle(name) in PARTS;
export const wholeOf = (name: string) => PARTS[canonicalMuscle(name)] ?? canonicalMuscle(name);
/** A name the app knows: a part, a split muscle or an unsplit muscle. */
export const knownMuscle = (name: string) => {
  const n = canonicalMuscle(name);
  return n in PARTS || n in SPLIT || UNSPLIT.includes(n);
};
/** Key under which sets tagged with a split muscle's whole name show among its parts. */
export const notSplitKey = (whole: string) => `${whole} (not split yet)`;

/** One line for prompts: split muscles with their parts, then the unsplit ones. */
export function muscleVocabulary(): string {
  return [...Object.entries(SPLIT).map(([w, p]) => `${w}: ${p.join(', ')}`), `unsplit: ${UNSPLIT.join(', ')}`].join('; ');
}
