import { useEffect, useState } from "react";
import { api, type Detail } from "../api";
import { Photo } from "../components/ChatBox";
import { Chart } from "../components/Chart";
import { ExerciseImage } from "../components/ExerciseImage";
import { summary } from "../components/LogCard";
import { kg } from "../components/Meters";
export function ExerciseDetail({
  id,
  refresh,
}: {
  id: number;
  refresh: () => void;
}) {
  const [data, set] = useState<Detail>(),
    [edit, toggle] = useState(false),
    [status, show] = useState("");
  function reload() {
    api
      .detail(id)
      .then(set)
      .catch((e) => show(e.message));
  }
  useEffect(reload, [id]);
  if (!data)
    return (
      <p className="empty" dir="auto">
        {status || "Loading exercise…"}
      </p>
    );
  const { exercise: ex, sets, series } = data;
  const weighted = series.some((p) => p.bestSet.weightKg);
  const top = series.reduce<(typeof series)[number] | undefined>(
    (a, p) => (!a || p.e1rm > a.e1rm || (!weighted && p.bestSet.reps > a.bestSet.reps) ? p : a),
    undefined,
  );
  const timed = ex.kind === "timed";
  // Logged without reps: show the heaviest weight (and longest hold) instead of an empty 1RM.
  const noReps = series.length > 0 && series.every((p) => !p.e1rm) && series.some((p) => (p.topKg ?? 0) > 0 || (p.bestSeconds ?? 0) > 0);
  const topKg = series.reduce((m, p) => Math.max(m, p.topKg ?? 0), 0);
  const bestSec = series.reduce((m, p) => Math.max(m, p.bestSeconds ?? 0), 0);
  return (
    <div className="detail">
      <div className="detail-head">
        <div className="hero">
          <ExerciseImage ex={ex} />
        </div>
        <div className="detail-title">
          <h1 dir="auto">{ex.name_en}</h1>
          <small className="subline">
            {[ex.muscles?.join(", "), ex.equipment].filter(Boolean).join(" · ")}
            {ex.name_he && (
              <>
                {" · "}
                <bdi>{ex.name_he}</bdi>
              </>
            )}
          </small>
          <div className="actions">
            <Photo
              id={id}
              done={(s) => {
                show(s);
                reload();
                refresh();
              }}
            />
            <button className="ghost" onClick={() => toggle(!edit)}>
              {edit ? "Cancel" : "Rename"}
            </button>
          </div>
        </div>
      </div>
      {edit && (
        <form
          className="rename"
          onSubmit={async (e) => {
            e.preventDefault();
            const name = String(
              new FormData(e.currentTarget).get("name"),
            ).trim();
            if (!name) return;
            try {
              await api.rename(id, { name_en: name });
              toggle(false);
              reload();
              refresh();
            } catch (e) {
              show(String(e));
            }
          }}
        >
          <input
            dir="auto"
            name="name"
            aria-label="Exercise name"
            required
            defaultValue={ex.name_en}
          />
          <button className="primary">Save</button>
        </form>
      )}
      {status && (
        <p className="notice" role="status" dir="auto">
          {status}
        </p>
      )}
      <section className="card tiles detail-tiles" aria-label="Bests">
        <div>
          <small>{noReps ? (timed && bestSec ? "Best hold" : "Top weight") : weighted ? "Best est. 1RM" : timed ? "Best hold" : "Best reps"}</small>
          <span className="hero-number">
            {noReps ? (timed && bestSec ? bestSec : topKg) : top ? (weighted ? top.e1rm : top.bestSet.reps) : "–"}
            <small>{noReps ? (timed && bestSec ? "sec" : "kg") : weighted ? "kg" : timed ? "sec" : "reps"}</small>
          </span>
          {noReps && <small className="muted">Reps not logged — add them to get a 1RM</small>}
        </div>
        <div>
          <small>Best set</small>
          <span className="hero-number">
            {noReps
              ? topKg + " × ?"
              : top
                ? weighted
                  ? top.bestSet.weightKg + "×" + top.bestSet.reps
                  : top.bestSet.reps
                : "–"}
            {(noReps || (top && weighted)) && <small>kg</small>}
          </span>
        </div>
        <div>
          <small>Sessions</small>
          <span className="hero-number">{series.length}</span>
        </div>
      </section>
      <Chart series={series} />
      <section className="card history">
        <div className="card-head">
          <h2>History</h2>
          <small>{series.length} sessions</small>
        </div>
        {series.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Sets</th>
                  <th scope="col" className="num">
                    {noReps ? "Top kg" : weighted ? "1RM" : "Best"}
                  </th>
                  <th scope="col" className="num">
                    Volume
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...series].reverse().map((p) => {
                  const rows = sets.filter((s) => s.date === p.date);
                  const isTop = p === top;
                  return (
                    <tr key={p.date} className={isTop ? "top" : ""}>
                      <td>
                        {new Date(p.date).toLocaleDateString("en-GB", {
                          timeZone: "UTC",
                          day: "numeric",
                          month: "short",
                        })}
                      </td>
                      <td className="sets-cell">
                        {summary(rows) ||
                          p.bestSet.reps + " × " + p.bestSet.weightKg + " kg"}
                      </td>
                      <td className="num">
                        {noReps ? p.topKg || "–" : weighted ? p.e1rm : p.bestSet.reps}
                      </td>
                      <td className="num">{p.volume ? kg(p.volume) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">No sessions logged for this exercise yet.</p>
        )}
        {!sets.some((s) => s.date) &&
          sets.map((s) => (
            <p key={s.id}>
              {s.created_at.slice(0, 10)} · {summary([s])}
            </p>
          ))}
      </section>
    </div>
  );
}
