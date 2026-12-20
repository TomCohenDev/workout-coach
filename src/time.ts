let zone = 'UTC';
let fmt = makeDateFmt(zone);
let hourFmt = makeHourFmt(zone);

function makeDateFmt(tz: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
}
function makeHourFmt(tz: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' });
}

/** The athlete's timezone (IANA name). Throws RangeError on an unknown name and keeps the previous zone. */
export function setTimeZone(tz: string): void {
  const nextFmt = makeDateFmt(tz);
  const nextHour = makeHourFmt(tz);
  zone = nextFmt.resolvedOptions().timeZone;
  fmt = nextFmt;
  hourFmt = nextHour;
}

export function timeZone(): string {
  return zone;
}

/** The calendar date (YYYY-MM-DD) in the athlete's timezone at this moment. */
export function localDate(at: Date = new Date()): string {
  return fmt.format(at);
}

/** The hour (0-23) in the athlete's timezone at this moment. */
export function localHour(at: Date = new Date()): number {
  return Number(hourFmt.format(at));
}

function toUtc(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

export function addDays(date: string, n: number): string {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday */
export function dayOfWeek(date: string): number {
  return toUtc(date).getUTCDay();
}

/** The Sunday that starts this date's week (weeks run Sunday-Saturday). */
export function weekStart(date: string): string {
  return addDays(date, -dayOfWeek(date));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86_400_000);
}
