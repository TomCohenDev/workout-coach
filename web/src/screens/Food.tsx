import { useEffect, useState, type FormEvent } from "react";
import {
  addDays,
  api,
  timeZone,
  mock,
  pretty,
  MICROS,
  type FoodDay,
  type FoodItem,
  type MealKind,
  type MealRow,
  type Micro,
  type Targets,
  type Totals,
} from "../api";

const media = (p: string) => (mock || p.startsWith("data:") || p.startsWith("blob:") ? p : "/media/" + p);
const MEALS: (MealKind | null)[] = ["breakfast", "pre-workout", "lunch", "post-workout", "snack", "dinner", null];
const mealName = (m: MealKind | null) => (m ? m.charAt(0).toUpperCase() + m.slice(1) : "Other");
const microInfo: Record<Micro, [string, string]> = {
  saturated_fat_g: ["Saturated fat", "g"],
  sugar_g: ["Sugar", "g"],
  sodium_mg: ["Sodium", "mg"],
  potassium_mg: ["Potassium", "mg"],
  calcium_mg: ["Calcium", "mg"],
  magnesium_mg: ["Magnesium", "mg"],
  iron_mg: ["Iron", "mg"],
  zinc_mg: ["Zinc", "mg"],
  vitamin_c_mg: ["Vitamin C", "mg"],
  vitamin_d_ug: ["Vitamin D", "µg"],
  vitamin_b12_ug: ["Vitamin B12", "µg"],
  omega3_g: ["Omega-3", "g"],
};
/** Rounds for display: whole numbers when large, one decimal when small. */
const n = (v: number) => (Math.abs(v) >= 20 ? Math.round(v).toLocaleString("en-US") : String(+v.toFixed(1)));
const time = (iso: string) =>
  new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z").toLocaleTimeString("en-GB", {
    timeZone: timeZone(),
    hour: "2-digit",
    minute: "2-digit",
  });

function KcalRing({ eaten, target }: { eaten: number; target: number }) {
  const r = 48,
    c = 2 * Math.PI * r,
    part = Math.min(1, eaten / (target || 1)),
    over = eaten > target * 1.1;
  return (
    <svg className={"kcal-ring" + (over ? " over" : part >= 0.9 ? " full" : "")} viewBox="0 0 120 120" role="img" aria-label={`${Math.round(eaten)} of ${target} kcal`}>
      <circle cx="60" cy="60" r={r} className="track" />
      <circle
        cx="60"
        cy="60"
        r={r}
        className="fill"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - part)}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="58" className="big">
        {Math.round(eaten).toLocaleString("en-US")}
      </text>
      <text x="60" y="78" className="small">
        of {target.toLocaleString("en-US")} kcal
      </text>
    </svg>
  );
}

function Macro({
  label,
  got,
  target,
  tone,
  hero = false,
  goal = false,
}: {
  label: string;
  got: number;
  target: number;
  tone: "cyan" | "soft";
  hero?: boolean;
  /** Reaching or passing it is good (protein, fiber): no "over" warning. */
  goal?: boolean;
}) {
  const left = target - got,
    pct = Math.min(100, (100 * got) / (target || 1));
  return (
    <div className={"macro" + (hero ? " hero-macro" : "")}>
      <div className="macro-head">
        <span>{label}</span>
        <span className="macro-num">
          <b>{n(got)}</b> / {n(target)} g
        </span>
      </div>
      <div className={"bar " + tone} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={target} aria-valuenow={got}>
        <i style={{ width: pct + "%" }} />
      </div>
      <small className={left < 0 ? (goal ? "goal-note" : "over-note") : ""}>
        {left > 0 ? n(left) + " g left" : goal ? "Target reached ✓" : left === 0 ? "On target" : n(-left) + " g over"}
      </small>
    </div>
  );
}

function Micros({ totals, targets, short, over }: { totals: Totals; targets: Targets; short: string[]; over: string[] }) {
  return (
    <div className="micro-block">
      <div className="card-head">
        <h3>Micronutrients</h3>
        <small>
          {short.filter((k) => (MICROS as readonly string[]).includes(k)).length
            ? short.filter((k) => (MICROS as readonly string[]).includes(k)).length + " low"
            : "All on track"}
          {over.length ? " · " + over.length + " over" : ""}
        </small>
      </div>
      <ul className="micros">
        {MICROS.map((k) => {
          const got = totals.micros[k] ?? 0,
            target = targets.micros[k] ?? 0,
            limit = targets.limits.includes(k),
            [name, unit] = microInfo[k],
            isOver = over.includes(k),
            isShort = short.includes(k),
            pct = Math.min(100, (100 * got) / (target || 1));
          return (
            <li key={k} className={(limit ? "limit" : "") + (isOver ? " is-over" : "") + (isShort ? " is-short" : "")}>
              <div className="micro-head">
                <span className="micro-name">{name}</span>
                {isShort && <em className="flag">low</em>}
                {isOver && <em className="flag over">over</em>}
              </div>
              <div className="micro-bar" role="meter" aria-label={name + (limit ? " (limit)" : "")} aria-valuemin={0} aria-valuemax={target} aria-valuenow={got}>
                <i style={{ width: pct + "%" }} />
                {limit && <span className="ceiling" title="Limit" />}
              </div>
              <small className="micro-num">
                <b>{n(got)}</b> / {n(target)} {unit}
                {limit ? " max" : ""}
              </small>
            </li>
          );
        })}
      </ul>
      <small className="hint">Saturated fat, sugar and sodium are limits: stay under the line. Estimates from your meals.</small>
    </div>
  );
}

