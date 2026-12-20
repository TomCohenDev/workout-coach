import { useEffect, useState } from "react";
import App from "./App";
import { api, whenSignedOut } from "./api";
import { Login } from "./screens/Login";
import { Setup } from "./screens/Setup";

type View = "loading" | "setup" | "login" | "private" | "unreachable" | "app";

/**
 * Decides what to show first: setup for a new copy, sign-in, or the app (with the copy's timezone loaded). The
 * sign-in form is only for the app's own accounts; behind Access, the Access login page handles sign-in.
 */
export default function Gate() {
  const [view, setView] = useState<View>("loading");
  const check = async () => {
    try {
      const s = await api.authState();
      if (s.setupNeeded) return setView("setup");
      if (!s.signedIn) return setView(s.mode === "builtin" ? "login" : "private");
      await api.copy().catch(() => undefined);
      setView("app");
    } catch {
      // Offline: the app still opens from its cache and queues messages. Online but the server didn't answer
      // properly (a restart, a deploy): offer a retry instead of a sign-in form that can't work.
      setView(navigator.onLine ? "unreachable" : "app");
    }
  };
  useEffect(() => {
    // A 401 inside the app: ask the server again (sign-in form, or "private" behind Access).
    whenSignedOut(() => setView((v) => (v === "app" ? "loading" : v)));
  }, []);
  useEffect(() => {
    if (view === "loading") void check();
  }, [view]);
  if (view === "loading") return null;
  if (view === "setup") return <Setup done={() => void check()} />;
  if (view === "login") return <Login done={() => void check()} />;
  if (view === "private" || view === "unreachable")
    return (
      <main className="gate">
        <section className="welcome">
          <small className="kicker">Workout</small>
          <h1>{view === "private" ? "This app is private" : "Can't reach the app"}</h1>
          <p>
            {view === "private"
              ? "You're signed in with an account that doesn't have access."
              : "The server didn't answer. It may be restarting."}
          </p>
        </section>
        <button className="primary wide" onClick={() => location.reload()}>
          Try again
        </button>
      </main>
    );
  return <App />;
}
