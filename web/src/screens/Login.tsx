import { useState, type FormEvent } from "react";
import { api } from "../api";

/** Sign-in for a self-hosted copy (built-in accounts). */
export function Login({ done }: { done: () => void }) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    wait(true);
    fail("");
    try {
      await api.login(email, password);
      done();
    } catch (err) {
      fail(err instanceof Error ? err.message : "Couldn't sign in. Try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <main className="gate">
      <section className="welcome">
        <small className="kicker">Workout</small>
        <h1>Sign in</h1>
      </section>
      <form className="card form-card" onSubmit={submit}>
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary wide" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <p className="muted gate-note">
          Forgot your password? On the server, run{" "}
          <code>docker compose exec app node dist/reset-password.js you@example.com</code>
        </p>
      </form>
    </main>
  );
}
