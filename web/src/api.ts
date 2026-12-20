export type Channel = "log" | "coach";
export type Kind = "weight" | "bodyweight" | "timed";
export type Exercise = {
  id: number;
  name_en: string;
  name_he?: string | null;
  aliases: string[];
  muscles: string[];
  equipment?: string | null;
  kind: Kind;
  image_path: string | null;
  image_frames?: string[];
  image_source: "none" | "library" | "generated" | "photo";
  last_best?: Series["bestSet"] | null;
  best_e1rm?: number;
  /** Heaviest load ever (also for sets logged without reps) and longest hold, for exercises without a 1RM. */
  top_kg?: number;
  best_seconds?: number;
  reps_missing?: boolean;
  last_date?: string | null;
  sessions?: number;
};
export type SetRow = {
  id: number;
  exercise_id: number;
  session_id: number;
  position: number;
  reps: number | null;
  weight_kg: number | null;
  added_weight_kg: number | null;
  duration_s: number | null;
  message_id: number | null;
  date?: string;
  created_at: string;
  rpe?: number | null;
};
export type Series = {
  date: string;
  bestSet: { reps: number; weightKg: number };
  /** Heaviest load that day (also without reps) and longest hold. */
  topKg?: number;
  bestSeconds?: number;
  e1rm: number;
  volume: number;
};
export type Detail = { exercise: Exercise; series: Series[]; sets: SetRow[] };
export type PR = {
  exerciseId: number;
  kind: "weight" | "e1rm";
  value: number;
  date?: string;
};
export type Week = {
  days: string[];
  sessions: number;
  sets: number;
  volumeByMuscle: Record<string, number>;
  /** Hard sets per muscle: 1 for the first-listed muscle of an exercise, 0.5 for each other muscle. */
  setsByMuscle?: Record<string, number>;
  /** Hard sets per part of a split muscle ("side delts"); "<muscle> (not split yet)" for old whole-muscle tags. */
  setsByPart?: Record<string, number>;
  /** Total kg lifted that week (sets × reps × kg). */
  volume?: number;
  weekStart?: string;
};
/** Weekly hard-set target for one muscle (fractional sets: direct = 1, indirect = 0.5). */
export type MuscleTarget = {
  min: number;
  max: number;
  /** evidence: research-backed band. practice: coaching convention only (small muscles). */
  basis: "evidence" | "practice";
  source: "default" | "coach";
  /** Rep range the coach suggests, e.g. "12-20". */
  reps?: string;
  why?: string;
};
export type Stats = {
  thisWeek: Week;
  lastWeek: Week;
  /** Keys are lowercase muscle names, the same as setsByMuscle. */
  targets?: Record<string, MuscleTarget>;
  /** Split muscles and their parts, in display order. */
  parts?: Record<string, string[]>;
  prs: {
    exercise_id: number;
    name_en: string;
    image_path: string | null;
    date: string;
    reps: number;
    weight_kg: number;
    e1rm: number;
  }[];
};
export type Profile = {
  goal: "strength" | "hypertrophy" | "general" | "mixed";
  days_per_week: number;
  session_minutes?: number;
  injuries: string;
  equipment: string;
  working_weights: { exercise: string; weight_kg: number; reps: number }[];
  notes?: string;
  height_cm?: number;
  bodyweight_kg?: number;
  target_bodyweight_kg?: number;
  /** The first known body weight: where the goal bar starts. */
  start_bodyweight_kg?: number;
  goal_details?: string;
  /** Eating habits the coach takes into account (protein per day, carbs…). */
  diet?: string;
  experience?: string;
};
export type Source = { id: number; title: string; url: string };
export type Report = {
  today: {
    train: boolean;
    title: string;
    why: string;
    exercises: {
      name: string;
      sets: number;
      reps: string;
      target_kg?: number;
      note?: string;
      /** The muscle part this exercise is mainly for, e.g. "side delts". */
      part?: string;
    }[];
  };
  fixes: {
    title: string;
    detail: string;
    source_ids: number[];
    /** Exercises the fix is about (keys of pictures). */
    exercises?: string[];
  }[];
  /** Pictures for every exercise the report names, keyed by the exact name used. */
  pictures?: Pictures;
  nutrition?: { notes: string[]; eat_today: string[] };
  /** Nothing to change: fixes is empty and the coach says so in a short note. */
  on_track?: boolean;
  on_track_note?: string;
  progress: string[];
  weekly?: { summary: string; volume_notes: string[]; lift_trends: string[] };
  program?: { split: string; block_weeks: number; weeks: unknown };
  sources: Source[];
  research_notes: { topic: string; summary: string; urls: string[] }[];
};
/** What the AI decided a photo message was. */
export type PhotoResult =
  | { type: "food"; reply: string; mealId: number; date: string }
  | { type: "machine"; reply: string; exerciseId: number }
  | { type: "physique"; reply: string; entryId: number }
  | { type: "other"; reply: string };
