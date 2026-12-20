import { useEffect, useRef, useState } from "react";
import { startListening, supported } from "../speech";

/**
 * Tap-to-talk. Listening runs until finish() (onFinal then gets everything said) or cancel() (nothing comes back).
 * The composer decides what happens with the transcript: it goes into review, it's never sent on its own.
 */
export function useSpeech({
  onFinal,
  onError,
}: {
  onFinal: (text: string) => void;
  onError: (message: string) => void;
}) {
  const [en, set] = useState(() => {
    try {
      return localStorage.getItem("lang") === "en-US";
    } catch {
      return false;
    }
  });
  const [live, listen] = useState(false),
    [transcript, hear] = useState("");
  const active = useRef<ReturnType<typeof startListening> | null>(null);
  useEffect(() => () => active.current?.cancel(), []);
  function reset() {
    active.current = null;
    listen(false);
    hear("");
  }
  return {
    supported,
    live,
    transcript,
    en,
    toggleLang() {
      set(!en);
      try {
        localStorage.setItem("lang", en ? "he-IL" : "en-US");
      } catch {}
    },
    start() {
      if (active.current) return;
      try {
        active.current = startListening({
          lang: en ? "en-US" : "he-IL",
          onInterim: hear,
          onFinal: (s) => {
            reset();
            onFinal(s);
          },
          onError: (e) => {
            reset();
            onError(e);
          },
        });
        hear("");
        listen(true);
      } catch {
        onError("Check microphone permission.");
      }
    },
    /** Stop listening; onFinal follows with the full transcript. */
    finish() {
      active.current?.stop();
    },
    /** Throw away everything said; nothing is sent. */
    cancel() {
      active.current?.cancel();
      reset();
    },
  };
}

export function MicIcon({ live }: { live: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      {live ? (
        <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" />
      ) : (
        <>
          <rect x="9" y="2" width="6" height="13" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v4" />
        </>
      )}
    </svg>
  );
}
