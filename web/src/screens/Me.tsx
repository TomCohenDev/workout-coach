import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  api,
  pretty,
  type BodyweightEntry,
  type CoachSource,
  type MemoryNote,
  type Profile,
} from "../api";
import { LineChart } from "../components/LineChart";
import { GoalCard } from "../components/Meters";
import { ThisCopy } from "./ThisCopy";

type Field = {
  key: keyof Profile;
  label: string;
  kind: "number" | "text" | "long" | "goal";
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
};
const sections: { title: string; fields: Field[] }[] = [
  {
    title: "About me",
    fields: [
      { key: "height_cm", label: "Height", kind: "number", unit: "cm", min: 120, max: 230 },
      { key: "experience", label: "Experience", kind: "text", hint: "e.g. 8 years, advanced" },
      { key: "injuries", label: "Injuries", kind: "text", hint: "or “none”" },
    ],
  },
  {
    title: "Goals",
    fields: [
      { key: "goal", label: "Main goal", kind: "goal" },
      { key: "goal_details", label: "In your words", kind: "long", hint: "How you want to look and perform" },
      { key: "target_bodyweight_kg", label: "Target weight", kind: "number", unit: "kg", min: 30, max: 250, step: 0.1 },
      { key: "start_bodyweight_kg", label: "Start weight", kind: "number", unit: "kg", min: 30, max: 250, step: 0.1 },
    ],
  },
  {
    title: "Training",
    fields: [
      { key: "days_per_week", label: "Days a week", kind: "number", min: 1, max: 7 },
      { key: "session_minutes", label: "Session length", kind: "number", unit: "min", min: 10, max: 240 },
      { key: "equipment", label: "Equipment", kind: "text", hint: "e.g. full commercial gym" },
      { key: "notes", label: "Notes for the coach", kind: "long" },
    ],
  },
  {
    title: "Nutrition",
    fields: [{ key: "diet", label: "Diet", kind: "long", hint: "Protein per day, carbs, meal timing…" }],
  },
];
const goals = [
  ["strength", "Strength"],
  ["hypertrophy", "Muscle size"],
  ["general", "General fitness"],
  ["mixed", "Strength and size"],
] as const;

const domain = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

