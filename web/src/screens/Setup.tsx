import { useState, type FormEvent } from "react";
import { api, type CopySettings } from "../api";
import { ClaudeConnect } from "./ClaudeConnect";
import { DaySettings } from "./DaySettings";

const STEPS = ["Setup code", "Your account", "Connect Claude", "Your day"];

/** First run of a self-hosted copy: setup code, account, Claude, timezone and coach hours. */
export function Setup({ done }: { done: () => void }) {
  const [step, setStep] = useState(0),
    [code, setCode] = useState(""),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [again, setAgain] = useState(""),
    [copy, setCopy] = useState<CopySettings>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);

  async function createAccount(e: FormEvent) {
    e.preventDefault();
    if (password.length < 10) return fail("Use at least 10 characters.");
    if (password !== again) return fail("The two passwords are different.");
    wait(true);
    fail("");
    try {
      await api.setupAccount(code, email, password);
      setCopy(await api.copy());
      setStep(2);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Couldn't create the account.";
      // A wrong code sends them back to step 1.
      if (/setup code/i.test(msg)) setStep(0);
      fail(msg);
    } finally {
      wait(false);
    }
  }

  return (
    <main className="gate">
      <section className="welcome">
        <small className="kicker">
          Step {step + 1} of {STEPS.length}
        </small>
        <h1>{STEPS[step]}</h1>
        <p>
          {step === 0 && "This keeps strangers from claiming your new copy before you do."}
          {step === 1 && "You'll sign in with these. Nothing is sent to this email."}
          {step === 2 && "Your coach runs on your own Claude plan."}
          {step === 3 && "When your coach writes the day's plan and reviews your training."}
        </p>
      </section>

      {step === 0 && (
        <form
          className="card form-card"
          onSubmit={(e) => {
            e.preventDefault();
            fail("");
            setStep(1);
          }}
        >
          <p>
            The code is in the server log. On the server, run <code className="copy">docker compose logs app</code> and
            look for <b>Setup code</b>.
          </p>
          <label className="field">
            <span>Setup code</span>
            <input
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="ABCD-EFGH"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary wide">Next</button>
        </form>
      )}

      {step === 1 && (
        <form className="card form-card" onSubmit={createAccount}>
          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Again</span>
            <input type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary wide" disabled={busy}>
            {busy ? "Creating…" : "Create account"}
          </button>
        </form>
      )}

      {step === 2 && copy && (
        <section className="card form-card">
          {copy.claude.source === "env" ? (
            <p>✓ Claude is connected by the server's settings.</p>
          ) : (
            <ClaudeConnect connected={() => undefined} />
          )}
          <button type="button" className="ghost wide" onClick={() => setStep(3)}>
            {copy.claude.source === "env" ? "Next" : "Next (or skip and connect later in Me)"}
          </button>
        </section>
      )}

      {step === 3 && copy && (
        <section className="card form-card">
          <DaySettings copy={copy} saved={done} submitLabel="Finish" />
        </section>
      )}
    </main>
  );
}
