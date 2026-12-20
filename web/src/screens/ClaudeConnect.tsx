import { useState } from "react";
import { api } from "../api";

/** Paste a token from `claude setup-token`, save it and check it works. Used in setup and in This copy. */
export function ClaudeConnect({ connected }: { connected: (ok: boolean) => void }) {
  const [token, setToken] = useState(""),
    [status, setStatus] = useState<{ ok: boolean; text: string }>(),
    [busy, wait] = useState(false);
  async function save() {
    wait(true);
    setStatus(undefined);
    try {
      await api.saveClaudeToken(token);
      setToken("");
      setStatus({ ok: true, text: "Saved. Checking it works…" });
      const r = await api.testClaude();
      setStatus(r.ok ? { ok: true, text: "✓ Connected" } : { ok: false, text: r.error || "Claude didn't answer" });
      connected(r.ok);
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : "Couldn't save. Try again." });
    } finally {
      wait(false);
    }
  }
  return (
    <div className="claude-connect">
      <p>The app uses your own Claude plan (Pro or Max). Make a token with one of these, then paste it below:</p>
      <ol>
        <li>
          On any computer with Claude Code: <code className="copy">claude setup-token</code>
        </li>
        <li>
          Or on this server: <code className="copy">docker compose exec app claude setup-token</code>
        </li>
      </ol>
      <p className="muted">It opens a Claude page in your browser. Approve it, and the token is printed in the terminal.</p>
      <label className="field">
        <span>Token</span>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="sk-ant-oat…"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      </label>
      <button type="button" className="primary" disabled={busy || !token.trim()} onClick={save}>
        {busy ? "Checking…" : "Save and test"}
      </button>
      {status && (
        <p className={status.ok ? "ok-note" : "error"} role={status.ok ? "status" : "alert"}>
          {status.text}
        </p>
      )}
    </div>
  );
}
