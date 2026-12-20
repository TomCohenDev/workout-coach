import { useEffect, useId, useRef, useState } from "react";

/** One chart style for the whole app: cyan line with glow, dashed gridlines, 10 px axis labels, magenta last point. */
export type Point = { date: string; value: number };

export const shortDate = (d: string) =>
  new Date(d).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });

/** Round tick values for the y axis. */
function ticks(min: number, max: number) {
  if (max === min) {
    const pad = Math.max(1, Math.abs(max) * 0.05);
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / 3,
    mag = 10 ** Math.floor(Math.log10(raw)),
    step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const lo = Math.floor(min / step) * step,
    hi = Math.ceil(max / step) * step,
    out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(2));
  return out;
}

export function LineChart({
  points,
  unit,
  label,
  target,
  targetLabel = "Target",
  minHeight = 168,
}: {
  points: Point[];
  unit: string;
  label: string;
  /** A dashed magenta reference line (e.g. the goal weight). */
  target?: number;
  targetLabel?: string;
  minHeight?: number;
}) {
  const [width, measure] = useState(340);
  const box = useRef<SVGSVGElement>(null),
    fill = "fill-" + useId().replace(/:/g, "");
  // Draw at the real pixel width so labels keep one size on every screen.
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) =>
      measure(Math.max(240, Math.round(e.contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const values = points.map((p) => p.value);
  const ys = ticks(
    Math.min(...values, ...(target != null ? [target] : [])),
    Math.max(...values, ...(target != null ? [target] : [])),
  );
  const lo = ys[0],
    hi = ys.at(-1)!;
  const W = width,
    H = Math.round(Math.min(260, Math.max(minHeight, width * 0.42))),
    L = 40,
    R = 10,
    T = 10,
    B = 24;
  const x = (i: number) =>
    values.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (values.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - (v - lo) / (hi - lo || 1));
  const pts = values.map((v, i) => [x(i), y(v)] as const);
  const line = pts.map(([a, b]) => a.toFixed(1) + "," + b.toFixed(1)).join(" ");
  const area =
    `M${pts[0]?.[0]},${H - B} ` +
    pts.map(([a, b]) => `L${a},${b}`).join(" ") +
    ` L${pts.at(-1)?.[0]},${H - B} Z`;
  const xLabels = [...new Set([0, Math.floor((values.length - 1) / 2), values.length - 1])];
  return (
    <svg
      ref={box}
      className="chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label + ": " + values.join(", ") + " " + unit}
    >
      <defs>
        <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--cyan)" stopOpacity="0.28" />
          <stop offset="1" stopColor="var(--cyan)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {ys.map((v) => (
        <g key={v}>
          <line className="gridline" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
          <text className="axis" x={L - 6} y={y(v) + 3.5} textAnchor="end">
            {v.toLocaleString("en-US")}
          </text>
        </g>
      ))}
      {xLabels.map((i) => (
        <text
          key={i}
          className="axis"
          x={x(i)}
          y={H - 6}
          textAnchor={
            values.length === 1 ? "middle" : i === 0 ? "start" : i === values.length - 1 ? "end" : "middle"
          }
        >
          {shortDate(points[i].date)}
        </text>
      ))}
      {target != null && (
        <g className="target">
          <line x1={L} x2={W - R} y1={y(target)} y2={y(target)} />
          <text x={W - R} y={y(target) - 5} textAnchor="end">
            {targetLabel} {target} {unit}
          </text>
        </g>
      )}
      {values.length > 1 && <path className="area" d={area} fill={`url(#${fill})`} />}
      <polyline className="line" points={line} />
      {pts.map(([a, b], i) => (
        <circle
          key={i}
          className={i === pts.length - 1 ? "dot last" : "dot"}
          cx={a}
          cy={b}
          r={i === pts.length - 1 ? 4 : 2.6}
        >
          <title>
            {shortDate(points[i].date)}: {values[i].toLocaleString("en-US")} {unit}
          </title>
        </circle>
      ))}
    </svg>
  );
}

/** A tiny trend line in the same style (no axes). The last point is marked. */
export function Spark({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2)
    return <span className="spark empty">One session</span>;
  const w = 88,
    h = 28,
    min = Math.min(...values),
    max = Math.max(...values);
  const pts = values.map((v, i) => [
    3 + (i * (w - 7)) / (values.length - 1),
    max === min ? h / 2 : h - 4 - ((h - 8) * (v - min)) / (max - min),
  ]);
  const [x, y] = pts.at(-1)!;
  return (
    <svg
      className="chart spark"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={label + ": " + values.join(", ")}
    >
      <polyline className="line" points={pts.map((p) => p.join(",")).join(" ")} />
      <circle className="dot last" cx={x} cy={y} r="3" />
    </svg>
  );
}