/** Food tracking. Micronutrient keys carry their unit in the name. */
export const MICROS = [
  "saturated_fat_g",
  "sugar_g",
  "sodium_mg",
  "potassium_mg",
  "calcium_mg",
  "magnesium_mg",
  "iron_mg",
  "zinc_mg",
  "vitamin_c_mg",
  "vitamin_d_ug",
  "vitamin_b12_ug",
  "omega3_g",
] as const;
export type Micro = (typeof MICROS)[number];
export type Totals = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  micros: Partial<Record<Micro, number>>;
};
export type Targets = Totals & {
  /** Ceilings, not goals (saturated fat, sugar, sodium). */
  limits: Micro[];
  source: "default" | "coach";
};
export type FoodItem = {
  id: number;
  name: string;
  name_he?: string | null;
  amount?: string | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g?: number;
  micros: Partial<Record<Micro, number>>;
  /** A drawn picture of the food (path under /media/), filled in a moment after logging. */
  picture?: string | null;
};
export type MealKind = "breakfast" | "lunch" | "dinner" | "snack" | "pre-workout" | "post-workout";
export type MealRow = {
  id: number;
  date: string;
  meal: MealKind | null;
  note: string | null;
  /** Under /media/. */
  photo_path: string | null;
  created_at: string;
  items: FoodItem[];
  totals: Totals;
};
export type FoodDay = {
  date: string;
  meals: MealRow[];
  totals: Totals;
  targets: Targets;
  /** Keys (kcal, protein_g, fiber_g or a micro) below 80% of target. */
  short: string[];
  /** Limit keys above their ceiling. */
  over: string[];
};
/** A picture of an exercise the coach names: first the user's own exercise, else the library. */
export type Picture = {
  image_path: string | null;
  image_frames: string[];
  image_source: "library" | "generated" | "photo";
};
export type Pictures = Record<string, Picture>;
/** The coach's evening review of a training day. */
export type Review = {
  verdict: "great" | "solid" | "off";
  headline: string;
  went_well: string[];
  adjust_next_time: string[];
  exercises: { name: string; note: string }[];
  /** One item per exercise for next time: plan like "3×12-15 · 70 kg" or "1×5 · 95 kg, then 3×8-10 · 80 kg". */
  next?: { exercise: string; plan: string; why?: string }[];
  /** Exercises mentioned in adjust_next_time. */
  adjust_exercises?: string[];
  pictures?: Pictures;
  nutrition?: string[];
};
export type ReviewRow = { date: string; content: Review; created_at?: string };
/** Earlier versions of refreshed reports and reviews. */
export type HistoryRow =
  | (ReportRow & { kind: "daily" | "weekly" })
  | { date: string; kind: "review"; content: Review; created_at?: string };
