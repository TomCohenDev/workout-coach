import { addDays, localDate } from "../api";
export function WeekStrip({ start, days }: { start: string; days: string[] }) {
  const today = localDate();
  return (
    <ol className="week">
      {["S", "M", "T", "W", "T", "F", "S"].map((name, i) => {
        const d = addDays(start, i),
          trained = days.includes(d);
        return (
          <li
            key={d}
            className={(trained ? "trained" : "") + (d > today ? " future" : "")}
            aria-current={d === today ? "date" : undefined}
            aria-label={
              new Date(d).toLocaleDateString("en-GB", {
                timeZone: "UTC",
                weekday: "long",
                day: "numeric",
              }) + (trained ? ", trained" : "")
            }
          >
            <span aria-hidden="true">{name}</span>
            <b aria-hidden="true">{Number(d.slice(-2))}</b>
          </li>
        );
      })}
    </ol>
  );
}