function Section({
  title,
  fields,
  profile,
  saved,
}: {
  title: string;
  fields: Field[];
  profile: Partial<Profile>;
  saved: (p: Partial<Profile>, title: string) => void;
}) {
  const [dirty, touch] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const values = fields.map((f) => profile[f.key] ?? "");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const patch: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = String(form.get(f.key) ?? "").trim();
      if (f.kind === "number") {
        if (raw !== "") patch[f.key] = f.key === "days_per_week" || f.key === "session_minutes" || f.key === "height_cm" ? Math.round(+raw) : +raw;
      } else if (raw !== "" || profile[f.key] != null) patch[f.key] = raw;
    }
    wait(true);
    fail("");
    try {
      const r = await api.saveProfile(patch as Partial<Profile>);
      touch(false);
      saved(r.profile, title);
    } catch (err) {
      fail(err instanceof Error ? err.message : "Couldn't save. Try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <form
      key={JSON.stringify(values)}
      className="card form-card"
      onSubmit={submit}
      onInput={() => touch(true)}
    >
      <div className="card-head">
        <h2>{title}</h2>
        <button className={dirty ? "primary small" : "ghost small"} disabled={!dirty || busy}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {fields.map((f, i) => (
        <label key={f.key} className={"field" + (f.kind === "long" ? " long" : "")}>
          <span>{f.label}</span>
          {f.kind === "goal" ? (
            <select name={f.key} defaultValue={String(values[i])}>
              {!values[i] && <option value="">Choose…</option>}
              {goals.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          ) : f.kind === "long" ? (
            <textarea name={f.key} dir="auto" rows={2} defaultValue={String(values[i])} placeholder={f.hint} />
          ) : (
            <span className="input-unit">
              <input
                name={f.key}
                dir="auto"
                type={f.kind === "number" ? "number" : "text"}
                inputMode={f.kind === "number" ? "decimal" : undefined}
                min={f.min}
                max={f.max}
                step={f.step ?? 1}
                defaultValue={String(values[i])}
                placeholder={f.hint}
              />
              {f.unit && <em>{f.unit}</em>}
            </span>
          )}
        </label>
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function Bodyweight({
  profile,
  saved,
}: {
  profile: Partial<Profile>;
  saved: (p: Partial<Profile>, title: string) => void;
}) {
  const [entries, set] = useState<BodyweightEntry[]>(),
    [kg, write] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    api.bodyweight().then(set).catch((e) => fail(e.message));
  }, []);
  async function log(e: FormEvent) {
    e.preventDefault();
    const n = Number(kg.replace(",", "."));
    if (!(n >= 30 && n <= 250)) return fail("Enter a weight between 30 and 250 kg.");
    wait(true);
    fail("");
    try {
      const r = await api.logWeight(n);
      set(r.entries);
      write("");
      saved(r.profile, "Weight " + n + " kg");
    } catch (err) {
      fail(err instanceof Error ? err.message : "Couldn't save. Try again.");
    } finally {
      wait(false);
    }
  }
  const last = entries?.at(-1),
    first = entries?.[0],
    change = last && first ? +(last.kg - first.kg).toFixed(1) : 0;
  return (
    <section className="card">
      <div className="card-head">
        <h2>Bodyweight</h2>
        {last && (
          <span className="figure">
            <b>{last.kg}</b> kg · {pretty(last.date)}
          </span>
        )}
      </div>
      {!entries ? (
        <p className="empty" dir="auto">
          {error || "Loading weights…"}
        </p>
      ) : entries.length ? (
        <>
          <LineChart
            points={entries.map((e) => ({ date: e.date, value: e.kg }))}
            unit="kg"
            label="Bodyweight"
            target={profile.target_bodyweight_kg}
            minHeight={150}
          />
          {entries.length > 1 && (
            <small className={"delta " + (change > 0 ? "up" : change < 0 ? "down" : "")}>
              {(change > 0 ? "+" : "") + change} kg since {pretty(first!.date)}
            </small>
          )}
        </>
      ) : (
        <p className="empty">No weights yet. Log one below, or tell your coach in the chat.</p>
      )}
      <form className="log-weight" onSubmit={log}>
        <label className="input-unit">
          <span className="sr">Today’s weight</span>
          <input
            name="kg"
            inputMode="decimal"
            autoComplete="off"
            placeholder="Today’s weight"
            value={kg}
            onChange={(e) => write(e.target.value)}
          />
          <em>kg</em>
        </label>
        <button className="primary" disabled={busy || !kg.trim()}>
          {busy ? "Saving…" : "Log weight"}
        </button>
      </form>
      {error && entries && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** Me: profile and goals (editable), bodyweight, and the coach's sources. */
export function Me({
  profile,
  update,
}: {
  profile?: Partial<Profile>;
  update: (p: Partial<Profile>) => void;
}) {
  const [sources, set] = useState<CoachSource[]>(),
    [error, fail] = useState(""),
    [toast, pop] = useState("");
  useEffect(() => {
    api
      .sources()
      .then((s) => set([...s].sort((a, b) => b.first_cited.localeCompare(a.first_cited))))
      .catch((e) => fail(e.message));
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => pop(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);
  const saved = (p: Partial<Profile>, what: string) => {
    update(p);
    pop(what + " saved");
  };
  if (!profile) return <p className="empty">Loading your profile…</p>;
  return (
    <div className="me">
      <div className="me-goal">
        <GoalCard profile={profile} />
      </div>
      <Bodyweight profile={profile} saved={saved} />
      {sections.map((s) => (
        <Section key={s.title} {...s} profile={profile} saved={saved} />
      ))}
      <CoachMemory />
      <ThisCopy />
      <section className="card">
        <div className="card-head">
          <h2>Sources</h2>
          <small>{sources ? sources.length + " used by your coach" : ""}</small>
        </div>
        {!sources ? (
          <p className="empty" dir="auto">
            {error || "Loading sources…"}
          </p>
        ) : !sources.length ? (
          <p className="empty">
            No sources yet. They appear here once your coach cites research in a report.
          </p>
        ) : (
          <ul className="source-list">
            {sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  <b dir="auto">{s.title}</b>
                  <small>
                    {domain(s.url)} · first cited {pretty(s.first_cited)}
                    {s.times_cited > 1 ? " · cited " + s.times_cited + " times" : ""}
                  </small>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      {toast &&
        createPortal(
          <div className="toast" role="status">
            <span aria-hidden="true">✓</span> {toast}
          </div>,
          document.body,
        )}
    </div>
  );
}

const KIND_LABEL: Record<MemoryNote["kind"], string> = {
  preference: "Likes & dislikes",
  habit: "Habits",
  schedule: "Schedule",
  response: "What works for you",
  injury: "Injuries & limits",
  other: "Other",
};

/** What the coach has learned about you: from what you say in chat and from a weekly look at your data. */
function CoachMemory() {
  const [notes, set] = useState<MemoryNote[]>();
  const [error, fail] = useState("");
  const load = () =>
    api
      .memory()
      .then(set)
      .catch((e) => fail(e.message));
  useEffect(() => {
    void load();
  }, []);
  const groups = (Object.keys(KIND_LABEL) as MemoryNote["kind"][])
    .map((k) => [k, (notes ?? []).filter((n) => n.kind === k)] as const)
    .filter(([, list]) => list.length);
  return (
    <section className="card coach-memory">
      <div className="card-head">
        <h2>What the coach knows about you</h2>
        <small>{notes ? notes.length + " notes" : ""}</small>
      </div>
      {!notes ? (
        <p className="empty" dir="auto">{error || "Loading…"}</p>
      ) : !notes.length ? (
        <p className="empty">
          Nothing yet. The coach learns from what you tell it (likes, schedule, injuries) and from your training every
          Sunday.
        </p>
      ) : (
        groups.map(([kind, list]) => (
          <div key={kind} className="memory-group">
            <h3>{KIND_LABEL[kind]}</h3>
            <ul>
              {list.map((n) => (
                <li key={n.id}>
                  <span dir="auto">
                    {n.text}
                    <small>
                      {n.source === "chat" ? "you said" : "learned from your training"} · {pretty(n.updated_at.slice(0, 10))}
                    </small>
                  </span>
                  <button
                    aria-label={"Forget: " + n.text}
                    title="Wrong? Remove it"
                    onClick={async () => {
                      await api.forget(n.id);
                      void load();
                    }}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
