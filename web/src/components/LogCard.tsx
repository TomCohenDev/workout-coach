import { useState, useEffect, useRef } from "react";
import { api, localDate, pretty, type Group, type SetRow, type PR } from "../api";
import { ExerciseImage } from "./ExerciseImage";
export function describe(s: SetRow) {
  if (s.duration_s) return s.duration_s + " sec";
  return (
    s.reps +
    (s.weight_kg
      ? " × " + s.weight_kg + " kg"
      : s.added_weight_kg
        ? " × +" + s.added_weight_kg + " kg"
        : " reps")
  );
}
export function summary(sets: SetRow[]) {
  const runs: { label: string; n: number }[] = [];
  for (const s of sets) {
    const label = describe(s),
      last = runs.at(-1);
    if (last?.label === label) last.n++;
    else runs.push({ label, n: 1 });
  }
  return runs.map((r) => (r.n > 1 ? r.n + " × " : "") + r.label).join("  ·  ");
}
function Edit({ s, done }: { s: SetRow; done: () => void }) {
  const [error, set] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <form
      ref={form}
      className="edit"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        try {
          await api.edit(s.id, {
            duration_s: data.has("seconds")
              ? Number(data.get("seconds"))
              : undefined,
            reps: data.has("reps") ? Number(data.get("reps")) : undefined,
            weight_kg: data.has("kg") ? Number(data.get("kg")) : undefined,
          });
          done();
        } catch (e) {
          set(String(e));
        }
      }}
    >
      {s.duration_s ? (
        <>
          <label>
            Seconds
            <input
              name="seconds"
              type="number"
              required
              min="1"
              defaultValue={s.duration_s}
            />
          </label>
          <button className="primary">Save</button>
        </>
      ) : (
        <>
          <label>
            Reps
            <input
              name="reps"
              type="number"
              required
              min="1"
              defaultValue={s.reps ?? 1}
            />
          </label>
          {s.weight_kg != null && (
            <label>
              Kg
              <input
                name="kg"
                type="number"
                min="0"
                step="any"
                required
                defaultValue={s.weight_kg}
              />
            </label>
          )}
          <button className="primary">Save</button>
        </>
      )}
      <button type="button" className="ghost" onClick={done}>
        Close
      </button>
      {error && (
        <span className="error" dir="auto" role="alert">
          {error}
        </span>
      )}
    </form>
  );
}
export function LogCard({
  groups,
  open,
  refresh,
  prs = [],
  undo,
  date,
}: {
  groups: Group[];
  open: (id: number) => void;
  refresh: () => void;
  prs?: PR[];
  undo?: () => void;
  date?: string;
}) {
  const [edit, set] = useState<number>();
  return (
    <section className={"card log" + (undo ? " confirm" : "")}>
      {undo && (
        <div className="saved">
          <span>
            <i aria-hidden="true">✓</i> Saved
            {date && date !== localDate() ? " for " + pretty(date) : ""}
          </span>
          <button className="ghost" onClick={undo}>
            Undo
          </button>
        </div>
      )}
      {groups.map(({ exercise: ex, sets }, i) => {
        const volume = sets.reduce(
          (n, s) => n + (s.reps ?? 0) * (s.weight_kg ?? s.added_weight_kg ?? 0),
          0,
        );
        const pr = prs.some((p) => p.exerciseId === ex.id);
        return (
          <div className="entry" key={i}>
            <div className="row">
              <button
                className="liftPhoto"
                onClick={() => open(ex.id)}
                aria-label={"Open " + ex.name_en}
              >
                <ExerciseImage ex={ex} />
              </button>
              <div className="entry-body">
                <div className="entry-title">
                  <b dir="auto">{ex.name_en}</b>
                  {pr && <strong className="pr">PR</strong>}
                </div>
                <small>
                  {sets.length} {sets.length === 1 ? "set" : "sets"}
                  {volume ? " · " + Math.round(volume).toLocaleString("en-US") + " kg" : ""}
                </small>
                <div className="chips">
                  {sets.map((s) => (
                    <span key={s.id}>
                      {s.weight_kg ? s.weight_kg + " kg × " + s.reps : describe(s)}
                    </span>
                  ))}
                </div>
              </div>
              <button
                className="ghost small"
                aria-expanded={sets.some((s) => s.id === edit)}
                onClick={() =>
                  set(sets.some((s) => s.id === edit) ? undefined : sets[0]?.id)
                }
              >
                Edit
              </button>
            </div>
            {sets.some((s) => s.id === edit) && (
              <div className="editor">
                <div className="sets" role="group" aria-label="Choose a set">
                  {sets.map((s, j) => (
                    <button
                      key={s.id}
                      aria-pressed={s.id === edit}
                      onClick={() => set(s.id)}
                    >
                      Set {j + 1} · {describe(s)}
                    </button>
                  ))}
                </div>
                <Edit
                  key={edit}
                  s={sets.find((s) => s.id === edit)!}
                  done={() => {
                    set(undefined);
                    refresh();
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
