import { useState } from "react";
import {
  api,
  timeZone,
  type Group,
  type HistoryRow,
  type Review,
  type ReviewRow,
  type Report,
  type Source,
  type ReportRow,
} from "../api";
import { Ring, loggedFor } from "../components/Meters";
import { DayReview } from "../components/DayReview";
import { PictureStrip, Thumb, find } from "../components/Pictures";
export function Sources({ items }: { items: Source[] }) {
  return items.map(
    (s) =>
      /^https?:\/\//i.test(s.url) && (
        <a
          key={s.id}
          className="source"
          dir="auto"
          target="_blank"
          rel="noreferrer"
          href={s.url}
        >
          {s.title} ↗
        </a>
      ),
  );
}
/** Coach text arrives as short "• " pointer lines; show them as a tidy list. */
export function Lines({ text, items }: { text?: string; items?: string[] }) {
  const lines = (items ?? (text || "").split("\n"))
    .flatMap((l) => l.split("\n"))
    .map((l) => l.replace(/^\s*(?:[•\-*·]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
  if (!lines.length) return null;
  return (
    <ul className="coach-lines">
      {lines.map((l, i) => (
        <li key={i} dir="auto">
          {l}
        </li>
      ))}
    </ul>
  );
}
export function Plan({
  report,
  full = false,
  logged,
}: {
  report: Report;
  full?: boolean;
  /** Today's logged groups: when given, the plan shows what's done. */
  logged?: Group[];
}) {
  const { today: t, weekly: w } = report;
  const progress = logged
    ? t.exercises.map((ex) => loggedFor(ex.name, logged))
    : [];
  const done = progress.filter((n, i) => n >= t.exercises[i].sets).length;
  const fixes = report.fixes || [];
  return (
    <section className={"card plan" + (t.train ? "" : " rest")}>
      <div className="plan-head">
        <div>
          <small className="kicker">{t.train ? "Today’s plan" : "Rest day"}</small>
          <h2 dir="auto">{t.title}</h2>
        </div>
        {logged && t.train && !!t.exercises.length && (
          <Ring done={done} total={t.exercises.length} />
        )}
      </div>
      {!!t.exercises.length && (
        <ul className="plan-list">
          {t.exercises.map((ex, i) => {
            const n = progress[i] ?? 0,
              complete = !!logged && n >= ex.sets;
            return (
              <li key={i} className={complete ? "done" : n ? "started" : ""}>
                {logged && (
                  <span
                    className="check"
                    aria-label={
                      complete ? "Done" : n ? n + " of " + ex.sets + " sets" : "Not started"
                    }
                  >
                    {complete ? "✓" : ""}
                  </span>
                )}
                <span className="plan-num" aria-label={"Exercise " + (i + 1)}>{i + 1}</span>
                <Thumb name={ex.name} pic={find(report.pictures, ex.name)} />
                <span className="plan-name" dir="auto">
                  {ex.name}
                  {ex.part && <small className="plan-part">{ex.part}</small>}
                  {ex.note && <small dir="auto">{ex.note}</small>}
                </span>
                <span className="plan-target" dir="auto">
                  <span>
                    {ex.sets} × {ex.reps}
                    {ex.target_kg != null ? <em> · {ex.target_kg} kg</em> : null}
                  </span>
                  {logged && (
                    <span className="pips" aria-hidden="true">
                      {Array.from({ length: Math.min(ex.sets, 10) }, (_, j) => (
                        <i key={j} className={j < n ? "on" : ""} />
                      ))}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {t.why && (
        <div className="why">
          <h3>Why</h3>
          <Lines text={t.why} />
        </div>
      )}
      {full && (
        <>
          {!fixes.length && report.on_track && (
            <div className="on-track" role="status">
              <span className="check" aria-hidden="true">✓</span>
              <div>
                <b>On track</b>
                {report.on_track_note && (
                  <p dir="auto">{report.on_track_note}</p>
                )}
              </div>
            </div>
          )}
          {fixes.map((f, i) => (
            <div className="fix" key={i}>
              <h3 dir="auto">{f.title}</h3>
              <Lines text={f.detail} />
              {!!f.exercises?.length && (
                <PictureStrip names={f.exercises} pictures={report.pictures} />
              )}
            </div>
          ))}
          {!!report.progress?.length && (
            <div className="fix">
              <h3>Progress</h3>
              <Lines items={report.progress} />
            </div>
          )}
          {!!(report.nutrition?.notes?.length || report.nutrition?.eat_today?.length) && (
            <div className="fix food-notes">
              <h3>Food</h3>
              {!!report.nutrition?.notes?.length && <Lines items={report.nutrition.notes} />}
              {!!report.nutrition?.eat_today?.length && (
                <>
                  <h4>Eat today</h4>
                  <ul className="points next">
                    {report.nutrition.eat_today.map((t, i) => (
                      <li key={i} dir="auto">
                        {t}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          {w && (
            <div className="fix">
              <h3>Weekly review</h3>
              <Lines items={[w.summary, ...w.volume_notes, ...w.lift_trends]} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

const day = (d: string, o: Intl.DateTimeFormatOptions) =>
  new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
const time = (iso?: string) =>
  iso
    ? new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z").toLocaleTimeString(
        "en-GB",
        { timeZone: timeZone(), hour: "2-digit", minute: "2-digit" },
      )
    : "";

type Entry =
  | { date: string; kind: "daily" | "weekly"; content: Report }
  | { date: string; kind: "review"; content: Review };
// Within one day: the evening review first (newest), then the morning plan.
const order = { review: 0, weekly: 1, daily: 2 };
const verdictName = { great: "Great day", solid: "Solid day", off: "Off day" };

export function Coach({
  reports,
  reviews = [],
  earlier = [],
  refresh,
}: {
  reports: ReportRow[];
  reviews?: ReviewRow[];
  earlier?: HistoryRow[];
  refresh: () => void;
}) {
  const [status, set] = useState("");
  const sorted: Entry[] = [
    ...reports.map((r) => ({ date: r.date, kind: r.kind, content: r.content }) as Entry),
    ...reviews.map((r) => ({ date: r.date, kind: "review", content: r.content }) as Entry),
  ].sort((a, b) => b.date.localeCompare(a.date) || order[a.kind] - order[b.kind]);
  return (
    <>
      <div className="section-head first">
        <h2>Plans and reviews</h2>
        <button
          className="ghost small"
          disabled={status === "Requesting…"}
          onClick={async () => {
            set("Requesting…");
            try {
              await api.refresh();
              set("Advice requested. Check back in a few minutes.");
              refresh();
            } catch (e) {
              set(String(e));
            }
          }}
        >
          Refresh advice
        </button>
      </div>
      {status && (
        <p className="notice" role="status" dir="auto">
          {status}
        </p>
      )}
      {!sorted.length && (
        <section className="card empty-card">
          <b>No reports yet</b>
          <p className="muted">
            Your coach writes a plan each morning. Tap Refresh advice to get one now.
          </p>
        </section>
      )}
      <ol className="timeline">
        {sorted.map((entry, i) => {
          const { date, kind } = entry;
          const versions = earlier
            .filter((h) => h.date === date && h.kind === kind)
            .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
          if (entry.kind === "review") {
            const rv = entry.content;
            return (
              <li key={date + kind}>
                <details className="report review-entry" open={i === 0}>
                  <summary>
                    <span className="when" aria-hidden="true">
                      <small>{day(date, { weekday: "short" })}</small>
                      <b>{day(date, { day: "numeric" })}</b>
                    </span>
                    <span className="what">
                      <small>
                        Day review · {day(date, { day: "numeric", month: "short", weekday: "long" })}
                      </small>
                      <b dir="auto">{rv.headline}</b>
                    </span>
                    <span className="tag-col">
                      <span className={"verdict " + rv.verdict}>{verdictName[rv.verdict] || rv.verdict}</span>
                      {!!versions.length && <small>+{versions.length} earlier</small>}
                    </span>
                  </summary>
                  <DayReview review={rv} bare />
                  {versions.map((v, j) => (
                    <details className="earlier-version" key={j}>
                      <summary>
                        Earlier version{v.created_at ? " · " + time(v.created_at) : ""}
                      </summary>
                      {v.kind === "review" && <DayReview review={v.content} bare />}
                    </details>
                  ))}
                </details>
              </li>
            );
          }
          const content = entry.content;
          const fixes = content.fixes?.length || 0;
          return (
            <li key={date + kind}>
              <details className="report" open={i === 0}>
                <summary>
                  <span className="when" aria-hidden="true">
                    <small>{day(date, { weekday: "short" })}</small>
                    <b>{day(date, { day: "numeric" })}</b>
                  </span>
                  <span className="what">
                    <small>
                      {kind === "weekly" ? "Weekly review" : "Daily plan"} ·{" "}
                      {day(date, { day: "numeric", month: "short", weekday: "long" })}
                    </small>
                    <b dir="auto">{content.today?.title}</b>
                  </span>
                  <span className="tag-col">
                    {content.on_track && !fixes ? (
                      <span className="tag ok">On track</span>
                    ) : fixes ? (
                      <span className="tag">
                        {fixes} {fixes === 1 ? "fix" : "fixes"}
                      </span>
                    ) : null}
                    {!!versions.length && (
                      <small>
                        +{versions.length} earlier
                      </small>
                    )}
                  </span>
                </summary>
                <Plan report={content} full />
                {versions.map(
                  (v, j) =>
                    v.kind !== "review" && (
                      <details className="earlier-version" key={j}>
                        <summary>
                          Earlier version{v.created_at ? " · " + time(v.created_at) : ""}
                          <small dir="auto">{v.content.today?.title}</small>
                        </summary>
                        <Plan report={v.content} full />
                      </details>
                    ),
                )}
              </details>
            </li>
          );
        })}
      </ol>
    </>
  );
}
