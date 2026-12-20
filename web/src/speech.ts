type Options = {
  lang: "he-IL" | "en-US";
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (error: string) => void;
};
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (e: {
    resultIndex?: number;
    results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
  }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
  abort(): void;
}
type Constructor = new () => Recognition;
const browser = window as Window & {
  SpeechRecognition?: Constructor;
  webkitSpeechRecognition?: Constructor;
};
const Speech = browser.SpeechRecognition || browser.webkitSpeechRecognition;
export const supported = !!Speech;

/** Errors that mean "the browser paused listening", not "it can't listen": keep going. */
const TRANSIENT = new Set(["no-speech", "aborted", "network"]);

/**
 * Listens until the user taps stop: pauses never end it. Chrome (especially on Android) ends a recognition session
 * by itself after some silence, so a new session starts automatically and the words carry over. onFinal fires once,
 * after stop(), with everything that was said.
 */
export function startListening({ lang, onInterim, onFinal, onError }: Options) {
  if (!Speech) throw Error("Speech unavailable");
  const finals: string[] = [];
  let interim = "",
    stopped = false,
    cancelled = false,
    done = false,
    current: Recognition | null = null;
  const restarts: number[] = [];
  const text = () => finals.join(" ").trim();

  const finish = (fn: () => void) => {
    if (done) return;
    done = true;
    fn();
  };

  function session() {
    const r = new Speech!();
    current = r;
    r.lang = lang;
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex ?? 0; i < e.results.length; i++) {
        const res = e.results[i]!;
        const t = res[0].transcript.trim();
        if (!t) continue;
        if (!res.isFinal) live += " " + t;
        // Android Chrome may repeat the earlier words inside each new final result: a final that starts with the
        // previous one replaces it instead of being appended.
        else if (finals.length && t.startsWith(finals[finals.length - 1]!)) finals[finals.length - 1] = t;
        else if (finals[finals.length - 1] !== t) finals.push(t);
      }
      interim = live.trim();
      onInterim((text() + " " + interim).trim());
    };
    r.onerror = (e) => {
      if (TRANSIENT.has(e.error) && !stopped) return; // onend restarts it
      if (!TRANSIENT.has(e.error)) {
        cancelled = true;
        finish(() =>
          onError(
            e.error === "not-allowed" || e.error === "service-not-allowed"
              ? "Microphone blocked. Allow it in the browser's site settings."
              : "Microphone: " + e.error,
          ),
        );
      }
    };
    r.onend = () => {
      if (cancelled) return;
      if (!stopped) {
        // The browser ended the session on its own (silence). Start again, unless it keeps failing instantly.
        const now = Date.now();
        restarts.push(now);
        while (restarts.length && now - restarts[0]! > 5000) restarts.shift();
        if (restarts.length <= 8) {
          try {
            session();
            return;
          } catch {
            /* fall through and finish */
          }
        }
      }
      // Words still shown as "interim" when the user tapped stop count too.
      if (interim && !text().endsWith(interim)) finals.push(interim);
      const said = text();
      finish(() => (said ? onFinal(said) : onError("No speech heard. Try again.")));
    };
    r.start();
  }

  session();
  return {
    /** Finish listening; onFinal follows with everything said. */
    stop: () => {
      stopped = true;
      current?.stop();
    },
    cancel: () => {
      cancelled = true;
      stopped = true;
      done = true;
      current?.abort();
    },
  };
}
