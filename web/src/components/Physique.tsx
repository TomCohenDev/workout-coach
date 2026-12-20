import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, mock, pretty, type PhysiqueEntry } from "../api";
import { downsize, Glyph } from "./ui";
import { Lines } from "../screens/Coach";

export const media = (p: string) => (mock ? p : "/media/" + p);
const MAX = 4;
const NO_PHOTO =
  "No photo came back. If the camera didn't open, allow camera access for Chrome in Android settings, or choose from the gallery.";

/** Loads check-ins and polls every 5 s while any analysis is still running. */
export function usePhysique() {
  const [entries, set] = useState<PhysiqueEntry[]>(),
    [error, fail] = useState("");
  const load = useCallback(() => {
    api
      .physique()
      .then((e) => {
        set(e);
        fail("");
      })
      .catch((e) => fail(e.message));
  }, []);
  useEffect(load, [load]);
  // A photo sent in the chat can turn out to be a check-in: reload when that happens.
  useEffect(() => {
    window.addEventListener("physique-changed", load);
    return () => window.removeEventListener("physique-changed", load);
  }, [load]);
  const pending = !!entries?.some((e) => e.status === "pending");
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [pending, load]);
  return {
    entries,
    error,
    reload: load,
    added: (e: PhysiqueEntry) => set((old) => [e, ...(old || []).filter((o) => o.id !== e.id)]),
  };
}

export function Private() {
  return (
    <small className="private">
      <Glyph d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" size={14} />
      Private — only you can see these
    </small>
  );
}

const glyph = {
  selfie: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  gallery: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01",
};

/** Bottom sheet: pick 1-4 photos, add a note, upload. */
export function PhysiqueSheet({
  close,
  done,
}: {
  close: () => void;
  done: (entry: PhysiqueEntry) => void;
}) {
  const [files, setFiles] = useState<{ file: File; url: string }[]>([]),
    [note, write] = useState(""),
    [status, show] = useState(""),
    [busy, wait] = useState(false);
  const front = useRef<HTMLInputElement>(null),
    back = useRef<HTMLInputElement>(null),
    gallery = useRef<HTMLInputElement>(null),
    sheet = useRef<HTMLDivElement>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => {
    sheet.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && close();
    window.addEventListener("keydown", key);
    const cancel = (e: Event) => e.target !== gallery.current && show(NO_PHOTO);
    const cams = [front.current, back.current];
    cams.forEach((c) => c?.addEventListener("cancel", cancel));
    return () => {
      window.removeEventListener("keydown", key);
      cams.forEach((c) => c?.removeEventListener("cancel", cancel));
    };
  }, [busy]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  function add(list: FileList | null, camera: boolean) {
    const picked = [...(list || [])].filter((f) => f.type.startsWith("image/"));
    if (!picked.length) {
      if (camera) show(NO_PHOTO);
      return;
    }
    const room = MAX - files.length;
    const next = picked.slice(0, room).map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { file, url };
    });
    setFiles([...files, ...next]);
    show(picked.length > room ? "Up to " + MAX + " photos per check-in." : "");
  }
  async function upload() {
    if (!files.length || busy) return;
    wait(true);
    show("Uploading " + files.length + (files.length === 1 ? " photo…" : " photos…"));
    try {
      const body = new FormData();
      for (const [i, f] of files.entries())
        body.append("photo", await downsize(f.file), "physique-" + (i + 1) + ".jpg");
      if (note.trim()) body.append("note", note.trim());
      const r = await api.addPhysique(body);
      done(r.entry);
      close();
    } catch (e) {
      show(e instanceof Error ? e.message : "Upload failed. Try again.");
      wait(false);
    }
  }
  const input = (ref: typeof front, name: string, capture?: "user" | "environment") => (
    <input
      ref={ref}
      className="file"
      type="file"
      accept="image/*"
      name={name}
      tabIndex={-1}
      aria-hidden="true"
      multiple={!capture}
      {...(capture ? { capture } : {})}
      onChange={(e) => {
        add(e.target.files, !!capture);
        e.target.value = "";
      }}
    />
  );
  const full = files.length >= MAX;
  return createPortal(
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && !busy && close()}>
      <div
        ref={sheet}
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="physique-title"
        tabIndex={-1}
      >
        <div className="sheet-head">
          <b id="physique-title">Physique check-in</b>
          <button type="button" className="ghost small" disabled={busy} onClick={close}>
            Cancel
          </button>
        </div>
        <p className="hint pose">
          Front, side, back — same light and distance each time helps comparison.
        </p>
        <div className="previews">
          {files.map((f, i) => (
            <figure key={f.url}>
              <img src={f.url} alt={"Photo " + (i + 1)} />
              <button
                type="button"
                className="remove"
                aria-label={"Remove photo " + (i + 1)}
                disabled={busy}
                onClick={() => {
                  URL.revokeObjectURL(f.url);
                  setFiles(files.filter((x) => x !== f));
                }}
              >
                ×
              </button>
              <figcaption>{i + 1}</figcaption>
            </figure>
          ))}
          {Array.from({ length: MAX - files.length }, (_, i) => (
            <span className="slot" key={"s" + i} aria-hidden="true">
              {files.length + i + 1}
            </span>
          ))}
        </div>
        <div className="pick-row">
          <button type="button" className="ghost" disabled={busy || full} onClick={() => front.current?.click()}>
            <Glyph d={glyph.selfie} /> Selfie camera
          </button>
          <button type="button" className="ghost" disabled={busy || full} onClick={() => back.current?.click()}>
            <Glyph d={glyph.selfie} /> Back camera
          </button>
          <button type="button" className="ghost" disabled={busy || full} onClick={() => gallery.current?.click()}>
            <Glyph d={glyph.gallery} /> Gallery
          </button>
        </div>
        {input(front, "selfie", "user")}
        {input(back, "camera", "environment")}
        {input(gallery, "gallery")}
        <label className="note-field">
          <small>Note (optional)</small>
          <input
            dir="auto"
            name="note"
            autoComplete="off"
            maxLength={300}
            placeholder="e.g. front + side, morning, fasted"
            value={note}
            disabled={busy}
            onChange={(e) => write(e.target.value)}
          />
        </label>
        {status && (
          <p className="notice" role="status" dir="auto">
            {status}
          </p>
        )}
        <button type="button" className="primary wide" disabled={!files.length || busy} onClick={upload}>
          {busy
            ? "Uploading…"
            : files.length
              ? "Upload " + files.length + (files.length === 1 ? " photo" : " photos")
              : "Add 1 to 4 photos"}
        </button>
        <Private />
      </div>
    </div>,
    document.body,
  );
}

