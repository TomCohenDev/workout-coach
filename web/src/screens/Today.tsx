import { useEffect, useState } from "react";
import { api, type FoodDay, type Profile, type TodayData } from "../api";
import { DayReview } from "../components/DayReview";
import { Plan } from "./Coach";
import { LogCard } from "../components/LogCard";
import { GoalCard, WeekCard, kg } from "../components/Meters";
export function Today({
  data,
  open,
  refresh,
  week,
  days,
  profile,
  food,
}: {
  food?: FoodDay;
  data: TodayData;
  open: (id: number) => void;
  refresh: () => void;
  week: string;
  days: string[];
  profile?: Partial<Profile>;
}) {
  const sets = data.sessions.flatMap((group) => group.sets);
  const [reviewing, setReviewing] = useState(false),
    [reviewError, failReview] = useState("");
  // A review takes 1-2 minutes: refresh every 5 s until it arrives (give up after 4 minutes).
  useEffect(() => {
    if (!reviewing || data.review) {
      if (data.review) setReviewing(false);
      return;
    }
    const t = setInterval(refresh, 5000),
      stop = setTimeout(() => {
        setReviewing(false);
        failReview("The review is taking longer than usual. It will appear here when it's ready.");
      }, 240000);
    return () => {
      clearInterval(t);
      clearTimeout(stop);
    };
  }, [reviewing, !!data.review]);
  const volume = sets.reduce(
    (total, s) =>
      total + (s.reps ?? 0) * (s.weight_kg ?? s.added_weight_kg ?? 0),
    0,
  );
  return (
    <div className="today">
      <div className="area-plan">
        {data.report ? (
          <Plan report={data.report} logged={data.sessions} />
        ) : (
          <section className="card plan">
            <div className="plan-head">
              <div>
                <small className="kicker">Today’s plan</small>
                <h2>{sets.length ? "Open workout" : "No plan yet"}</h2>
              </div>
            </div>
            <p className="muted">
              {data.coachRunning
                ? "Your coach is writing today’s plan. It shows up here in a few minutes."
                : "Log any workout below. Ask for a plan in the Coach tab."}
            </p>
          </section>
        )}
      </div>
      {data.review && (
        <div className="area-review">
          <DayReview review={data.review} date={data.date} />
        </div>
      )}
      <div className="area-log">
        {!!sets.length && (
        <section className="card summary" aria-label="Today so far">
          {[
            [sets.length, sets.length === 1 ? "set" : "sets"],
            [kg(volume), "kg volume"],
            [data.sessions.length, data.sessions.length === 1 ? "exercise" : "exercises"],
          ].map(([n, label]) => (
            <div key={label}>
              <b className="hero-number">{n}</b>
              <small>{label}</small>
            </div>
          ))}
        </section>
        )}
        <div className="section-head">
          <h2>Logged today</h2>
          {!!data.sessions.length && (
            <small>Tap a lift for its history</small>
          )}
        </div>
        {data.sessions.length ? (
          <>
            <LogCard groups={data.sessions} open={open} refresh={refresh} />
            {!data.review && (
              <div className="review-cta">
                {reviewing ? (
                  <p className="analysing" role="status">
                    <span className="typing" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    Reviewing today… this takes a minute or two.
                  </p>
                ) : (
                  <>
                    <small>Your coach reviews the day at 21:00.</small>
                    <button
                      className="ghost small"
                      onClick={async () => {
                        failReview("");
                        try {
                          await api.requestReview();
                          setReviewing(true);
                        } catch (e) {
                          failReview(e instanceof Error ? e.message : String(e));
                        }
                      }}
                    >
                      Review today now
                    </button>
                  </>
                )}
                {reviewError && (
                  <p className="notice warn" role="status">
                    {reviewError}
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <section className="card empty-card">
            <b>Nothing logged yet</b>
            <p className="muted">
              Tap the mic and say what you did, or type it below.
            </p>
            <p className="example" dir="auto">
              “Bench press, 100 kilos, three sets of five.”
            </p>
          </section>
        )}
      </div>
      <div className="area-side">
        {food && (
          <a className="card food-line" href="#Food" aria-label="Food today: open Food">
            <span className="food-line-head">
              <b>Food today</b>
              <small>Open ›</small>
            </span>
            {(
              [
                ["kcal", food.totals.kcal, food.targets.kcal, "kcal", "soft"],
                ["Protein", food.totals.protein_g, food.targets.protein_g, "g", "cyan"],
              ] as const
            ).map(([label, got, target, unit, tone]) => (
              <span className="food-line-row" key={label}>
                <span>{label}</span>
                <span className={"bar " + tone}>
                  <i style={{ width: Math.min(100, (100 * got) / (target || 1)) + "%" }} />
                </span>
                <small>
                  <b>{Math.round(got).toLocaleString("en-US")}</b> / {Math.round(target).toLocaleString("en-US")} {unit}
                </small>
              </span>
            ))}
          </a>
        )}
        <WeekCard start={week} days={days} target={profile?.days_per_week} />
        <GoalCard profile={profile} />
      </div>
    </div>
  );
}

