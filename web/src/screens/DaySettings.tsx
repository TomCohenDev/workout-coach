import { useState } from "react";
import { api, type CopySettings } from "../api";

const zones = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone");
  } catch {
    return [] as string[];
  }
})();
const hours = Array.from({ length: 24 }, (_, h) => h);
const pad = (h: number) => String(h).padStart(2, "0") + ":00";

/** Timezone and the coach's two hours. Fields the server fixes are read-only. */
export function DaySettings({
  copy,
  saved,
  submitLabel = "Save",
}: {
  copy: CopySettings;
  saved: () => void;
  submitLabel?: string;
}) {
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [timezone, setZone] = useState(copy.locked.timezone ? copy.timezone : copy.timezone === "UTC" && browserZone ? browserZone : copy.timezone),
    [coachHour, setCoach] = useState(copy.coachHour),
    [reviewHour, setReview] = useState(copy.reviewHour),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const list = zones.includes(timezone) ? zones : [timezone, ...zones];
  async function save() {
    wait(true);
    fail("");
    try {
      await api.saveCopy({
        ...(copy.locked.timezone ? {} : { timezone }),
        ...(copy.locked.coachHour ? {} : { coachHour }),
        ...(copy.locked.reviewHour ? {} : { reviewHour }),
      });
      saved();
    } catch (err) {
      fail(err instanceof Error ? err.message : "Couldn't save. Try again.");
    } finally {
      wait(false);
    }
  }
  const lockedNote = <em className="muted"> Set by the server</em>;
  return (
    <div className="day-settings">
      <label className="field">
        <span>Timezone</span>
        <select value={timezone} disabled={copy.locked.timezone} onChange={(e) => setZone(e.target.value)}>
          {list.map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
      </label>
      {copy.locked.timezone && lockedNote}
      <label className="field">
        <span>Daily plan at</span>
        <select value={coachHour} disabled={copy.locked.coachHour} onChange={(e) => setCoach(Number(e.target.value))}>
          {hours.map((h) => (
            <option key={h} value={h}>
              {pad(h)}
            </option>
          ))}
        </select>
      </label>
      {copy.locked.coachHour && lockedNote}
      <label className="field">
        <span>Evening review at</span>
        <select value={reviewHour} disabled={copy.locked.reviewHour} onChange={(e) => setReview(Number(e.target.value))}>
          {hours.map((h) => (
            <option key={h} value={h}>
              {pad(h)}
            </option>
          ))}
        </select>
      </label>
      {copy.locked.reviewHour && lockedNote}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="primary" disabled={busy} onClick={save}>
        {busy ? "Saving…" : submitLabel}
      </button>
    </div>
  );
}
