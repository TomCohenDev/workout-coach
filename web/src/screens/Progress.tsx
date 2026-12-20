import { MuscleMap } from "../components/MuscleMap";
import { useEffect, useState } from "react";
import {
  api,
  addDays,
  sunday,
  pretty,
  type Stats,
  type Exercise,
  type Profile,
  type Series,
  type MuscleTarget,
} from "../api";
import { WeekStrip } from "../components/WeekStrip";
import { ExerciseImage } from "../components/ExerciseImage";
import { Bar, Delta, GoalCard, Spark, kg } from "../components/Meters";
import { PhysiqueCard } from "../components/Physique";

const fallback: MuscleTarget = { min: 10, max: 20, basis: "evidence", source: "default" };
const sets1 = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const range = (start: string) => {
  const f = (d: string) =>
    new Date(d).toLocaleDateString("en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
    });
  return f(start) + " – " + f(addDays(start, 6));
};

/** Weekly hard sets per muscle, each against its own target band. Small muscles: suggested ranges only. */
/** The parts of one split muscle, each with its sets and the coach's target (suggested, or not set yet). */
function PartSets({
  parts,
  now,
  before,
  targets,
}: {
  parts: string[];
  now: Record<string, number>;
  before: Record<string, number>;
  targets: Record<string, MuscleTarget>;
}) {
  const scale = Math.max(12, ...parts.flatMap((p) => [now[p] || 0, before[p] || 0, targets[p]?.max || 0]));
  const pct = (v: number) => (100 * v) / scale + "%";
  return (
    <ul className="muscle-parts">
      {parts.map((p) => {
        const t = targets[p],
          v = now[p] || 0,
          tone = !t ? "dim" : v > t.max ? "amber" : v >= t.min ? "cyan" : "magenta";
        return (
          <li key={p}>
            <span className="part-name" dir="auto">
              <MuscleMap muscle={p} />
              {p}
            </span>
            <div
              className="track"
              role="meter"
              aria-label={p + " sets this week" + (t ? ", suggested " + t.min + " to " + t.max : "")}
              aria-valuemin={0}
              aria-valuemax={scale}
              aria-valuenow={v}
            >
              {t && <span className="band practice" style={{ left: pct(t.min), width: pct(Math.max(0.5, t.max - t.min)) }} />}
              <i className={tone} style={{ width: pct(v) }} />
              {!!before[p] && <span className="last" style={{ left: pct(before[p]) }} />}
            </div>
            <b className={"muscle-value " + tone}>
              {sets1(v)}
              {t && <small className="muscle-target">/{t.min}–{t.max}</small>}
            </b>
            <small className="part-note" dir="auto">
              {sets1(before[p] || 0)} last week ·{" "}
              {t ? <>suggested {t.min}–{t.max} sets{t.reps ? <> · {t.reps} reps</> : null}{t.why ? <> · {t.why}</> : null}</> : "coach sets this"}
            </small>
          </li>
        );
      })}
    </ul>
  );
}