function ItemEditor({ item, done }: { item: FoodItem; done: () => void }) {
  const [error, fail] = useState(""),
    [arm, setArm] = useState(false),
    [busy, wait] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data: Record<string, unknown> = {};
    const amount = String(f.get("amount") ?? "").trim();
    if (amount !== (item.amount ?? "")) data.amount = amount;
    for (const k of ["kcal", "protein_g", "carbs_g", "fat_g"] as const) {
      const v = Number(f.get(k));
      if (f.get(k) !== "" && !Number.isNaN(v) && v !== item[k]) data[k] = v;
    }
    if (!Object.keys(data).length) return done();
    wait(true);
    try {
      await api.editFoodItem(item.id, data);
      done();
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
      wait(false);
    }
  }
  async function remove() {
    if (!arm) return setArm(true);
    wait(true);
    try {
      await api.deleteFoodItem(item.id);
      done();
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
      wait(false);
    }
  }
  return (
    <form className="item-editor" onSubmit={save}>
      <label className="wide">
        Amount
        <input name="amount" dir="auto" defaultValue={item.amount ?? ""} placeholder="e.g. 200 g" />
      </label>
      {(
        [
          ["kcal", "kcal"],
          ["protein_g", "Protein g"],
          ["carbs_g", "Carbs g"],
          ["fat_g", "Fat g"],
        ] as const
      ).map(([k, label]) => (
        <label key={k}>
          {label}
          <input name={k} type="number" inputMode="decimal" min="0" step="any" defaultValue={item[k]} />
        </label>
      ))}
      <div className="editor-actions">
        <button type="button" className={"ghost small" + (arm ? " danger" : "")} disabled={busy} onClick={remove}>
          {arm ? "Tap again to delete" : "Delete"}
        </button>
        <button type="button" className="ghost small" disabled={busy} onClick={done}>
          Cancel
        </button>
        <button className="primary small" disabled={busy}>
          Save
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function Meal({ meal, changed }: { meal: MealRow; changed: () => void }) {
  const [open, setOpen] = useState<number>();
  return (
    <section className="card meal">
      <div className="meal-head">
        {meal.photo_path && (
          <a className="meal-photo" href={media(meal.photo_path)} target="_blank" rel="noreferrer" aria-label="Open meal photo">
            <img src={media(meal.photo_path)} alt="" loading="lazy" />
          </a>
        )}
        <div className="meal-title">
          <b>{mealName(meal.meal)}</b>
          <small>
            {time(meal.created_at)}
            {meal.note ? " · " + meal.note : ""}
          </small>
        </div>
        <div className="meal-total">
          <b>{n(meal.totals.kcal)}</b>
          <small>kcal · {n(meal.totals.protein_g)} g protein</small>
        </div>
      </div>
      <ul className="food-items">
        {meal.items.map((it) => (
          <li key={it.id}>
            <button className="food-item" aria-expanded={open === it.id} onClick={() => setOpen(open === it.id ? undefined : it.id)}>
              {it.picture ? (
                <img className="food-pic" src={(mock ? "" : "/media/") + it.picture} alt="" width={36} height={36} loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
              ) : (
                <span className="food-pic empty" aria-hidden="true" />
              )}
              <span className="food-name" dir="auto">
                {it.name}
                {it.amount && <small> · {it.amount}</small>}
              </span>
              <span className="food-nums">
                {n(it.kcal)} kcal · <b>{n(it.protein_g)} g</b>
              </span>
            </button>
            {open === it.id && (
              <ItemEditor
                key={it.id}
                item={it}
                done={() => {
                  setOpen(undefined);
                  changed();
                }}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function WeekBars({
  today,
  selected,
  pick,
  version,
}: {
  today: string;
  selected: string;
  pick: (d: string) => void;
  version: unknown;
}) {
  const [data, set] = useState<Awaited<ReturnType<typeof api.foodDays>>>();
  useEffect(() => {
    api.foodDays(addDays(today, -6), today).then(set).catch(() => {});
  }, [today, version]);
  if (!data) return null;
  const t = data.targets;
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const h = (v: number, max: number) => Math.min(125, (100 * v) / (max || 1)) * 0.8 + "%";
  return (
    <section className="card week-food">
      <div className="card-head">
        <h2>Last 7 days</h2>
        <small className="legend">
          <i className="k-kcal" /> kcal <i className="k-protein" /> protein
        </small>
      </div>
      <ol className="food-days">
        {days.map((d) => {
          const day = data.days.find((x) => x.date === d)?.totals;
          return (
            <li key={d}>
              <button
                aria-pressed={d === selected}
                aria-label={pretty(d) + (day ? `: ${Math.round(day.kcal)} kcal, ${Math.round(day.protein_g)} g protein` : ": nothing logged")}
                onClick={() => pick(d)}
              >
                <span className="cols" aria-hidden="true">
                  <span className="goal-line" />
                  <i className="kcal" style={{ height: day ? h(day.kcal, t.kcal) : "0" }} />
                  <i className="protein" style={{ height: day ? h(day.protein_g, t.protein_g) : "0" }} />
                </span>
                <small>{new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "narrow" })}</small>
              </button>
            </li>
          );
        })}
      </ol>
      <small className="hint">The line is your daily target.</small>
    </section>
  );
}

/** Food: one day's totals against targets, micronutrients, meals; the last 7 days. */
export function Food({
  today,
  todayDay,
  reloadToday,
  ask,
  eatToday,
  estimating,
}: {
  today: string;
  todayDay?: FoodDay;
  reloadToday: () => void;
  ask: (text: string) => void;
  eatToday?: string[];
  estimating: boolean;
}) {
  const [date, setDate] = useState(today),
    [other, setOther] = useState<FoodDay>(),
    [error, fail] = useState(""),
    [version, bump] = useState(0);
  const isToday = date === today;
  useEffect(() => {
    if (isToday) return;
    setOther(undefined);
    api.food(date).then(setOther).catch((e) => fail(e.message));
  }, [date, version]);
  const day = isToday ? todayDay : other;
  const changed = () => {
    bump((v) => v + 1);
    if (isToday) reloadToday();
  };
  const label = isToday ? "Today" : date === addDays(today, -1) ? "Yesterday" : pretty(date);
  const byMeal = MEALS.map((k) => ({ k, meals: day?.meals.filter((m) => (m.meal ?? null) === k) ?? [] })).filter(
    (g) => g.meals.length,
  );
  return (
    <div className="food">
      <div className="week-nav">
        <button className="ghost icon" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>
          ‹
        </button>
        <span>
          <b>{label}</b>
          {!isToday && date !== addDays(today, -1) ? null : <small>{pretty(date)}</small>}
        </span>
        <button className="ghost icon" aria-label="Next day" disabled={isToday} onClick={() => setDate(addDays(date, 1))}>
          ›
        </button>
      </div>
      {!day ? (
        <p className="empty" dir="auto">
          {error || "Loading food…"}
        </p>
      ) : (
        <div className="food-grid">
          {isToday && estimating && (
            <section className="card estimating">
              <p className="analysing" role="status">
                <span className="typing" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                Looking at your photos… if it's food, it shows up here in a moment.
              </p>
            </section>
          )}
          <section className="card food-hero">
            <KcalRing eaten={day.totals.kcal} target={day.targets.kcal} />
            <div className="macros">
              <Macro label="Protein" got={day.totals.protein_g} target={day.targets.protein_g} tone="cyan" hero goal />
              <Macro label="Carbs" got={day.totals.carbs_g} target={day.targets.carbs_g} tone="soft" />
              <Macro label="Fat" got={day.totals.fat_g} target={day.targets.fat_g} tone="soft" />
              <Macro label="Fiber" got={day.totals.fiber_g} target={day.targets.fiber_g} tone="soft" goal />
            </div>
            {isToday && (
              <button
                className="primary wide"
                onClick={() => ask("What should I eat for the rest of today to hit my targets?")}
              >
                What should I eat?
              </button>
            )}
            <Micros totals={day.totals} targets={day.targets} short={day.short} over={day.over} />
            {day.targets.source === "coach" && <small className="hint">Targets set by your coach.</small>}
          </section>
          {isToday && !!eatToday?.length && (
            <section className="card coach-food">
              <div className="card-head">
                <h2>Coach suggests</h2>
              </div>
              <ul className="points next">
                {eatToday.map((t, i) => (
                  <li key={i} dir="auto">
                    {t}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <WeekBars today={today} selected={date} pick={setDate} version={[version, todayDay]} />
          <div className="meals">
            <div className="section-head">
              <h2>Meals</h2>
              {!!day.meals.length && <small>Tap a food to fix it</small>}
            </div>
            {!day.meals.length && !(isToday && estimating) && (
              <section className="card empty-card">
                <b>Nothing logged {isToday ? "yet" : "this day"}</b>
                <p className="muted">
                  Tell your coach what you ate, like “2 eggs, toast and a coffee”, or tap + → Food photo and snap your
                  plate.
                </p>
              </section>
            )}
            {byMeal.map((g) => g.meals.map((m) => <Meal key={m.id} meal={m} changed={changed} />))}
          </div>
        </div>
      )}
    </div>
  );
}
