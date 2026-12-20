import { useState } from "react";
import type { Exercise } from "../api";
import { ExerciseImage } from "../components/ExerciseImage";

function best(ex: Exercise) {
  if (ex.best_e1rm) return [ex.best_e1rm, "kg 1RM"] as const;
  if (ex.kind === "timed" && ex.best_seconds) return [ex.best_seconds, "sec"] as const;
  // Logged without reps: show the heaviest weight, and say reps are missing.
  if (ex.top_kg) return [ex.top_kg, ex.reps_missing ? "kg · no reps" : "kg top"] as const;
  if (ex.kind === "timed")
    return ex.last_best?.reps ? ([ex.last_best.reps, "sec"] as const) : null;
  if (ex.last_best?.reps)
    return ex.last_best.weightKg
      ? ([ex.last_best.weightKg + "×" + ex.last_best.reps, "kg × reps"] as const)
      : ([ex.last_best.reps, "reps"] as const);
  return null;
}

export function Exercises({
  list,
  open,
}: {
  list: Exercise[];
  open: (id: number) => void;
}) {
  const [q, set] = useState("");
  const shown = list.filter((e) =>
    [e.name_en, e.name_he, ...(e.muscles || []), ...(e.aliases || [])]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <div className="search">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4 4" />
        </svg>
        <input
          type="search"
          name="query"
          autoComplete="off"
          dir="auto"
          placeholder="Find an exercise or muscle"
          aria-label="Search exercises"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
      </div>
      {!!list.length && (
        <small className="count">
          {shown.length === list.length
            ? list.length + " exercises"
            : shown.length + " of " + list.length}
        </small>
      )}
      <ul className="grid">
        {shown.map((ex, i) => {
          const b = best(ex);
          return (
            <li key={ex.id}>
              <button className="row exercise" onClick={() => open(ex.id)}>
                <ExerciseImage ex={ex} lazy={i >= 9} />
                <span className="trend-name">
                  <b dir="auto">{ex.name_en}</b>
                  <small className="subline">
                    {[
                      ex.muscles?.join(", "),
                      ex.sessions
                        ? ex.sessions + (ex.sessions === 1 ? " session" : " sessions")
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {ex.name_he && (
                      <>
                        {" · "}
                        <bdi>{ex.name_he}</bdi>
                      </>
                    )}
                  </small>
                </span>
                {b && (
                  <span className="trend-value">
                    <b>{b[0]}</b>
                    <small>{b[1]}</small>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {!shown.length && (
        <section className="card empty-card">
          <b>{q ? "No matches" : "No exercises yet"}</b>
          <p className="muted">
            {q
              ? "Try another name or a muscle, like “chest”."
              : "Log a workout in Today and each exercise appears here with its picture."}
          </p>
        </section>
      )}
    </>
  );
}