function MuscleSets({
  now,
  before,
  targets,
  parts = {},
  nowParts = {},
  beforeParts = {},
}: {
  now: Record<string, number>;
  before: Record<string, number>;
  targets: Record<string, MuscleTarget>;
  parts?: Record<string, string[]>;
  nowParts?: Record<string, number>;
  beforeParts?: Record<string, number>;
}) {
  const [open, toggle] = useState<string>();
  const target = (m: string) => targets[m] || fallback;
  const trained = (m: string) => (now[m] || 0) > 0 || (before[m] || 0) > 0;
  const isPart = (m: string) => Object.values(parts).some((ps) => ps.includes(m));
  const names = [...new Set([...Object.keys(targets), ...Object.keys(now), ...Object.keys(before)])].filter((m) => !isPart(m));
  // A split muscle lists every part (untrained ones show the gap), plus old whole-muscle tags not split yet.
  const partsOf = (m: string) => {
    const legacy = m + " (not split yet)";
    return [...(parts[m] || []), ...(nowParts[legacy] || beforeParts[legacy] ? [legacy] : [])];
  };
  const bySets = (a: string, b: string) => (now[b] || 0) - (now[a] || 0) || a.localeCompare(b);
  const major = names.filter((m) => target(m).basis === "evidence").sort(bySets);
  // Small muscles show only when trained or when they have a real minimum, so they never read as a missed target.
  const minor = names
    .filter((m) => target(m).basis === "practice" && (trained(m) || target(m).min > 0))
    .sort(bySets);
  const scale = Math.max(
    24,
    ...[...major, ...minor].flatMap((m) => [now[m] || 0, before[m] || 0, target(m).max]),
  );
  const pct = (v: number) => (100 * v) / scale + "%";
  const row = (m: string) => {
    const t = target(m),
      v = now[m] || 0,
      soft = t.basis === "practice",
      tone = v > t.max ? "amber" : v >= t.min ? "cyan" : soft ? "dim" : "magenta",
      coach = t.source === "coach";
    return (
      <li key={m} className={soft ? "soft" : ""}>
        <button
          className="muscle-name"
          dir="auto"
          aria-expanded={open === m}
          onClick={() => toggle(open === m ? undefined : m)}
        >
          <MuscleMap muscle={m} />
          {m}
          {coach && <span className="coach-tag">coach</span>}
          {!!parts[m] && <span className="parts-tag">{parts[m].length} parts</span>}
        </button>
        <div
          className="track"
          role="meter"
          aria-label={m + " sets this week, target " + t.min + " to " + t.max}
          aria-valuemin={0}
          aria-valuemax={scale}
          aria-valuenow={v}
        >
          <span
            className={"band" + (soft ? " practice" : "")}
            style={{ left: pct(t.min), width: pct(Math.max(0.5, t.max - t.min)) }}
          />
          <i className={tone} style={{ width: pct(v) }} />
          {!!before[m] && <span className="last" style={{ left: pct(before[m]) }} />}
        </div>
        <b className={"muscle-value " + tone}>
          {sets1(v)}
          <small className="muscle-target">/{t.min}–{t.max}</small>
        </b>
        {open === m && (
          <div className="muscle-why" dir="auto">
            <MuscleMap muscle={m} both />
            <p>
            {sets1(v)} sets this week · {sets1(before[m] || 0)} last week ·{" "}
            {soft ? "suggested" : "target"} {t.min}–{t.max}
            {t.reps ? <> · {t.reps} reps</> : null}
            {coach && t.why ? <><br />Coach: {t.why}</> : null}
            </p>
            {!!parts[m] && (
              <>
                <PartSets parts={partsOf(m)} now={nowParts} before={beforeParts} targets={targets} />
                <small className="hint">A set can train several parts, so parts can add up to more than the muscle.</small>
              </>
            )}
          </div>
        )}
      </li>
    );
  };
  return (
    <section className="card">
      <div className="card-head">
        <h2>Sets per muscle</h2>
        <small className="legend">
          <i className="band-key" /> target
          <i className="last-key" /> last week
        </small>
      </div>
      {!Object.keys(now).length && (
        <p className="empty">No sets this week yet. Log a workout to fill these bars.</p>
      )}
      <ul className="muscles">{major.map(row)}</ul>
      {!!minor.length && (
        <>
          <h3 className="muscles-sub">Small muscles · suggested</h3>
          <ul className="muscles">{minor.map(row)}</ul>
        </>
      )}
      <small className="hint">
        Sets count 1 for the main muscle of an exercise and 0.5 for helpers. Tap a muscle for details.
      </small>
    </section>
  );
}

