import {
  addDays,
  ApiError,
  localDate,
  type Exercise,
  type Message,
  type Report,
  type SetRow,
  type Channel,
} from "./api";
// Fixture photos from yuhonas/free-exercise-db (public domain).
const photos = import.meta.glob("./fixtures/*.jpg", {
  eager: true,
  import: "default",
}) as Record<string, string>;
const date = localDate();
const list: Exercise[] = [
  ["Bench press", "לחיצת חזה", "mid chest,front delts,triceps lateral head,triceps medial head"],
  ["Lat pulldown", "פולי עליון", "lats,biceps long head,brachialis,middle back"],
  ["Back squat", "סקוואט", "quadriceps,glutes,lower back"],
  ["Deadlift", "דדליפט", "hamstrings,glutes,lower back,traps"],
  ["Shoulder press", "לחיצת כתפיים", "front delts,side delts,triceps lateral head"],
  ["Pull-up", "מתח", "lats,biceps short head,forearms"],
  ["Plank", "פלאנק", "abs,obliques"],
].map(([name_en, name_he, m], i) => ({
  id: i + 1,
  name_en,
  name_he,
  muscles: m.split(","),
  aliases: i ? [] : ["בנץ'", "bench"],
  kind: i === 6 ? "timed" : i === 5 ? "bodyweight" : "weight",
  image_source: i === 6 ? "none" : "library",
  image_path: photos["./fixtures/" + (i + 1) + ".jpg"] || null,
  image_frames: i === 0 ? [photos["./fixtures/1.jpg"], photos["./fixtures/2.jpg"]].filter(Boolean) as string[] : [],
}));
// Coach pictures (fixture photos). "Lateral raise" has none on purpose: it shows as a name only.
const pic = (...n: number[]) => ({
  image_path: photos["./fixtures/" + n[0] + ".jpg"] || null,
  image_frames: n.length > 1 ? n.map((i) => photos["./fixtures/" + i + ".jpg"]).filter(Boolean) : [],
  image_source: "library" as const,
});
const pictures = {
  "Bench press": pic(1, 2),
  "Lat pulldown": pic(2),
  "Shoulder press": pic(5),
  "Back squat": pic(3),
};
const report: Report = {
  today: {
    train: true,
    title: "Upper body",
    why: "• You trained legs on Monday.\n• Bench was steady at 100 kg for two sessions: try a small increase today.",
    exercises: [
      { name: "Bench press", sets: 3, reps: "5", target_kg: 102.5 },
      { name: "Lat pulldown", sets: 3, reps: "10", target_kg: 55 },
      { name: "Shoulder press", sets: 3, reps: "8", target_kg: 20, part: "front delts" },
    ],
  },
  sources: [
    {
      id: 1,
      title: "ACSM · Progression models in resistance training",
      url: "https://pubmed.ncbi.nlm.nih.gov/19204579/",
    },
    {
      id: 2,
      title: "Weekly training volume and muscle growth",
      url: "https://pubmed.ncbi.nlm.nih.gov/27433992/",
    },
  ],
  fixes: [
    {
      title: "Keep the last rep controlled",
      detail: "If the last set feels heavy, stay at 100 kg for now.",
      source_ids: [1],
      exercises: ["Bench press"],
    },
    {
      title: "Add side delt work",
      detail: "• 3 sets of lateral raises after the shoulder press, 12–15 reps.",
      source_ids: [],
      exercises: ["Lateral raise", "Shoulder press"],
    },
  ],
  pictures,
  progress: ["Your squat is up 5 kg this month."],
  nutrition: {
    notes: ["Protein has been 10-20 g short on training days.", "Sodium ran high two days this week."],
    eat_today: ["Greek yogurt + whey after training (~45 g protein)", "Salmon at dinner for omega-3 and vitamin D"],
  },
  research_notes: [],
};
let uid = 1,
  onboarded = !location.search.includes("onboarding"),
  sets: SetRow[] = [];
const messages: Message[] = [],
  weights = [100, 55, 120, 140, 20, 0, 0];
