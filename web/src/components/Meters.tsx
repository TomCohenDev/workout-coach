import { addDays, type Group, type Profile } from "../api";
import { WeekStrip } from "./WeekStrip";

export const kg = (n: number) => Math.round(n).toLocaleString("en-US");

/** A thin progress bar. `value` and `max` in the same unit; `tone` picks the neon colour. */
export function Bar({
  value,
  max,
  tone = "cyan",
  label,
}: {
  value: number;
  max: number;
  tone?: "cyan" | "magenta" | "amber";
  label: string;
}) {
  const pct = Math.max(0, Math.min(100, (100 * value) / Math.max(max, 1e-9)));
  return (
    <div
      className={"bar " + tone}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <i style={{ width: pct + "%" }} />
    </div>
  );
}

/** A small ring with the count in the middle (plan progress). */
export function Ring({ done, total }: { done: number; total: number }) {
  const r = 22,
    c = 2 * Math.PI * r,
    part = total ? Math.min(1, done / total) : 0;
  return (
    <svg
      className={"ring" + (total && done >= total ? " full" : "")}
      viewBox="0 0 56 56"
      role="img"
      aria-label={done + " of " + total + " planned exercises logged"}
    >
      <circle cx="28" cy="28" r={r} className="track" />
      <circle
        cx="28"
        cy="28"
        r={r}
        className="fill"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - part)}
        transform="rotate(-90 28 28)"
      />
      <text x="28" y="29">
        {done}/{total}
      </text>
    </svg>
  );
}

export { Spark } from "./LineChart";

/** Change against last week, in words and colour. */
export function Delta({ now, before }: { now: number; before: number }) {
  if (!before) return <small className="delta was">None last week</small>;
  const pct = Math.round((100 * (now - before)) / before);
  return (
    <>
      <small className={"delta " + (pct > 0 ? "up" : pct < 0 ? "down" : "")}>
        {(pct > 0 ? "+" : pct < 0 ? "−" : "") + Math.abs(pct)}%
      </small>
      <small className="delta was">
        {Math.round(before).toLocaleString("en-US")} last week
      </small>
    </>
  );
}

/** The week at a glance: which days were trained and sessions against the profile's target. */
export function WeekCard({
  start,
  days,
  target,
}: {
  start: string;
  days: string[];
  target?: number;
}) {
  const end = addDays(start, 6),
    sessions = new Set(days.filter((d) => d >= start && d <= end)).size;
  return (
    <section className="card week-card">
      <div className="card-head">
        <h2>This week</h2>
        <span className="figure">
          <b>{sessions}</b>
          {target ? <> / {target} sessions</> : " sessions"}
        </span>
      </div>
      <WeekStrip start={start} days={days} />
      {!!target && (
        <Bar
          value={sessions}
          max={target}
          tone={sessions >= target ? "cyan" : "magenta"}
          label="Sessions this week"
        />
      )}
      {!!target && (
        <small className="hint">
          {sessions >= target
            ? "Weekly target reached."
            : target - sessions +
              (target - sessions === 1 ? " session" : " sessions") +
              " to reach your target of " +
              target +
              "."}
        </small>
      )}
    </section>
  );
}

/** Bodyweight goal: a segmented gauge, one segment per kg from start to target. */
export function GoalCard({ profile }: { profile?: Partial<Profile> }) {
  const target = profile?.target_bodyweight_kg,
    now = profile?.bodyweight_kg;
  if (!target || !now) return null;
  const p = profile as Partial<Profile> & { start_bodyweight_kg?: number };
  const start = p.start_bodyweight_kg ?? now,
    span = Math.abs(target - start) || 1,
    moved = Math.min(span, Math.max(0, (now - start) * Math.sign(target - start))),
    left = Math.round(Math.abs(target - now) * 10) / 10,
    segments = Math.min(24, Math.max(1, Math.round(span)));
  const lit = Math.round((moved / span) * segments);
  return (
    <section className="card goal-card">
      <div className="card-head">
        <h2>Goal: {target} kg lean</h2>
        <span className="figure">
          <b>{left}</b> kg to go
        </span>
      </div>
      <div
        className="gauge"
        role="meter"
        aria-label="Bodyweight goal"
        aria-valuemin={Math.min(start, target)}
        aria-valuemax={Math.max(start, target)}
        aria-valuenow={now}
      >
        {Array.from({ length: segments }, (_, i) => (
          <i key={i} className={i < lit ? "on" : ""} />
        ))}
      </div>
      <div className="gauge-scale">
        <span>
          Now <b>{now} kg</b>
        </span>
        <span>
          Target <b>{target} kg</b>
        </span>
      </div>
      {profile?.goal_details && (
        <p className="goal-details" dir="auto">
          {profile.goal_details}
        </p>
      )}
    </section>
  );
}

const norm = (s?: string | null) =>
  (s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Sets logged today for a planned exercise name (matches English, Hebrew name or an alias). */
export function loggedFor(name: string, logged: Group[]) {
  const want = norm(name);
  if (!want) return 0;
  return logged
    .filter(({ exercise: e }) =>
      [e.name_en, e.name_he, ...(e.aliases || [])].some((n) => {
        const have = norm(n);
        return have && (have === want || have.includes(want) || want.includes(have));
      }),
    )
    .reduce((n, g) => n + g.sets.length, 0);
}