/** Per-exercise sparklines of estimated 1RM, newest exercises first. */
function Trends({
  list,
  open,
}: {
  list: Exercise[];
  open: (id: number) => void;
}) {
  const shown = list
    .filter((e) => (e.sessions ?? 1) > 0 && e.last_date !== null)
    .sort((a, b) => (b.last_date || "").localeCompare(a.last_date || ""))
    .slice(0, 8);
  const key = shown.map((e) => e.id + ":" + e.last_date).join(",");
  const [series, load] = useState<Record<number, Series[]>>({});
  useEffect(() => {
    let active = true;
    for (const e of shown)
      api
        .detail(e.id)
        .then((d) => {
          if (active) load((old) => ({ ...old, [e.id]: d.series }));
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [key]);
  if (!shown.length) return null;
  return (
    <section className="card">
      <div className="card-head">
        <h2>Lift trends</h2>
        <small>Est. 1RM per session</small>
      </div>
      <ul className="trends">
        {shown.map((e, i) => {
          const s = series[e.id] || [],
            weighted = s.some((p) => p.bestSet.weightKg),
            values = s.map((p) => (weighted ? p.e1rm : p.bestSet.reps)),
            last = values.at(-1);
          return (
            <li key={e.id}>
              <button className="row trend" onClick={() => open(e.id)}>
                <ExerciseImage ex={e} lazy={i >= 4} />
                <span className="trend-name">
                  <b dir="auto">{e.name_en}</b>
                  <small>
                    {e.sessions ?? s.length} sessions
                  </small>
                </span>
                {s.length ? (
                  <Spark values={values} label={e.name_en + " trend"} />
                ) : (
                  <span className="spark empty">…</span>
                )}
                <span className="trend-value">
                  {last != null ? (
                    <>
                      <b>{+last.toFixed(1)}</b>
                      <small>{weighted ? "kg" : e.kind === "timed" ? "sec" : "reps"}</small>
                    </>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Progress({
  date,
  list,
  open,
  profile,
}: {
  date: string;
  list: Exercise[];
  open: (id: number) => void;
  profile?: Partial<Profile>;
}) {
  const [start, set] = useState(sunday(date)),
    [stats, load] = useState<Stats>(),
    [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    load(undefined);
    fail("");
    api
      .progress(start)
      .then((r) => {
        if (active) load(r);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [start]);
  const target = profile?.days_per_week;
  const volume = (w: Stats["thisWeek"]) =>
    w.volume ?? Object.values(w.volumeByMuscle).reduce((a, b) => a + b, 0);
  return (
    <div className="progress">
      <div className="week-nav">
        <button
          className="ghost icon"
          aria-label="Previous week"
          onClick={() => set(addDays(start, -7))}
        >
          ‹
        </button>
        <span>
          <b>{start === sunday(date) ? "This week" : range(start)}</b>
          {start === sunday(date) && <small>{range(start)}</small>}
        </span>
        <button
          className="ghost icon"
          aria-label="Next week"
          disabled={start >= sunday(date)}
          onClick={() => set(addDays(start, 7))}
        >
          ›
        </button>
      </div>
      {!stats ? (
        <p className="empty" dir="auto">
          {error || "Loading progress…"}
        </p>
      ) : (
        <div className="progress-grid">
          <section className="card week-stats">
            <WeekStrip start={start} days={stats.thisWeek.days} />
            <div className="tiles">
              <div>
                <small>Sessions</small>
                <span className="hero-number">
                  {stats.thisWeek.sessions}
                  {target ? <small>/{target}</small> : null}
                </span>
                {target ? (
                  <Bar
                    value={stats.thisWeek.sessions}
                    max={target}
                    tone={stats.thisWeek.sessions >= target ? "cyan" : "magenta"}
                    label="Sessions against weekly target"
                  />
                ) : (
                  <small className="delta">{stats.lastWeek.sessions} last week</small>
                )}
              </div>
              <div>
                <small>Sets</small>
                <span className="hero-number">{stats.thisWeek.sets}</span>
                <Delta now={stats.thisWeek.sets} before={stats.lastWeek.sets} />
              </div>
              <div>
                <small>Volume</small>
                <span className="hero-number">
                  {kg(volume(stats.thisWeek))}
                  <small>kg</small>
                </span>
                <Delta now={volume(stats.thisWeek)} before={volume(stats.lastWeek)} />
              </div>
            </div>
          </section>
          <MuscleSets
            now={stats.thisWeek.setsByMuscle || {}}
            before={stats.lastWeek.setsByMuscle || {}}
            targets={stats.targets || {}}
            parts={stats.parts}
            nowParts={stats.thisWeek.setsByPart}
            beforeParts={stats.lastWeek.setsByPart}
          />
          <GoalCard profile={profile} />
          <PhysiqueCard />
          <section className="card records">
            <div className="card-head">
              <h2>Personal records</h2>
              <small>Last 30 days</small>
            </div>
            {!stats.prs.length && (
              <p className="empty">No records in the last 30 days. Beat a best set to see one here.</p>
            )}
            <ul>
              {stats.prs.map((p, i) => {
                const ex = list.find((e) => e.id === p.exercise_id);
                return (
                  ex && (
                    <li key={i}>
                      <button className="row record" onClick={() => open(ex.id)}>
                        <ExerciseImage ex={ex} lazy={i >= 5} />
                        <span className="trend-name">
                          <b dir="auto">{ex.name_en}</b>
                          <small>
                            {pretty(p.date)}
                            {p.reps && p.weight_kg ? " · " + p.weight_kg + " kg × " + p.reps : ""}
                          </small>
                        </span>
                        <span className="trend-value pr-value">
                          <b>{p.e1rm}</b>
                          <small>kg 1RM</small>
                        </span>
                      </button>
                    </li>
                  )
                );
              })}
            </ul>
          </section>
          <Trends list={list} open={open} />
        </div>
      )}
    </div>
  );
}