function add(
  e: Exercise,
  d: string,
  kg: number,
  n = 3,
  reps = 5,
  message_id = 0,
) {
  const rows = Array.from({ length: n }, (_, i) => ({
    id: uid++,
    exercise_id: e.id,
    session_id: Date.parse(d),
    position: i + 1,
    weight_kg: kg,
    reps,
    duration_s: e.kind === "timed" ? reps : null,
    added_weight_kg: null,
    message_id,
    date: d,
    created_at: d + "T10:00:00Z",
  }));
  sets.push(...rows);
  return rows;
}
list.forEach((e, i) => {
  [35, 28, 21, 14, 7, 4, 2, 0].forEach((offset, j) => {
    if ((offset === 0 && i > 1) || (offset === 2 && i < 2)) return;
    add(
      e,
      addDays(date, -offset),
      Math.max(0, weights[i] - [10, 7.5, 5, 7.5, 5, 2.5, 0, 0][j]),
      3,
      [5, 10, 6, 5, 8, 10, 60][i],
    );
  });
});
const prs = [
  { exercise_id: 1, name_en: "Bench press", image_path: null, reps: 5, weight_kg: 100, e1rm: 116.7, date },
  { exercise_id: 3, name_en: "Back squat", image_path: null, reps: 6, weight_kg: 120, e1rm: 144, date: addDays(date, -2) },
];
const analysis = {
  summary:
    "• Solid base: chest and arms carry good size.\n• Width through the back and side delts lags behind the chest.\n• Lower abs not yet visible: a slow lean phase would show them.",
  strong: ["Chest thickness and upper chest", "Arms: biceps peak and triceps size", "Quads, front view"],
  weak_points: ["Side delts: shoulders look narrow next to the chest", "Lats: little V-taper from the back", "Calves lag behind the thighs"],
  suggestions: [
    "Add 6–8 sets of lateral raises a week, 12–20 reps",
    "Two lat-focused pulls per session (pull-ups, single-arm rows)",
    "Calves 3× a week, slow negatives",
  ],
  compared_to_previous: null as string | null,
};
const shot = (n: number) => photos["./fixtures/" + n + ".jpg"];
const physique: {
  id: number;
  date: string;
  note: string | null;
  photos: string[];
  status: "pending" | "done" | "failed";
  analysis: typeof analysis | null;
  created_at: string;
}[] = location.search.includes("nophysique")
  ? []
  : [
      ...(location.search.includes("physique=pending")
        ? [{ id: 903, date, note: "front + side, morning", photos: [shot(4), shot(6)], status: "pending" as const, analysis: null, created_at: date + "T06:00:00Z" }]
        : []),
      {
        id: 902,
        date: addDays(date, -3),
        note: "front + side + back, morning, fasted",
        photos: [shot(1), shot(3), shot(5)],
        status: "done",
        analysis: {
          ...analysis,
          compared_to_previous:
            "• Upper chest fuller than two weeks ago.\n• Side delts unchanged: keep the extra lateral raise volume.",
        },
        created_at: addDays(date, -3) + "T06:10:00Z",
      },
      {
        id: 901,
        date: addDays(date, -17),
        note: "front + side",
        photos: [shot(2), shot(4)],
        status: "failed",
        analysis: null,
        created_at: addDays(date, -17) + "T06:10:00Z",
      },
      {
        id: 900,
        date: addDays(date, -31),
        note: "front + side + back",
        photos: [shot(6), shot(3), shot(1)],
        status: "done",
        analysis,
        created_at: addDays(date, -31) + "T06:10:00Z",
      },
    ];
const profile = {
  goal: "hypertrophy",
  days_per_week: 4,
  session_minutes: 60,
  injuries: "none",
  equipment: "full commercial gym",
  working_weights: [
    { exercise: "Bench press", weight_kg: 100, reps: 5 },
    { exercise: "Back squat", weight_kg: 120, reps: 6 },
  ],
  height_cm: 183,
  bodyweight_kg: 83,
  target_bodyweight_kg: 90,
  goal_details:
    "Very muscular and very defined: build size and visible definition, reach 90 kg lean without gaining fat",
  diet: "About 160 g protein a day, carbs around training",
  start_bodyweight_kg: 81.2,
  experience: "8 years, advanced",
};
// Weigh-ins: oldest first.
// ---------- Food ----------
type Item = {
  id: number;
  name: string;
  amount: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  micros: Record<string, number>;
};
type Meal = {
  id: number;
  date: string;
  meal: "breakfast" | "lunch" | "dinner" | "snack" | "pre-workout" | "post-workout" | null;
  note: string | null;
  photo_path: string | null;
  created_at: string;
  message_id?: number;
  items: Item[];
};
const MICRO_KEYS = ["saturated_fat_g", "sugar_g", "sodium_mg", "potassium_mg", "calcium_mg", "magnesium_mg", "iron_mg", "zinc_mg", "vitamin_c_mg", "vitamin_d_ug", "vitamin_b12_ug", "omega3_g"];
// A drawn plate stands in for a real food photo in the demo.
const platePhoto =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><rect width="120" height="90" fill="#3a2a1e"/><circle cx="60" cy="45" r="36" fill="#f4f1ea"/><circle cx="60" cy="45" r="28" fill="#e8e2d6"/><ellipse cx="50" cy="40" rx="14" ry="9" fill="#d9a05b"/><ellipse cx="70" cy="52" rx="12" ry="8" fill="#f7f3e8" stroke="#ddd"/><circle cx="68" cy="34" r="6" fill="#5aa44a"/><circle cx="76" cy="38" r="5" fill="#6dbb55"/></svg>',
  );