function Points({ items, tone }: { items: string[]; tone: "weak" | "strong" | "next" }) {
  if (!items?.length) return null;
  return (
    <ul className={"points " + tone}>
      {items.map((t, i) => (
        <li key={i} dir="auto">
          {t}
        </li>
      ))}
    </ul>
  );
}

/** Photos + status + analysis of one check-in. */
export function CheckIn({ entry, compact = false }: { entry: PhysiqueEntry; compact?: boolean }) {
  const a = entry.analysis;
  return (
    <div className="checkin">
      <div className="photos">
        {entry.photos.map((p, i) => (
          <a key={p} href={media(p)} target="_blank" rel="noreferrer" aria-label={"Open photo " + (i + 1)}>
            <img src={media(p)} alt="" loading="lazy" />
          </a>
        ))}
      </div>
      {entry.note && (
        <small className="checkin-note" dir="auto">
          {entry.note}
        </small>
      )}
      {entry.status === "pending" && (
        <p className="analysing" role="status">
          <span className="typing" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Analysing… this usually takes about a minute.
        </p>
      )}
      {entry.status === "failed" && (
        <p className="notice warn" role="status">
          The analysis didn't finish. Your photos are saved — add the check-in again to retry.
        </p>
      )}
      {a && (
        <div className="analysis">
          {!compact && <Lines text={a.summary} />}
          {!!a.weak_points?.length && (
            <>
              <h3>Weak points</h3>
              <Points items={a.weak_points} tone="weak" />
            </>
          )}
          {!!a.strong?.length && (
            <>
              <h3>Strong</h3>
              <Points items={compact ? a.strong.slice(0, 2) : a.strong} tone="strong" />
            </>
          )}
          {!!a.suggestions?.length && (
            <>
              <h3>What to do</h3>
              <Points items={compact ? a.suggestions.slice(0, 2) : a.suggestions} tone="next" />
            </>
          )}
          {!compact && a.compared_to_previous && (
            <>
              <h3>Since last check-in</h3>
              <Lines text={a.compared_to_previous} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Progress tab card: the latest check-in. */
export function PhysiqueCard() {
  const { entries, error, added } = usePhysique(),
    [adding, setAdding] = useState(false);
  const latest = entries?.[0];
  return (
    <section className="card physique-card">
      <div className="card-head">
        <h2>Physique</h2>
        {latest && <small>{pretty(latest.date)}</small>}
      </div>
      {!entries ? (
        <p className="empty" dir="auto">
          {error || "Loading check-ins…"}
        </p>
      ) : latest ? (
        <CheckIn entry={latest} compact />
      ) : (
        <p className="empty">
          No check-ins yet. Add front, side and back photos and your coach points out strong and weak
          points, then compares each new check-in with the last.
        </p>
      )}
      <div className="card-actions">
        <button className="primary small" onClick={() => setAdding(true)}>
          Add check-in
        </button>
        {!!entries?.length && (
          <a className="ghost small link-button" href="#Progress/physique">
            All check-ins{entries.length > 1 ? " (" + entries.length + ")" : ""}
          </a>
        )}
      </div>
      <Private />
      {adding && <PhysiqueSheet close={() => setAdding(false)} done={added} />}
    </section>
  );
}

/** Full view: compare + timeline of every check-in. */
export function PhysiqueView() {
  const { entries, error, added } = usePhysique(),
    [adding, setAdding] = useState(false),
    [other, pickOther] = useState<number>(),
    [pose, setPose] = useState(0);
  const withPhotos = (entries || []).filter((e) => e.photos.length);
  const latest = withPhotos[0],
    earlier = withPhotos.slice(1),
    before = earlier.find((e) => e.id === other) || earlier.at(-1);
  const poses = Math.max(latest?.photos.length || 0, before?.photos.length || 0);
  return (
    <div className="physique">
      <div className="section-head first">
        <h1>Physique</h1>
        <button className="primary small" onClick={() => setAdding(true)}>
          Add check-in
        </button>
      </div>
      <Private />
      {!entries ? (
        <p className="empty" dir="auto">
          {error || "Loading check-ins…"}
        </p>
      ) : !entries.length ? (
        <section className="card empty-card">
          <b>No check-ins yet</b>
          <p className="muted">
            Take front, side and back photos in the same light and distance. Your coach marks strong and
            weak points and compares every new check-in with the last one.
          </p>
        </section>
      ) : (
        <div className="physique-grid">
          {latest && before && (
            <section className="card compare">
              <div className="card-head">
                <h2>Compare</h2>
                <label className="select">
                  <span className="sr">Compare with</span>
                  <select
                    value={before.id}
                    onChange={(e) => pickOther(Number(e.target.value))}
                  >
                    {earlier.map((e) => (
                      <option key={e.id} value={e.id}>
                        vs {pretty(e.date)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="side-by-side">
                {[before, latest].map((e) => (
                  <figure key={e.id}>
                    {e.photos[pose] ? (
                      <img src={media(e.photos[pose])} alt={"Photo " + (pose + 1) + ", " + pretty(e.date)} />
                    ) : (
                      <span className="slot">No photo {pose + 1}</span>
                    )}
                    <figcaption>
                      {e === latest ? "Latest · " : ""}
                      {pretty(e.date)}
                    </figcaption>
                  </figure>
                ))}
              </div>
              {poses > 1 && (
                <div className="segmented" role="group" aria-label="Pose">
                  {Array.from({ length: poses }, (_, i) => (
                    <button key={i} aria-pressed={i === pose} onClick={() => setPose(i)}>
                      Photo {i + 1}
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}
          <ol className="timeline physique-timeline">
            {entries.map((e, i) => (
              <li key={e.id}>
                <details className="report" open={i === 0}>
                  <summary>
                    <span className="when" aria-hidden="true">
                      <small>{new Date(e.date).toLocaleDateString("en-GB", { timeZone: "UTC", month: "short" })}</small>
                      <b>{Number(e.date.slice(-2))}</b>
                    </span>
                    <span className="what">
                      <small>
                        {e.photos.length} {e.photos.length === 1 ? "photo" : "photos"}
                        {e.note ? " · " + e.note : ""}
                      </small>
                      <b>{pretty(e.date)}</b>
                    </span>
                    <span className="tag-col">
                      {e.status === "pending" ? (
                        <span className="tag wait">Analysing</span>
                      ) : e.status === "failed" ? (
                        <span className="tag">Failed</span>
                      ) : (
                        <span className="tag ok">
                          {e.analysis?.weak_points?.length || 0} weak points
                        </span>
                      )}
                    </span>
                  </summary>
                  <CheckIn entry={e} />
                </details>
              </li>
            ))}
          </ol>
        </div>
      )}
      {adding && <PhysiqueSheet close={() => setAdding(false)} done={added} />}
    </div>
  );
}
