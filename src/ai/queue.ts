/**
 * Claude jobs run one at a time per lane, so a burst of messages doesn't start many Claude processes on a 2-CPU
 * machine. Two lanes: "fast" (reading logs, pictures, photos) and "slow" (the coach's research runs, which can take
 * minutes), so logging never waits for the coach.
 */
type Lane = 'fast' | 'slow';
const tails: Record<Lane, Promise<unknown>> = { fast: Promise.resolve(), slow: Promise.resolve() };
let waiting = 0;

export function enqueue<T>(fn: () => Promise<T>, lane: Lane = 'fast'): Promise<T> {
  waiting++;
  const run = tails[lane].then(fn, fn).finally(() => waiting--);
  tails[lane] = run.catch(() => undefined);
  return run;
}

export function queueLength(): number {
  return waiting;
}