const foodItem = (name: string, amount: string, kcal: number, p: number, c: number, f: number, fiber: number, micros: Record<string, number>): Item => ({
  id: 0, name, amount, kcal, protein_g: p, carbs_g: c, fat_g: f, fiber_g: fiber, micros,
});
const menu = {
  eggs: () => foodItem("Eggs", "3 large", 215, 19, 1, 15, 0, { saturated_fat_g: 4.8, sodium_mg: 210, vitamin_d_ug: 3, vitamin_b12_ug: 1.4, iron_mg: 2.6, zinc_mg: 2 }),
  oats: () => foodItem("Oats with banana", "80 g oats + 1 banana", 410, 13, 72, 7, 9, { sugar_g: 15, potassium_mg: 780, magnesium_mg: 140, iron_mg: 3.4, zinc_mg: 2.5, vitamin_c_mg: 10 }),
  coffee: () => foodItem("Coffee with milk", "1 cup", 45, 2, 4, 2, 0, { calcium_mg: 90, sugar_g: 4 }),
  chicken: () => foodItem("Chicken breast", "200 g", 330, 62, 0, 7, 0, { sodium_mg: 950, potassium_mg: 640, zinc_mg: 2, vitamin_b12_ug: 0.6, saturated_fat_g: 2 }),
  rice: () => foodItem("White rice", "250 g cooked", 325, 6, 70, 1, 1, { sodium_mg: 5, magnesium_mg: 30, iron_mg: 0.5 }),
  salad: () => foodItem("Israeli salad with tahini", "1 bowl", 260, 6, 14, 20, 5, { sodium_mg: 700, potassium_mg: 520, vitamin_c_mg: 45, calcium_mg: 130, magnesium_mg: 70, saturated_fat_g: 3 }),
  yogurt: () => foodItem("Greek yogurt", "200 g", 190, 20, 8, 9, 0, { calcium_mg: 220, sugar_g: 7, vitamin_b12_ug: 1, saturated_fat_g: 5.5 }),
  whey: () => foodItem("Whey shake", "1 scoop in water", 120, 24, 3, 1.5, 0, { calcium_mg: 120, sodium_mg: 90 }),
  hummus: () => foodItem("Hummus with pita", "1 plate", 520, 17, 58, 24, 9, { sodium_mg: 980, iron_mg: 4, magnesium_mg: 90, saturated_fat_g: 3.4 }),
  salmon: () => foodItem("Salmon", "180 g", 370, 40, 0, 23, 0, { omega3_g: 3.6, vitamin_d_ug: 14, vitamin_b12_ug: 5, potassium_mg: 700, sodium_mg: 110 }),
};
let foodId = 5000;
const meals: Meal[] = [];
function addMeal(d: string, meal: Meal["meal"], hour: number, items: Item[], extra: Partial<Meal> = {}) {
  const m: Meal = {
    id: foodId++, date: d, meal, note: null, photo_path: null,
    created_at: d + "T" + String(hour - 2).padStart(2, "0") + ":15:00Z",
    items: items.map((it) => ({ ...it, id: foodId++ })),
    ...extra,
  };
  meals.push(m);
  return m;
}
if (!location.search.includes("nofood")) {
  addMeal(date, "breakfast", 8, [menu.eggs(), menu.oats(), menu.coffee()]);
  addMeal(date, "lunch", 13, [menu.chicken(), menu.rice(), menu.salad()], { photo_path: platePhoto, note: "from the photo" });
  addMeal(date, "post-workout", 18, [menu.yogurt(), menu.whey()]);
}
for (let back = 1; back <= 13; back++) {
  const d = addDays(date, -back);
  if (back === 5) continue; // a day with nothing logged
  addMeal(d, "breakfast", 8, [menu.eggs(), menu.oats()]);
  addMeal(d, "lunch", 13, back % 2 ? [menu.hummus(), menu.salad()] : [menu.chicken(), menu.rice()]);
  addMeal(d, "dinner", 20, back % 3 ? [menu.salmon(), menu.rice()] : [menu.yogurt(), menu.whey(), menu.oats()]);
}
const sumFood = (items: Item[]) => {
  const t = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, micros: {} as Record<string, number> };
  for (const it of items) {
    t.kcal += it.kcal;
    t.protein_g += it.protein_g;
    t.carbs_g += it.carbs_g;
    t.fat_g += it.fat_g;
    t.fiber_g += it.fiber_g;
    for (const [k, v] of Object.entries(it.micros)) t.micros[k] = (t.micros[k] || 0) + v;
  }
  return t;
};
function foodTargets() {
  const bw = profile.bodyweight_kg || 80,
    kcal = Math.round(bw * 33 + 250),
    protein = Math.round(bw * 1.8),
    fat = Math.round(bw);
  return {
    kcal, protein_g: protein, fat_g: fat, carbs_g: Math.round((kcal - protein * 4 - fat * 9) / 4), fiber_g: 38,
    micros: { saturated_fat_g: Math.round((kcal * 0.1) / 9), sugar_g: 36, sodium_mg: 2300, potassium_mg: 3400, calcium_mg: 1000, magnesium_mg: 420, iron_mg: 8, zinc_mg: 11, vitamin_c_mg: 90, vitamin_d_ug: 15, vitamin_b12_ug: 2.4, omega3_g: 1.6 } as Record<string, number>,
    limits: ["saturated_fat_g", "sugar_g", "sodium_mg"],
    source: "default" as const,
  };
}
function foodDay(d: string) {
  const list = meals.filter((m) => m.date === d).map((m) => ({ ...m, items: m.items.map((i) => ({ ...i })), totals: sumFood(m.items) }));
  const totals = sumFood(list.flatMap((m) => m.items)),
    targets = foodTargets(),
    short: string[] = [],
    over: string[] = [];
  for (const k of ["kcal", "protein_g", "fiber_g"] as const) if (totals[k] < targets[k] * 0.8) short.push(k);
  for (const k of MICRO_KEYS) {
    const got = totals.micros[k] || 0;
    if (targets.limits.includes(k)) {
      if (got > targets.micros[k]) over.push(k);
    } else if (got < targets.micros[k] * 0.8) short.push(k);
  }
  return { date: d, meals: list, totals, targets, short, over };
}
let lastLog: "sets" | "food" = "sets";
const weighIns = [81.2, 81.6, 81.4, 82.0, 82.3, 82.1, 82.6, 83.0].map((kg, i, all) => ({
  date: addDays(date, -5 * (all.length - 1 - i)),
  kg,
}));
// A month of one-chat history (more than one page of 50), so scrolling up loads older messages.
if (!location.search.includes("nochat")) {
  const seed: Omit<Message, "id">[] = [];
  const at = (d: string, h: number) => d + "T" + String(h).padStart(2, "0") + ":00:00Z";
  const say = (d: string, h: number, role: "user" | "assistant", text: string, log = false) =>
    seed.push({
      channel: "log",
      role,
      text,
      status: "done",
      for_date: d,
      created_at: at(d, h),
      parsed: log ? { kind: "log", date_offset_days: 0, entries: [{ exercise: "", said_as: "", kind: "weight", muscles: [], sets: [{}] }], reply: "" } : null,
    });
  for (const back of [35, 28, 21, 14, 7, 4, 2]) {
    const d = addDays(date, -back);
    say(d, 6, "user", "I weigh " + (81 + (35 - back) / 20).toFixed(1) + " kg today");
    say(d, 6, "assistant", "Updated ✓ Bodyweight " + (81 + (35 - back) / 20).toFixed(1) + " kg.");
    say(d, 16, "user", "bench 3x5 " + (100 - Math.round(back / 7) * 2.5) + " kg", true);
    say(d, 16, "assistant", "Saved ✓ Bench press 3×5 @ " + (100 - Math.round(back / 7) * 2.5) + " kg");
    say(d, 17, "user", "lat pulldown 3x10 55", true);
    say(d, 17, "assistant", "Saved ✓ Lat pulldown 3×10 @ 55 kg");
    say(d, 18, "user", "squat 3x6 " + (120 - Math.round(back / 7) * 2.5), true);
    say(d, 18, "assistant", "Saved ✓ Back squat 3×6 @ " + (120 - Math.round(back / 7) * 2.5) + " kg");
    say(d, 20, "user", "Should I add a set of lateral raises?");
    // Older answers: plain "• " lines with a source, which must render as a tidy list with no source chip.
    say(d, 20, "assistant", "• Yes: 3 sets of 15 after pressing, twice a week.\n• Your side delts are behind your chest.");
    seed[seed.length - 1].parsed = {
      sources: [{ id: 2, title: "ACSM · Progression models in resistance training", url: "https://pubmed.ncbi.nlm.nih.gov/19204579/" }],
    };
  }
  seed.sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const m of seed) messages.push({ ...m, id: uid++ });
}
const targets: Record<string, { min: number; max: number; basis: "evidence" | "practice"; source: "default" | "coach"; reps?: string; why?: string }> = {};
// Like the server's muscle vocabulary: split muscles and their parts.
const parts: Record<string, string[]> = {
  shoulders: ["front delts", "side delts", "rear delts"],
  chest: ["upper chest", "mid chest"],
  biceps: ["biceps long head", "biceps short head", "brachialis"],
  triceps: ["triceps long head", "triceps lateral head", "triceps medial head"],
  neck: ["neck flexors", "neck extensors", "neck lateral"],
  calves: ["gastrocnemius", "soleus"],
  abdominals: ["abs", "obliques"],
};
const wholeOf = (m: string) => Object.keys(parts).find((w) => parts[w].includes(m)) || m;
for (const m of ["chest", "lats", "middle back", "quadriceps", "hamstrings", "glutes", "shoulders", "biceps", "triceps", "calves"])
  targets[m] = { min: 10, max: 20, basis: "evidence", source: "default" };
