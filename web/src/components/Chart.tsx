import { useState } from "react";
import { type Series } from "../api";
import { LineChart, shortDate } from "./LineChart";

/** Exercise progress: est. 1RM, best set or volume per session. */
export function Chart({ series }: { series: Series[] }) {
  const [metric, set] = useState(0);
  if (!series.length)
    return (
      <section className="card chart-card">
        <p className="empty">No sessions yet. Log this exercise to see a chart.</p>
      </section>
    );
  // Sets logged without reps have no 1RM: chart the heaviest weight instead.
  const noReps = series.every((p) => !p.e1rm) && series.some((p) => (p.topKg ?? 0) > 0);
  const reps = !noReps && series.every((p) => !p.bestSet.weightKg);
  const names = noReps ? ["Top weight", "Volume"] : ["Est. 1RM", reps ? "Best reps" : "Best set", "Volume"];
  const values = series.map((p) =>
    noReps
      ? [p.topKg ?? 0, p.volume][metric] ?? 0
      : [p.e1rm, reps ? p.bestSet.reps : p.bestSet.weightKg, p.volume][metric],
  );
  const unit = !noReps && metric === 1 && reps ? "reps" : "kg";
  const last = values.at(-1)!,
    change = last - values[0];
  return (
    <section className="card chart-card">
      <div className="segmented" role="group" aria-label="Chart metric">
        {names.map((m, i) => (
          <button key={m} aria-pressed={i === metric} onClick={() => set(i)}>
            {m}
          </button>
        ))}
      </div>
      <div className="chart-head">
        <span className="hero-number">
          {last.toLocaleString("en-US")}
          <small>
            {unit}
            {metric === 1 && !reps ? " × " + series.at(-1)!.bestSet.reps : ""}
          </small>
        </span>
        {values.length > 1 && (
          <small className={"delta " + (change > 0 ? "up" : change < 0 ? "down" : "")}>
            {(change > 0 ? "+" : "") + +change.toFixed(1)} {unit} since{" "}
            {shortDate(series[0].date)}
          </small>
        )}
      </div>
      <LineChart
        points={series.map((p, i) => ({ date: p.date, value: values[i] }))}
        unit={unit}
        label={names[metric] + " by session"}
      />
    </section>
  );
}
