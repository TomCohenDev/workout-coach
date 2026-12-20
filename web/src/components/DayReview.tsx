import { pretty, type Review } from "../api";
import { Markdown } from "./Markdown";
import { PictureStrip, Thumb, find } from "./Pictures";

const verdicts = { great: "Great day", solid: "Solid day", off: "Off day" };

/** "1×5 · 95 kg, then 3×8-10 · 80 kg" → [["1×5", "95 kg"], ["3×8–10", "80 kg"]] (en dash in ranges). */
function planParts(plan: string) {
  return plan
    .split(/,?\s*\bthen\b\s*/i)
    .map((group) =>
      group
        .split(/\s*·\s*/)
        .map((p) => p.trim().replace(/(\d)\s*-\s*(\d)/g, "$1–$2"))
        .filter(Boolean),
    )
    .filter((g) => g.length);
}

function Plan({ plan }: { plan: string }) {
  const groups = planParts(plan);
  return (
    <span className="plan-chips" aria-label={plan}>
      {groups.map((g, i) => (
        <span key={i} className="plan-group">
          {i > 0 && <span className="then">then</span>}
          {g.map((part, j) => (
            <b key={j} className="plan-chip">
              {part}
            </b>
          ))}
        </span>
      ))}
    </span>
  );
}

/** The coach's evening review of a training day. `bare` drops the card (inside the Coach timeline). */
export function DayReview({ review, bare = false, date }: { review: Review; bare?: boolean; date?: string }) {
  const next = review.next ?? [];
  const body = (
    <>
      <div className="review-head">
        <div className="review-top">
          <span className={"verdict " + review.verdict}>{verdicts[review.verdict] || review.verdict}</span>
          {date && <small>{pretty(date)}</small>}
        </div>
        <h3 dir="auto">{review.headline}</h3>
      </div>
      {!!review.went_well?.length && (
        <section className="review-section">
          <h4>Went well</h4>
          <ul className="checklist">
            {review.went_well.map((t, i) => (
              <li key={i} dir="auto">
                <Markdown text={t} pictures={review.pictures} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {(!!next.length || !!review.adjust_next_time?.length) && (
        <section className="review-section">
          <h4>Next time</h4>
          {next.length ? (
            <>
              <ul className="next-list">
                {next.map((n, i) => {
                  const pic = find(review.pictures, n.exercise);
                  return (
                    <li key={i}>
                      <span className="next-thumb">{pic?.image_path && <Thumb name={n.exercise} pic={pic} />}</span>
                      <div className="next-body">
                        <b className="next-name" dir="auto">
                          {n.exercise}
                        </b>
                        <Plan plan={n.plan} />
                        {n.why && (
                          <small className="next-why" dir="auto">
                            {n.why}
                          </small>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {!!review.adjust_next_time?.length && (
                <ul className="small-bullets">
                  {review.adjust_next_time.map((t, i) => (
                    <li key={i} dir="auto">
                      <Markdown text={t} pictures={review.pictures} />
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            // Older reviews: the lines as written, plus the picture strip.
            <>
              <ul className="points next-time">
                {review.adjust_next_time.map((t, i) => (
                  <li key={i} dir="auto">
                    <Markdown text={t} pictures={review.pictures} />
                  </li>
                ))}
              </ul>
              {!!review.adjust_exercises?.length && (
                <PictureStrip names={review.adjust_exercises} pictures={review.pictures} />
              )}
            </>
          )}
        </section>
      )}
      {!!review.nutrition?.length && (
        <section className="review-section">
          <h4>Nutrition</h4>
          <ul className="small-bullets food-bullets">
            {review.nutrition.map((t, i) => (
              <li key={i} dir="auto">
                <Markdown text={t} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!review.exercises?.length && (
        <details className="per-exercise">
          <summary>Per exercise ({review.exercises.length})</summary>
          <ul className="ex-notes">
            {review.exercises.map((e, i) => (
              <li key={i}>
                <Thumb name={e.name} pic={find(review.pictures, e.name)} />
                <span>
                  <b dir="auto">{e.name}</b>
                  <small dir="auto">{e.note}</small>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
  return bare ? <div className="day-review bare">{body}</div> : <section className="card day-review">{body}</section>;
}