export type ReportRow = {
  date: string;
  kind: "daily" | "weekly";
  content: Report;
  created_at?: string;
};
export type BodyweightEntry = { date: string; kg: number };
/** A physique check-in: 1-4 photos of the athlete, analysed by Claude in the background. */
export type PhysiqueAnalysis = {
  summary: string;
  strong: string[];
  weak_points: string[];
  suggestions: string[];
  compared_to_previous?: string | null;
};
export type PhysiqueEntry = {
  id: number;
  date: string;
  note: string | null;
  /** Paths under /media/, e.g. "physique/uuid.jpg". */
  photos: string[];
  status: "pending" | "done" | "failed";
  analysis: PhysiqueAnalysis | null;
  created_at: string;
};
/** Every research source the coach has cited. */
export type CoachSource = {
  title: string;
  url: string;
  first_cited: string;
  times_cited: number;
};
export type ParsedLog = {
  kind: "log" | "correction" | "undo" | "question" | "other";
  date_offset_days: number;
  entries: {
    exercise: string;
    exercise_he?: string;
    said_as: string;
    kind: Kind;
    muscles: string[];
    equipment?: string;
    sets: {
      reps?: number;
      weight_kg?: number;
      duration_s?: number;
      added_weight_kg?: number;
    }[];
  }[];
  corrections?: {
    exercise: string;
    set_index?: number;
    reps?: number;
    weight_kg?: number;
  }[];
  clarification?: string;
  reply: string;
};
export type Group = {
  exercise: Exercise;
  sets: SetRow[];
  image?: string | null;
};
export type ApplyResult = {
  added: Group[];
  prs: PR[];
  newExerciseIds: number[];
};
export type Message = {
  id: number;
  channel: Channel;
  role: "assistant" | "user";
  text: string;
  status: "pending" | "done" | "failed" | "undone";
  parsed?:
    | ParsedLog
    | {
        sources: Source[];
        exercises?: string[];
        pictures?: Pictures;
        /** "markdown": the text is Markdown with [[Exercise Name]] markers. */
        format?: "markdown";
        /** Sources are never shown in the chat (they're on Me → Sources). */
        show_sources?: boolean;
      }
    | {
        /** A photo message: paths under /media/. */
        photos: string[];
      }
    | null;
  created_at: string;
  image_path?: string | null;
  for_date?: string | null;
  /** Set by the app per send, so it can tell its own message has reached the server. */
  client_id?: string | null;
};
export type ResponseData = {
  message: Message | null;
  result:
    | ({ type: "logged"; reply: string; date: string } & ApplyResult)
    | { type: "pending" | "question" | "duplicate" }
    | { type: "profile"; reply: string; profile: Partial<Profile> }
    | { type: "exercise"; reply: string; exercise: Exercise }
    | { type: "food"; reply: string; date: string; mealId: number }
    | {
        type: "clarify" | "corrected" | "undone" | "answer";
        reply: string;
        sources?: Source[];
      }
    | ApplyResult
    | { pending: true }
    | { question: true }
    | Message
    | { undone: boolean; reason?: string }
    | { reply?: string; clarification?: string; reason?: string };
};
export type TodayData = {
  date: string;
  report: Report | null;
  sessions: Group[];
  pending: number;
  coachRunning: boolean;
  claudeReady: boolean;
  /** A coach answer is still being written. */
  answering?: boolean;
  onboarded: boolean;
  /** Tonight's review of today, once written. */
  review?: Review | null;
};
/** The athlete's timezone: the browser's until the server's setting arrives (setTimeZone). */
let tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
export const timeZone = () => tz;
export function setTimeZone(next: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: next });
    tz = next;
  } catch {
    /* keep the current zone */
  }
}
/** Today's date (YYYY-MM-DD) in the athlete's timezone. */
export const localDate = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: tz }).format(new Date());
export const addDays = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export const sunday = (d: string) => addDays(d, -new Date(d).getUTCDay());
export const pretty = (d: string) =>
  new Date(d).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    weekday: "short",
  });