for (const [m, min, max] of [["forearms", 4, 10], ["abdominals", 4, 12], ["adductors", 0, 8], ["abductors", 0, 8], ["traps", 0, 8], ["lower back", 0, 6], ["neck", 0, 6]] as const)
  targets[m] = { min, max, basis: "practice", source: "default" };
targets.shoulders = { min: 14, max: 22, basis: "evidence", source: "coach", why: "Side delts lag behind the chest: keep shoulders high in the range this block." };
targets["side delts"] = { min: 10, max: 16, reps: "12-20", basis: "practice", source: "coach", why: "Pressing hardly reaches them: raises twice a week." };
targets["rear delts"] = { min: 8, max: 12, reps: "15-20", basis: "practice", source: "coach", why: "Balance the pressing." };
targets.chest = { min: 8, max: 12, basis: "evidence", source: "coach", why: "Chest is a strong point: maintenance volume while shoulders and back catch up." };
let reviewReady = false;
const todayReview = {
  verdict: "great" as const,
  headline: "Bench moved up, pulldown volume held",
  went_well: [
    "Bench **3×5 at 100 kg**, every rep clean",
    "Lat pulldown held **3×10 at 55 kg** with shorter rests",
  ],
  // One row per exercise; "Lateral raise" has no picture (name only).
  next: [
    { exercise: "Bench press", plan: "1×5 · 102.5 kg, then 3×8-10 · 85 kg", why: "Bar speed held on set 3: ready for a heavier top set." },
    { exercise: "Lat pulldown", plan: "3×10-12 · 57.5 kg", why: "Add 2.5 kg and keep the pause at the bottom." },
    { exercise: "Shoulder press", plan: "3×8 · 22 kg" },
    { exercise: "Lateral raise", plan: "3×12-15 · 10 kg", why: "Side delts lag: start with light, strict sets." },
  ],
  adjust_next_time: ["Sleep **7+ hours** before upper days"],
  exercises: [
    { name: "Bench press", note: "Bar speed stayed good on set 3: ready for +2.5 kg." },
    { name: "Lat pulldown", note: "Keep 55 kg; add a pause at the bottom." },
  ],
  adjust_exercises: ["Bench press", "Lateral raise"],
  nutrition: ["Protein landed at **128 g**, about 20 g short: add a shake tonight.", "Sodium was high from the salad dressing and chicken."],
  pictures,
};
const reviewHistory = [
  { date, content: todayReview, created_at: date + "T19:00:00Z" },
  {
    date: addDays(date, -2),
    created_at: addDays(date, -2) + "T19:00:00Z",
    content: {
      verdict: "off" as const,
      headline: "Short session, squat felt heavy",
      went_well: ["Still got the main squat sets in"],
      adjust_next_time: ["Sleep before heavy legs", "Squat: repeat 120 kg before going up"],
      exercises: [{ name: "Back squat", note: "Last set slowed down a lot at 120 kg." }],
    },
  },
  {
    date: addDays(date, -4),
    created_at: addDays(date, -4) + "T19:00:00Z",
    content: {
      verdict: "solid" as const,
      headline: "Steady upper day",
      went_well: ["Bench and rows on plan"],
      adjust_next_time: [],
      exercises: [],
    },
  },
];
function week(d: string) {
  const rows = sets.filter((s) => s.date! >= d && s.date! < addDays(d, 7)),
    days = [...new Set(rows.map((s) => s.date))];
  const volumeByMuscle: Record<string, number> = {},
    setsByMuscle: Record<string, number> = {},
    setsByPart: Record<string, number> = {};
  let volume = 0;
  for (const s of rows) {
    const muscles = list[s.exercise_id - 1].muscles,
      kg = s.duration_s ? 0 : s.weight_kg! * s.reps!;
    volume += kg;
    // Like the server: the first muscle gets a full set, helpers half a set; a set counts once per whole muscle.
    const whole: Record<string, number> = {};
    muscles.forEach((m, i) => {
      const w = wholeOf(m);
      whole[w] = Math.max(whole[w] || 0, i ? 0.5 : 1);
      if (w !== m) setsByPart[m] = (setsByPart[m] || 0) + (i ? 0.5 : 1);
    });
    for (const [w, c] of Object.entries(whole)) {
      volumeByMuscle[w] = (volumeByMuscle[w] || 0) + kg;
      setsByMuscle[w] = (setsByMuscle[w] || 0) + c;
    }
  }
  return {
    weekStart: d,
    days,
    sessions: days.length,
    volumeByMuscle,
    setsByMuscle,
    setsByPart,
    volume,
    sets: rows.length,
  };
}
export function fixture(path: string, method: string, data: unknown): unknown {
  const id = Number(path.split("/")[1]),
    ex = list[id - 1];
  const { text, channel, clientId } = (data as { text: string; channel: Channel; clientId?: string }) || {};
  const rows = (e: Exercise) => sets.filter((s) => s.exercise_id === e.id);
  if (path === "auth/state") return { mode: "builtin", setupNeeded: false, signedIn: true, isOwner: true };
  if (path === "copy" && method === "GET")
    return {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      coachHour: 5,
      reviewHour: 21,
      model: "opus",
      locked: { timezone: false, coachHour: false, reviewHour: false, claudeToken: false },
      claude: { connected: true, source: "saved", savedAt: date },
      isOwner: true,
    };
  if (path.startsWith("copy") || path.startsWith("auth/")) return { ok: true };
  if (path === "today")
    return {
      date,
      onboarded,
      report,
      pending: messages.filter((m) => m.status === "pending").length,
      claudeReady: true,
      review:
        location.search.includes("rest") || (location.search.includes("noreview") && !reviewReady)
          ? null
          : todayReview,
      sessions: location.search.includes("rest")
        ? []
        : list
            .map((exercise) => ({
              exercise,
              sets: rows(exercise).filter((s) => s.date === date),
            }))
            .filter((g) => g.sets.length),
    };
  if (path === "exercises")
    return {
      exercises: list.map((e) => {
        const all = rows(e),
          best = Math.max(
            0,
            ...all.map((s) =>
              e.kind === "weight"
                ? Math.round(s.weight_kg! * (1 + s.reps! / 30) * 10) / 10
                : 0,
            ),
          );
        return {
          ...e,
          last_best: { reps: all.at(-1)?.reps, weightKg: all.at(-1)?.weight_kg },
          last_date: all.at(-1)?.date ?? null,
          best_e1rm: best,
          sessions: new Set(all.map((s) => s.date)).size,
        };
      }),
    };
  if (path.startsWith("exercises/")) {
    if (method === "PATCH") Object.assign(ex, data);
    const all = rows(ex);
    return {
      exercise: ex,
      sets: all,
      series: [...new Set(all.map((s) => s.date))].map((date) => {
        const batch = all.filter((s) => s.date === date),
          best = batch.reduce((a, b) => (a.weight_kg! > b.weight_kg! ? a : b)),
          kg = best.weight_kg!;
        return {
          date,
          bestSet: { reps: best.reps, weightKg: kg },
          e1rm: Math.round(kg * (1 + best.reps! / 30) * 10) / 10,
          volume: batch.reduce((n, s) => n + s.weight_kg! * s.reps!, 0),
        };
      }),
    };
  }
  if (path.startsWith("progress")) {
    const start = path.split("=")[1];
    return { thisWeek: week(start), lastWeek: week(addDays(start, -7)), prs, targets, parts };
  }
  if (path === "physique" && method === "POST" && data instanceof FormData) {
    const entry = {
      id: uid++,
      date,
      note: (data.get("note") as string) || null,
      photos: data.getAll("photo").map((f) => URL.createObjectURL(f as Blob)),
      status: "pending" as const,
      analysis: null,
      created_at: new Date().toISOString(),
    };
    physique.unshift(entry);
    // The mock "analysis" finishes about 8 s later, so the polling and the Analysing state can be seen.
    setTimeout(() => {
      Object.assign(entry, { status: "done", analysis: { ...analysis, compared_to_previous: "• Shoulders look a little fuller than last time.\n• Waist about the same." } });
    }, 8000);
    return { entry };
  }
  if (path === "physique") return { entries: physique.map((e) => ({ ...e })) };
  if (path === "coach/reviews")
    return { reviews: location.search.includes("rest") ? reviewHistory.slice(1) : reviewHistory };
  if (path === "coach/review" && method === "POST") {
    // The mock review lands after about 6 s, so "Reviewing…" can be seen.
    setTimeout(() => {
      reviewReady = true;
    }, 6000);
    return { started: true, date };
  }
  if (path === "memory")
    return {
      notes: [
        { id: 1, kind: "preference", text: "Prefers cables over machines for chest isolation", evidence: null, source: "chat", created_at: "2026-12-10 10:00:00", updated_at: "2026-12-10 10:00:00" },
        { id: 2, kind: "schedule", text: "Usually trains 4 days; Thursdays only ~45 minutes", evidence: null, source: "week", created_at: "2026-12-13 05:00:00", updated_at: "2026-12-13 05:00:00" },
        { id: 3, kind: "response", text: "Triceps grow best on 10-15 rep sets; bench responds to 3x8-10 back-offs", evidence: "3 weeks of logs", source: "week", created_at: "2026-12-13 05:00:00", updated_at: "2026-12-13 05:00:00" },
      ],
    };
  if (path.startsWith("memory/")) return { ok: true };
  if (path === "coach/sources")
    return {
      sources: [
        { title: "Weekly training volume and muscle growth", url: "https://pubmed.ncbi.nlm.nih.gov/27433992/", first_cited: date, times_cited: 3 },
        { title: "ACSM · Progression models in resistance training", url: "https://pubmed.ncbi.nlm.nih.gov/19204579/", first_cited: addDays(date, -9), times_cited: 5 },
        { title: "Protein intake and resistance training adaptations", url: "https://pubmed.ncbi.nlm.nih.gov/28698222/", first_cited: addDays(date, -20), times_cited: 1 },
      ],
    };
  if (path.startsWith("coach/reports"))
    return {
      history: [
        {
          date,
          kind: "review",
          created_at: date + "T18:10:00Z",
          content: { ...todayReview, verdict: "solid", headline: "Good bench, pulldown unchanged" },
        },
        {
          date,
          kind: "daily",
          created_at: date + "T04:10:00Z",
          content: {
            ...report,
            today: { ...report.today, title: "Upper body (first draft)" },
          },
        },
      ],
      reports: [
        { date, kind: "daily", created_at: date + "T06:30:00Z", content: report },
        {
          date: addDays(date, -1),
          kind: "daily",
          content: {
            ...report,
            today: { train: false, title: "Rest and recover", why: "• Two hard days in a row.\n• Sleep and protein matter more today than another session.", exercises: [] },
            fixes: [],
            on_track: true,
            on_track_note: "Nothing to change. Your weekly volume and recovery are where they should be.",
          },
        },
        {
          date: addDays(date, -3),
          kind: "weekly",
          content: {
            ...report,
            weekly: {
              summary: "Three sessions last week.",
              volume_notes: ["Chest volume was steady."],
              lift_trends: ["Bench press rose by 2.5 kg."],
            },
          },
        },
      ],
    };
  if (path.startsWith("messages?")) {
    // channel=all is the whole conversation; 50 per page, oldest first, before=<id> for older pages.
    const before = Number(new URLSearchParams(path.split("?")[1]).get("before")) || Infinity;
    const all = path.includes("channel=all")
      ? messages
      : messages.filter((m) => path.includes(m.channel));
    return { messages: all.filter((m) => m.id < before).slice(-50).map((m) => ({ ...m })) };
  }
  if (path === "messages/photos" && data instanceof FormData) {
    // The AI decides what the photos show (here: from the note). It takes a few seconds (10-60 s for real).
    const note = String(data.get("text") || ""),
      lower = note.toLowerCase(),
      urls = data.getAll("photo").map((f) => URL.createObjectURL(f as Blob));
    // Like the server: the message is saved at once, the answer comes later.
    const message: Message = {
      id: uid++,
      channel: "log",
      role: "user",
      text: note,
      status: "done",
      created_at: new Date().toISOString(),
      for_date: date,
      client_id: String(data.get("clientId") || "") || null,
      parsed: { photos: urls },
    };
    messages.push(message);
    return new Promise((resolve, reject) =>
      setTimeout(() => {
        if (lower.includes("fail"))
          return reject(new ApiError("Couldn't look at the photos right now. They're saved; try again in a bit."));
        const say = (reply: string) => {
          messages.push({ ...message, id: uid++, client_id: null, role: "assistant", text: reply, parsed: null });
          return reply;
        };
        if (/machine|equipment/.test(lower)) {
          list[0].image_path = urls[0];
          list[0].image_frames = [];
          list[0].image_source = "photo";
          return resolve({
            result: { type: "machine", reply: say("That's a **flat bench press** station. Saved the photo as its picture."), exerciseId: 1 },
          });
        }
        if (/physique|front|pose|check-in/.test(lower)) {
          const entry = { id: uid++, date, note: note || null, photos: urls, status: "pending" as const, analysis: null, created_at: new Date().toISOString() };
          physique.unshift(entry);
          setTimeout(() => Object.assign(entry, { status: "done", analysis }), 8000);
          return resolve({
            result: { type: "physique", reply: say("Saved as a **physique check-in**. The analysis is ready in about a minute (Progress › Physique)."), entryId: entry.id },
          });
        }
        if (/vitamin|supplement|pill|capsule|omega/.test(lower)) {
          const m = addMeal(date, "snack", new Date().getUTCHours() + 2, [
            foodItem("Multivitamin", "1 tablet", 5, 0, 1, 0, 0, { vitamin_d_ug: 25, vitamin_b12_ug: 6, zinc_mg: 11, iron_mg: 8, magnesium_mg: 100, vitamin_c_mg: 80 }),
          ], { photo_path: urls[0], note: note || null, message_id: message.id });
          lastLog = "food";
          return resolve({
            result: { type: "food", reply: say("Logged a **multivitamin**: vitamin D, B12, zinc and iron now cover today's targets."), mealId: m.id, date },
          });
        }
        if (/selfie|random|dog/.test(lower))
          return resolve({ result: { type: "other", reply: say("Nice photo, but it isn't food, a machine or a physique shot, so nothing was logged.") } });
        const m = addMeal(date, "dinner", new Date().getUTCHours() + 2, [menu.salmon(), menu.rice(), menu.salad()], {
          photo_path: urls[0],
          note: note || null,
          message_id: message.id,
        });
        lastLog = "food";
        resolve({
          result: { type: "food", reply: say("Logged **dinner**: salmon, rice and salad, about **955 kcal** and **52 g protein**."), mealId: m.id, date },
        });
      }, 3000),
    );
  }
  if (path === "messages") {
    // One chat: with no channel the "server" decides what the message is.
    const message: Message = {
      id: uid++,
      text,
      channel: channel || "log",
      role: "user",
      status: "done",
      created_at: new Date().toISOString(),
      for_date: date,
      client_id: clientId ?? null,
    };
    messages.push(message);
    const answer = (reply: string) => {
      messages.push({ ...message, id: uid++, client_id: null, role: "assistant", text: reply });
      return reply;
    };
    if (text === "pending") {
      message.status = "pending";
      return { message, result: { type: "pending" } };
    }
    const lower = text.toLowerCase(),
      kg = Number(text.match(/(\d+(?:\.\d+)?)\s*(?:kg|kilo)/i)?.[1]);
    if (/weigh|bodyweight|target|goal/.test(lower) && kg) {
      if (/target|goal/.test(lower)) profile.target_bodyweight_kg = kg;
      else {
        profile.bodyweight_kg = kg;
        weighIns.splice(0, weighIns.length, ...weighIns.filter((w) => w.date !== date), { date, kg });
      }
      const reply = answer(
        /target|goal/.test(lower)
          ? "Updated ✓ Target weight " + kg + " kg."
          : "Updated ✓ Bodyweight " + kg + " kg today.",
      );
      return { message, result: { type: "profile", reply, profile } };
    }
    if (/\b(ate|had|eaten|breakfast|lunch|dinner|snack|eggs?|chicken|rice|salmon|yogurt|shake)\b/i.test(lower) && !text.includes("?")) {
      const kind = /breakfast/.test(lower) ? "breakfast" : /lunch/.test(lower) ? "lunch" : /dinner/.test(lower) ? "dinner" : "snack";
      const items = [
        /egg/.test(lower) && menu.eggs(),
        /chicken/.test(lower) && menu.chicken(),
        /rice/.test(lower) && menu.rice(),
        /salmon/.test(lower) && menu.salmon(),
        /yogurt/.test(lower) && menu.yogurt(),
        /shake|whey/.test(lower) && menu.whey(),
      ].filter(Boolean) as Item[];
      const m = addMeal(date, kind, new Date().getUTCHours() + 2, items.length ? items : [menu.hummus()], { message_id: message.id });
      lastLog = "food";
      const t = sumFood(m.items);
      const reply = answer("Saved ✓ " + kind + ": " + Math.round(t.kcal) + " kcal, " + Math.round(t.protein_g) + " g protein.");
      return { message, result: { type: "food", reply, date, mealId: m.id } };
    }
    const added = text.match(/^(?:add|new) exercise[:\s]+(.+)$/i)?.[1];
    if (added) {
      const exercise: Exercise = {
        id: list.length + 1,
        name_en: added.trim().replace(/^./, (c) => c.toUpperCase()),
        aliases: [],
        muscles: ["other"],
        kind: "weight",
        image_source: "none",
        image_path: null,
      };
      list.push(exercise);
      const reply = answer("Added " + exercise.name_en + " ✓");
      return { message, result: { type: "exercise", reply, exercise } };
    }
    const exercise = list.find((e) =>
      [e.name_en, e.name_he, ...e.aliases].some(
        (n) => n && lower.includes(n.toLowerCase()),
      ),
    );
    if (channel === "coach" || text.includes("?")) {
      // A Markdown answer: heading, bold numbers, nested list, numbered list, code, and [[Exercise]] chips
      // ("Lateral raise" has no picture, so it shows as the name only).
      // Like the server: the question is already saved while the coach still writes the answer.
      return new Promise((resolve) =>
        setTimeout(() => {
          const reply = answer(
            "### Shoulders: what to add\n" +
              "Your side delts lag behind your chest, so add **6–8 sets** a week:\n" +
              "- [[Lateral raise]]: 3 × 12–15 after pressing\n" +
              "- [[Shoulder press]] stays at **20 kg** for 3 × 8\n" +
              "  - add a set once every rep is clean\n" +
              "\n" +
              "#### Order\n" +
              "1. [[Bench press]] first, while you're fresh\n" +
              "2. Finish with raises, *slow* on the way down\n" +
              "\n" +
              "Keep `RIR 1–2` on the last set.",
          );
          messages[messages.length - 1].parsed = {
            format: "markdown",
            show_sources: false,
            sources: [{ id: 1, title: "Weekly training volume and muscle growth", url: "https://pubmed.ncbi.nlm.nih.gov/27433992/" }],
            exercises: ["Lateral raise", "Shoulder press", "Bench press"],
            pictures,
          };
          resolve({ message, result: { type: "answer", reply, sources: [] } });
        }, 3000),
      );
    }
    if (!exercise) {
      const reply = answer("Which exercise did you do?");
      return { message, result: { type: "clarify", reply } };
    }
    const numbers = text.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
    const [n, r, w] =
      numbers[0] > 20 ? [numbers[1], numbers[2], numbers[0]] : numbers;
    const rows = add(
      exercise,
      date,
      w ?? weights[exercise.id - 1],
      Math.min(n || 3, 50),
      r || 5,
      message.id,
    );
    message.parsed = { kind: "log", date_offset_days: 0, entries: [], reply: "" };
    const reply = answer(
      "Saved ✓ " + exercise.name_en + " " + rows.length + "×" + rows[0].reps + " @ " + rows[0].weight_kg + " kg",
    );
    return {
      message,
      result: {
        type: "logged",
        date,
        reply,
        added: [{ exercise, sets: rows }],
        prs:
          (w || 0) > weights[exercise.id - 1]
            ? [{ exerciseId: exercise.id, kind: "weight", value: w }]
            : [],
        newExerciseIds: [],
      },
    };
  }
  if (path.startsWith("food?")) return foodDay(new URLSearchParams(path.split("?")[1]).get("date") || date);
  if (path.startsWith("food/days")) {
    const q = new URLSearchParams(path.split("?")[1] || "");
    const to = q.get("to") || date,
      from = q.get("from") || addDays(to, -13);
    const days = [...new Set(meals.map((m) => m.date))]
      .filter((d) => d >= from && d <= to)
      .sort()
      .map((d) => ({ date: d, totals: foodDay(d).totals }));
    return { days, targets: foodTargets() };
  }
  if (path === "food/photo" && data instanceof FormData) {
    // The estimate takes a few seconds here (20-60 s for real), so "Estimating…" can be seen.
    const note = (data.get("note") as string) || null;
    return new Promise((resolve) =>
      setTimeout(() => {
        const m = addMeal(date, "dinner", new Date().getUTCHours() + 2, [menu.salmon(), menu.rice(), menu.salad()], {
          photo_path: URL.createObjectURL(data.get("photo") as Blob),
          note,
        });
        lastLog = "food";
        resolve({
          mealId: m.id,
          photo: m.photo_path,
          reply: "Saved ✓ dinner from your photo: salmon, rice and salad, about 955 kcal and 52 g protein.",
          items: m.items,
          day: foodDay(date),
        });
      }, 4000),
    );
  }
  if (path.startsWith("food/items/")) {
    const itemId = Number(path.split("/")[2]);
    const meal = meals.find((m) => m.items.some((i) => i.id === itemId));
    if (meal) {
      if (method === "DELETE") {
        meal.items = meal.items.filter((i) => i.id !== itemId);
        if (!meal.items.length) meals.splice(meals.indexOf(meal), 1);
      } else Object.assign(meal.items.find((i) => i.id === itemId)!, data);
    }
    return { ok: true };
  }
  if (path === "bodyweight") {
    if (method === "POST") {
      const kg = (data as { kg: number }).kg;
      weighIns.splice(0, weighIns.length, ...weighIns.filter((w) => w.date !== date), { date, kg });
      profile.bodyweight_kg = kg;
      return { entries: weighIns, profile };
    }
    return { entries: weighIns.map((w) => ({ ...w })) };
  }
  if (path === "undo" && lastLog === "food") {
    const last = [...meals].reverse().find((m) => m.message_id);
    lastLog = "sets";
    if (last) {
      meals.splice(meals.indexOf(last), 1);
      return { undone: true };
    }
  }
  if (path === "undo") {
    const last = sets.at(-1)?.message_id;
    if (!last) return { undone: false, reason: "Nothing to undo today" };
    sets = sets.filter((s) => s.message_id !== last);
    messages.find((m) => m.id === last)!.status = "undone";
    return { undone: true };
  }
  if (path.startsWith("sets/")) {
    if (method === "DELETE") sets = sets.filter((s) => s.id !== id);
    else
      Object.assign(
        sets.find((s) => s.id === id)!,
        data,
      );
    return {};
  }
  if (path === "photos" && data instanceof FormData) {
    const exercise = list[Number(data.get("exerciseId") || 1) - 1];
    exercise.image_path = URL.createObjectURL(data.get("photo") as Blob);
    exercise.image_source = "photo";
    return {
      exercise,
      description: data.get("exerciseId")
        ? "Photo saved for " + exercise.name_en
        : "Identified: " + exercise.name_en,
    };
  }
  if (path === "profile") {
    if (method === "PUT") Object.assign(profile, data);
    return { profile: { ...profile } };
  }
  if (path === "onboarding") {
    onboarded = true;
    return { done: true, reply: "Your plan is ready." };
  }
  return {};
}
