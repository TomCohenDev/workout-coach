import { useEffect, useState, type FormEvent } from "react";
import { api, pretty, type AuthState, type CopySettings } from "../api";
import { clear } from "../offline";
import { ClaudeConnect } from "./ClaudeConnect";
import { DaySettings } from "./DaySettings";

/** Signs out, forgets unsent messages and cached photos on this browser, and reloads to the sign-in screen. */
export async function signOut() {
  try {
    await api.logout();
  } finally {
    await clear().catch(() => undefined);
    navigator.serviceWorker?.controller?.postMessage({ type: "signed-out" });
    location.hash = "";
    location.reload();
  }
}

function Password() {
  const [current, setCurrent] = useState(""),
    [next, setNext] = useState(""),
    [note, setNote] = useState<{ ok: boolean; text: string }>(),
    [busy, wait] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next.length < 10) return setNote({ ok: false, text: "Use at least 10 characters." });
    wait(true);
    try {
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      setNote({ ok: true, text: "Password changed. Other devices are signed out." });
    } catch (err) {
      setNote({ ok: false, text: err instanceof Error ? err.message : "Couldn't change it. Try again." });
    } finally {
      wait(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <h3>Change password</h3>
      <label className="field">
        <span>Current</span>
        <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </label>
      <label className="field">
        <span>New</span>
        <input type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} />
      </label>
      {note && (
        <p className={note.ok ? "ok-note" : "error"} role={note.ok ? "status" : "alert"}>
          {note.text}
        </p>
      )}
      <button className="ghost" disabled={busy}>
        {busy ? "Saving…" : "Change password"}
      </button>
    </form>
  );
}

/** Me → This copy: the Claude connection, timezone and hours, model (owner only), password and sign-out. */
export function ThisCopy() {
  const [auth, setAuth] = useState<AuthState>(),
    [copy, setCopy] = useState<CopySettings>(),
    [replacing, setReplacing] = useState(false),
    [test, setTest] = useState<{ ok: boolean; text: string }>(),
    [saved, setSaved] = useState(""),
    [error, fail] = useState("");
  const reload = () =>
    api
      .copy()
      .then(setCopy)
      .catch((e) => fail(e.message));
  useEffect(() => {
    api.authState().then(setAuth).catch(() => undefined);
    reload();
  }, []);
  if (!auth || !copy) return error ? <p className="error">{error}</p> : null;
  const builtin = auth.mode === "builtin";
  if (!copy.isOwner)
    return builtin ? (
      <section className="card">
        <button className="ghost" onClick={signOut}>
          Sign out
        </button>
      </section>
    ) : null;

  const claudeLine =
    copy.claude.source === "env"
      ? "Connected by the server's settings."
      : copy.claude.connected
        ? "Connected" + (copy.claude.savedAt ? ", token saved " + pretty(copy.claude.savedAt.slice(0, 10)) : "") + "."
        : "Not connected. Your coach can't answer until you connect Claude.";

  return (
    <section className="card this-copy">
      <div className="card-head">
        <h2>This copy</h2>
      </div>

      <h3>Claude</h3>
      <p className={copy.claude.connected ? "" : "warn-note"}>{claudeLine}</p>
      {copy.claude.source !== "env" && (replacing || !copy.claude.connected) ? (
        <ClaudeConnect
          connected={(ok) => {
            if (ok) setReplacing(false);
            reload();
          }}
        />
      ) : (
        <div className="row-buttons">
          <button
            className="ghost"
            onClick={async () => {
              setTest({ ok: true, text: "Checking…" });
              const r = await api.testClaude().catch((e) => ({ ok: false, error: e.message as string }));
              setTest(r.ok ? { ok: true, text: "✓ Claude answered" } : { ok: false, text: r.error || "Claude didn't answer" });
            }}
          >
            Test
          </button>
          {copy.claude.source === "saved" && (
            <>
              <button className="ghost" onClick={() => setReplacing(true)}>
                Replace token
              </button>
              <button
                className="ghost"
                onClick={async () => {
                  await api.removeClaudeToken();
                  reload();
                }}
              >
                Remove
              </button>
            </>
          )}
        </div>
      )}
      {test && (
        <p className={test.ok ? "ok-note" : "error"} role="status">
          {test.text}
        </p>
      )}

      <h3>Model</h3>
      <label className="field">
        <span>Coach model</span>
        <select
          value={copy.model}
          onChange={async (e) => {
            await api.saveCopy({ model: e.target.value as "opus" | "sonnet" });
            reload();
          }}
        >
          <option value="opus">Opus (best answers)</option>
          <option value="sonnet">Sonnet (uses less of your plan)</option>
        </select>
      </label>

      <h3>Your day</h3>
      <DaySettings
        key={copy.timezone + copy.coachHour + copy.reviewHour}
        copy={copy}
        saved={() => {
          setSaved("Saved.");
          reload();
        }}
      />
      {saved && <p className="ok-note">{saved}</p>}

      {builtin && (
        <>
          <Password />
          <h3>Sign out</h3>
          <p className="muted">Also clears unsent messages and saved photos on this device.</p>
          <button className="ghost" onClick={signOut}>
            Sign out
          </button>
        </>
      )}
    </section>
  );
}