export const mock = import.meta.env?.VITE_MOCK === "1";
export class ApiError extends Error {}
class InterruptedResponse extends ApiError {}
/** The server answered 401: the app shows the sign-in screen. */
export class SignedOutError extends ApiError {}
let onSignedOut: (() => void) | undefined;
export function whenSignedOut(fn: () => void) {
  onSignedOut = fn;
}
export type AuthState = { mode: "access" | "builtin"; setupNeeded: boolean; signedIn: boolean; isOwner: boolean };
export type CopySettings = {
  timezone: string;
  coachHour: number;
  reviewHour: number;
  model: "opus" | "sonnet";
  locked: { timezone: boolean; coachHour: boolean; reviewHour: boolean; claudeToken: boolean };
  claude: { connected: boolean; source: "env" | "saved" | null; savedAt: string | null };
  isOwner: boolean;
};
async function request<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  if (import.meta.env?.DEV && import.meta.env?.VITE_MOCK === "1")
    return (await import("./mock")).fixture(path, method, data) as T;
  const form = data instanceof FormData;
  const res = await fetch("/api/" + path, {
    method,
    headers: data && !form ? { "Content-Type": "application/json" } : undefined,
    body: form ? data : JSON.stringify(data),
  });
  const raw = await res.text();
  let value;
  try {
    value = raw ? JSON.parse(raw) : undefined;
  } catch {
    // A gateway may return HTML even after the server has saved a message.
    if (res.status !== 401 && res.status !== 403 && !res.redirected)
      throw new InterruptedResponse("The server returned an unreadable response (" + res.status + ").");
    if (res.redirected) throw new ApiError("Check your sign-in and try again.");
  }
  if (res.status === 401 && !path.startsWith("auth/") && !path.startsWith("setup/")) {
    onSignedOut?.();
    throw new SignedOutError(value?.error || "Not signed in");
  }
  if (res.status >= 502 && res.status <= 504)
    throw new InterruptedResponse("The server is temporarily unavailable.");
  if (!res.ok)
    throw new ApiError(
      value?.message || value?.error || "Request failed (" + res.status + ")",
    );
  if (path === "messages" && !value?.result)
    throw new InterruptedResponse("The message response was incomplete.");
  if (path.startsWith("messages")) {
    for (const m of Array.isArray(value)
      ? value
      : [value?.message, value?.result]) {
      if (typeof m?.parsed === "string") {
        try {
          m.parsed = JSON.parse(m.parsed);
        } catch {
          m.parsed = null;
        }
      }
    }
  }
  return value;
}
export const api = {
  authState: () => request<AuthState>("auth/state"),
  setupAccount: (code: string, email: string, password: string) =>
    request<{ ok: true }>("setup/account", "POST", { code, email, password }),
  login: (email: string, password: string) => request<{ ok: true }>("auth/login", "POST", { email, password }),
  logout: () => request<{ ok: true }>("auth/logout", "POST"),
  changePassword: (current: string, next: string) =>
    request<{ ok: true }>("auth/password", "POST", { current, next }),
  copy: () =>
    request<CopySettings>("copy").then((c) => {
      setTimeZone(c.timezone);
      return c;
    }),
  saveCopy: (patch: Partial<Pick<CopySettings, "timezone" | "coachHour" | "reviewHour" | "model">>) =>
    request<{ ok: true }>("copy", "PUT", patch).then((r) => {
      if (patch.timezone) setTimeZone(patch.timezone);
      return r;
    }),
  saveClaudeToken: (token: string) => request<{ ok: true }>("copy/claude-token", "PUT", { token }),
  removeClaudeToken: () => request<{ ok: true }>("copy/claude-token", "DELETE"),
  testClaude: () => request<{ ok: boolean; error?: string }>("copy/claude-test", "POST"),
  today: () => request<TodayData>("today"),
  /** One AI chat: leave channel out and the server routes the message (log, coach question, profile, new exercise).
   * clientId makes a resend safe (the server logs it once); createdAt keeps an offline message on the day it was said. */
  send: async (text: string, channel?: Channel, opts: { clientId?: string; createdAt?: number } = {}) =>
    {
      const post = () => request<ResponseData>("messages", "POST", { text, channel, ...opts });
      try {
        return await post();
      } catch (error) {
        // Only the unified log route deduplicates by clientId.
        if (!opts.clientId || channel === "coach" ||
            !(error instanceof InterruptedResponse || error instanceof TypeError)) throw error;
        const history = await api.messages("all");
        const saved = history.find(m => m.client_id === opts.clientId && m.role === "user");
        if (!saved) return post();
        const answer = history.find(m => m.id > saved.id && m.role === "assistant");
        return { message: saved, result: answer
          ? { type: "answer", reply: answer.text }
          : { type: "pending" } } satisfies ResponseData;
      }
    },
  /** channel "all" is the whole conversation, 50 per page, oldest first; pass before=<id> for older pages. */
  messages: (channel: Channel | "all", before?: number) =>
    request<{ messages: Message[] }>(
      "messages?channel=" + channel + (before ? "&before=" + before : ""),
    ).then((r) => r.messages),
  undo: () => request<{ undone: boolean; reason?: string }>("undo", "POST"),
  edit: (
    id: number,
    data: {
      reps?: number | null;
      weight_kg?: number | null;
      duration_s?: number | null;
    },
  ) => request<SetRow>("sets/" + id, "PATCH", data),
  remove: (id: number) => request("sets/" + id, "DELETE"),
  photo: (data: FormData) =>
    request<{ exercise: Exercise; description?: string; created?: boolean }>(
      "photos",
      "POST",
      data,
    ),
  exercises: () =>
    request<{ exercises: Exercise[] }>("exercises").then((r) => r.exercises),
  detail: (id: number) => request<Detail>("exercises/" + id),
  rename: (
    id: number,
    data: Partial<Pick<Exercise, "name_en" | "name_he" | "aliases">>,
  ) => request("exercises/" + id, "PATCH", data),
  progress: (week: string) => request<Stats>("progress?week=" + week),
  reports: (limit = 30) =>
    request<{
      reports: ReportRow[];
      /** Earlier versions of reports and reviews that were later refreshed. */
      history?: HistoryRow[];
      program: unknown;
      running: boolean;
    }>("coach/reports?limit=" + limit),
  bodyweight: () =>
    request<{ entries: BodyweightEntry[] }>("bodyweight").then(
      (r) => r?.entries ?? [],
    ),
  logWeight: (kg: number) =>
    request<{ entries: BodyweightEntry[]; profile: Partial<Profile> }>(
      "bodyweight",
      "POST",
      { kg },
    ),
  /** 1-4 "photo" files plus "text": the AI decides what they show (about 10-60 s). */
  sendPhotos: (data: FormData) => request<{ result: PhotoResult }>("messages/photos", "POST", data),
  food: (date: string) => request<FoodDay>("food?date=" + date),
  foodDays: (from?: string, to?: string) =>
    request<{ days: { date: string; totals: Totals }[]; targets: Targets }>(
      "food/days" + (from || to ? "?" + new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }) : ""),
    ),
  /** A plate photo; Claude estimates the food (about 20-60 s). Optional "note". */
  foodPhoto: (data: FormData) =>
    request<{ mealId: number; photo: string; reply: string; items: FoodItem[]; day: FoodDay }>("food/photo", "POST", data),
  editFoodItem: (
    id: number,
    data: { amount?: string; kcal?: number; protein_g?: number; carbs_g?: number; fat_g?: number },
  ) => request<{ ok: boolean }>("food/items/" + id, "PATCH", data),
  deleteFoodItem: (id: number) => request<{ ok: boolean }>("food/items/" + id, "DELETE"),
  physique: () =>
    request<{ entries: PhysiqueEntry[] }>("physique").then(
      (r) => r?.entries ?? [],
    ),
  /** FormData with 1-4 "photo" files and an optional "note". Answers 202 while the analysis runs. */
  addPhysique: (data: FormData) =>
    request<{ entry: PhysiqueEntry }>("physique", "POST", data),
  reviews: () =>
    request<{ reviews: ReviewRow[] }>("coach/reviews").then((r) => r?.reviews ?? []),
  /** Starts a review in the background (about 1-2 min); poll today() or reviews(). */
  requestReview: (date?: string) =>
    request<{ started: boolean; date: string }>("coach/review", "POST", date ? { date } : {}),
  /** The coach's long-term notebook about you; remove() retires a wrong note. */
  memory: () => request<{ notes: MemoryNote[] }>("memory").then((r) => r?.notes ?? []),
  forget: (id: number) => request<{ ok: boolean }>("memory/" + id, "DELETE"),
  sources: () =>
    request<{ sources: CoachSource[] }>("coach/sources").then(
      (r) => r?.sources ?? [],
    ),
  refresh: () =>
    request<{ started: boolean; running: boolean }>("coach/refresh", "POST"),
  profile: () => request<{ profile: Partial<Profile> }>("profile"),
  saveProfile: (p: Partial<Profile>) =>
    request<{ profile: Partial<Profile> }>("profile", "PUT", p),
  onboard: (text: string) =>
    request<{ reply: string; done: boolean }>("onboarding", "POST", { text }),
};

export type MemoryNote = {
  id: number;
  kind: "preference" | "habit" | "schedule" | "response" | "injury" | "other";
  text: string;
  evidence: string | null;
  source: "chat" | "week";
  created_at: string;
  updated_at: string;
};
