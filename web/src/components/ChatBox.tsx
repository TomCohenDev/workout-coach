import { useState, useEffect, useRef, type ReactNode } from "react";
import { api, type Exercise } from "../api";
import { useSpeech, MicIcon } from "./MicButton";
import { ExerciseImage } from "./ExerciseImage";
import { downsize, Glyph } from "./ui";
import { PhysiqueSheet } from "./Physique";
export { downsize, Glyph };

const NO_PHOTO =
  "No photo came back. If the camera didn't open, allow camera access for Chrome in Android settings, or choose from the gallery.";

/** Downsizes a photo (≤1600 px JPEG) and posts it to /api/photos. Two hidden inputs: camera and gallery. */
export function usePhoto({
  id,
  note,
  done,
  food = false,
  start,
}: {
  id?: number;
  note?: string;
  done: (msg: string) => void;
  /** A plate photo for food tracking (POST /api/food/photo) instead of an exercise photo. */
  food?: boolean;
  start?: () => void;
}) {
  const [status, set] = useState("");
  const WORKING = food ? "Estimating your plate…" : "Uploading photo…";
  const camera = useRef<HTMLInputElement>(null),
    gallery = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const cancel = (e: Event) =>
      set(e.target === camera.current ? NO_PHOTO : "");
    const inputs = [camera.current, gallery.current];
    inputs.forEach((i) => i?.addEventListener("cancel", cancel));
    return () => inputs.forEach((i) => i?.removeEventListener("cancel", cancel));
  }, []);
  async function upload(file: File) {
    set(WORKING);
    start?.();
    try {
      const blob = await downsize(file);
      const body = new FormData();
      if (id) body.append("exerciseId", String(id));
      if (note) body.append("note", note);
      body.append("photo", blob, "photo.jpg");
      if (food) {
        const res = await api.foodPhoto(body);
        set("");
        done(res?.reply || "Meal saved");
      } else {
        const res = await api.photo(body);
        set("");
        done(res?.description || "Photo saved");
      }
    } catch (e) {
      const msg = food && e instanceof Error ? e.message : "Photo failed. Try again.";
      set(msg);
      if (food) done("");
    }
  }
  const input = (capture: boolean) => (
    <input
      ref={capture ? camera : gallery}
      className="file"
      name={(food ? "plate-" : "") + (capture ? "camera" : "gallery")}
      aria-label={capture ? "Take photo" : "Choose from gallery"}
      tabIndex={-1}
      disabled={status === WORKING}
      type="file"
      accept="image/*"
      {...(capture ? { capture: "environment" as const } : {})}
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) upload(f);
        else if (capture) set(NO_PHOTO);
        e.target.value = "";
      }}
    />
  );
  return {
    status,
    clear: () => set(""),
    busy: status === WORKING,
    inputs: (
      <>
        {input(true)}
        {input(false)}
      </>
    ),
    takePhoto: () => {
      set("");
      camera.current?.click();
    },
    choosePhoto: () => {
      set("");
      gallery.current?.click();
    },
  };
}

const glyph = {
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  gallery: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01",
  pick: "M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3",
  physique: "M12 4a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM5 11l7-1 7 1M12 10v5l-3 6M12 15l3 6",
  food: "M7 3v7M5 3v4a2 2 0 0 0 4 0V3M7 10v11M17 21V3c-2 1-3 3-3 6s1 4 3 4",
};
function MenuItem({
  icon,
  children,
  onClick,
}: {
  icon: string;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" role="menuitem" className="menu-item" onClick={onClick}>
      <Glyph d={icon} />
      {children}
    </button>
  );
}

/** "Replace photo" on the exercise page: the same camera / gallery choice as the chat. */
export function Photo({
  id,
  note,
  done,
}: {
  id?: number;
  note?: string;
  done: (msg: string) => void;
}) {
  const [open, toggle] = useState(false);
  const photo = usePhoto({ id, note, done });
  return (
    <div className="menu-anchor">
      <button
        type="button"
        className="ghost"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={photo.busy}
        onClick={() => toggle(!open)}
      >
        {photo.busy ? "Uploading…" : id ? "Replace photo" : "Add photo"}
      </button>
      {open && (
        <div
          className="menu"
          role="menu"
          onKeyDown={(e) => e.key === "Escape" && toggle(false)}
        >
          <MenuItem
            icon={glyph.camera}
            onClick={() => {
              toggle(false);
              photo.takePhoto();
            }}
          >
            Take photo
          </MenuItem>
          <MenuItem
            icon={glyph.gallery}
            onClick={() => {
              toggle(false);
              photo.choosePhoto();
            }}
          >
            Choose from gallery
          </MenuItem>
        </div>
      )}
      {photo.inputs}
      {photo.status && !photo.busy && (
        <small className="notice" role="status" dir="auto">
          {photo.status}
        </small>
      )}
    </div>
  );
}
function Picker({
  ex,
  send,
  cancel,
}: {
  ex: Exercise;
  send: (s: string) => void;
  cancel: () => void;
}) {
  const s = ex.last_best,
    timed = ex.kind === "timed",
    body = ex.kind === "bodyweight";
  const [values, set] = useState([
    3,
    timed ? 30 : s?.reps || 8,
    s?.weightKg ?? 0,
  ]);
  useEffect(() => {
    let active = true;
    api
      .detail(ex.id)
      .then(({ sets, series }) => {
        const last = sets.filter((row) => row.date === series.at(-1)?.date);
        const row = last.at(-1);
        if (active && row)
          set([
            last.length,
            timed ? (row.duration_s ?? 30) : (row.reps ?? 8),
            body ? (row.added_weight_kg ?? 0) : (row.weight_kg ?? 0),
          ]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [ex.id]);
  return (
    <div className="picker">
      <div className="picker-head">
        <ExerciseImage ex={ex} />
        <b dir="auto">{ex.name_en}</b>
        <button type="button" className="ghost" onClick={cancel}>
          Cancel
        </button>
      </div>
      {[
        "Sets",
        timed ? "Seconds" : "Reps",
        ...(timed ? [] : [body ? "Added kg" : "Kg"]),
      ].map((k, i) => {
        const step = i === 2 ? 2.5 : 1,
          min = i === 2 ? 0 : 1;
        const update = (v: number) =>
          set(values.map((n, j) => (i === j ? Math.max(min, v) : n)));
        return (
          <div className="stepper" key={k}>
            <span>{k}</span>
            <button
              type="button"
              aria-label={"Decrease " + k}
              onClick={() => update(values[i] - step)}
            >
              −
            </button>
            <input
              name={k}
              autoComplete="off"
              aria-label={k}
              type="number"
              min={min}
              step="any"
              value={values[i]}
              onFocus={(e) => e.target.select()}
              onChange={(e) => update(+e.target.value)}
            />
            <button
              type="button"
              aria-label={"Increase " + k}
              onClick={() => update(values[i] + step)}
            >
              +
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="primary"
        onClick={() =>
          send(
            ex.name_en +
              " " +
              values[0] +
              " sets of " +
              values[1] +
              (timed
                ? " seconds"
                : " reps " + (body ? "+" : "") + values[2] + " kg"),
          )
        }
      >
        Log sets
      </button>
    </div>
  );
}

/** A photo waiting in the composer: downsized already, sent with the next message. */
export type Staged = { blob: Blob; url: string };
export const MAX_PHOTOS = 4;

export function ChatBox({
  send,
  exercises = [],
  placeholder,
  photo,
  busy,
  showBusy = true,
  staged = [],
  stage,
  unstage,
  sendPhotos,
}: {
  send: (s: string) => Promise<void>;
  exercises?: Exercise[];
  placeholder: string;
  /** Shows a message from the physique sheet; also turns on the photo options. */
  photo?: (s: string) => void;
  busy: boolean;
  /** Typing dots above the input while busy. Off where the chat or the last-message panel already shows them. */
  showBusy?: boolean;
  /** Photos staged for the next message (kept by App across tabs). */
  staged?: Staged[];
  stage?: (photos: Staged[]) => void;
  unstage?: (index: number) => void;
  sendPhotos?: (text: string) => Promise<void>;
}) {
  const [text, set] = useState(""),
    [info, show] = useState(""),
    [picked, pick] = useState<Exercise>(),
    [menu, openMenu] = useState<"" | "menu" | "pick">(""),
    [checkIn, setCheckIn] = useState(false),
    [review, setReview] = useState(false),
    [preparing, prepare] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null),
    camera = useRef<HTMLInputElement>(null),
    gallery = useRef<HTMLInputElement>(null);
  const room = MAX_PHOTOS - staged.length;
  // Camera that returns nothing (cancelled, or blocked) gets a friendly hint.
  useEffect(() => {
    const cam = camera.current;
    const cancel = () => show(NO_PHOTO);
    cam?.addEventListener("cancel", cancel);
    return () => cam?.removeEventListener("cancel", cancel);
  }, []);
  async function add(files: FileList | null, fromCamera: boolean) {
    const list = [...(files || [])].filter((f) => f.type.startsWith("image/"));
    if (!list.length) {
      if (fromCamera) show(NO_PHOTO);
      return;
    }
    prepare(true);
    show("");
    try {
      const ready: Staged[] = [];
      for (const f of list.slice(0, room)) {
        const blob = await downsize(f);
        ready.push({ blob, url: URL.createObjectURL(blob) });
      }
      stage?.(ready);
      if (list.length > room) show("Up to " + MAX_PHOTOS + " photos per message.");
      requestAnimationFrame(() => box.current?.focus());
    } catch {
      show("Couldn't read that photo. Try another one.");
    } finally {
      prepare(false);
    }
  }
  // Voice: the transcript goes into review (editable), it's never sent on its own.
  const mic = useSpeech({
    onFinal: (s) => {
      set(s);
      setReview(true);
      show("");
      requestAnimationFrame(() => box.current?.focus());
    },
    onError: show,
  });
  // Grow with the text: 1 to about 5 lines, then scroll (max-height in CSS).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + 2 + "px";
  }, [text, mic.live]);
  const hasPhotos = staged.length > 0;
  function submit(s: string) {
    if (busy || preparing) return;
    if (!s.trim() && !hasPhotos) return;
    pick(undefined);
    openMenu("");
    setReview(false);
    set("");
    show("");
    const job = hasPhotos && sendPhotos ? sendPhotos(s.trim()) : send(s.trim());
    // The App shows what went wrong (panel above the composer, or the chat); here the text just comes back.
    job.catch(() => set(s));
  }
  const query = text.trim().toLowerCase();
  const named = (e: Exercise) =>
    [e.name_en, e.name_he, ...(e.aliases || [])].some((n) =>
      n?.toLowerCase().includes(query),
    );
  const matches =
    query && !menu && !review && !mic.live && !hasPhotos ? exercises.filter(named).slice(0, 4) : [];
  const browse = menu === "pick" ? (query ? exercises.filter(named) : exercises) : [];
  const canAttach = !!stage && !!photo;
  return (
    <div className="composer">
      {picked ? (
        <Picker
          key={picked.id}
          ex={picked}
          send={submit}
          cancel={() => pick(undefined)}
        />
      ) : (
        !!matches.length && (
          <div className="suggestions" aria-label="Matching exercises">
            {matches.map((ex) => (
              <button
                type="button"
                className="row suggestion"
                key={ex.id}
                onClick={() => pick(ex)}
              >
                <ExerciseImage ex={ex} />
                <b dir="auto">{ex.name_en}</b>
              </button>
            ))}
          </div>
        )
      )}
      {menu === "menu" && (
        <div
          className="sheet"
          role="menu"
          aria-label="Add"
          onKeyDown={(e) => e.key === "Escape" && openMenu("")}
        >
          {canAttach && (
            <>
              <MenuItem
                icon={glyph.camera}
                onClick={() => {
                  openMenu("");
                  camera.current?.click();
                }}
              >
                Camera
              </MenuItem>
              <MenuItem
                icon={glyph.gallery}
                onClick={() => {
                  openMenu("");
                  gallery.current?.click();
                }}
              >
                Gallery
              </MenuItem>
            </>
          )}
          {!!exercises.length && (
            <MenuItem icon={glyph.pick} onClick={() => openMenu("pick")}>
              Pick exercise
            </MenuItem>
          )}
          {photo && (
            <MenuItem
              icon={glyph.physique}
              onClick={() => {
                openMenu("");
                setCheckIn(true);
              }}
            >
              Physique check-in
            </MenuItem>
          )}
          {canAttach && (
            <small className="hint sheet-hint">
              Photos wait here until you send. Food, supplements, a machine or your physique: the coach works out
              what it is.
            </small>
          )}
        </div>
      )}
      {menu === "pick" && (
        <div className="sheet pick" aria-label="Pick an exercise">
          <div className="sheet-head">
            <b>Pick exercise</b>
            <button type="button" className="ghost small" onClick={() => openMenu("")}>
              Close
            </button>
          </div>
          {browse.map((ex) => (
            <button
              type="button"
              className="row suggestion"
              key={ex.id}
              onClick={() => {
                openMenu("");
                pick(ex);
              }}
            >
              <ExerciseImage ex={ex} />
              <b dir="auto">{ex.name_en}</b>
            </button>
          ))}
          {!browse.length && <p className="empty">No exercise matches “{text}”.</p>}
        </div>
      )}
      {(info || (busy && showBusy) || preparing) && !mic.live && (
        <div className="composer-status" role="status" dir="auto">
          {info ||
            (preparing ? (
              "Preparing photo…"
            ) : (
              <span className="typing" aria-label="Sending">
                <i />
                <i />
                <i />
              </span>
            ))}
        </div>
      )}
      {review && !mic.live && (
        <div className="review" role="group" aria-label="Check what you said">
          <small>Check the text, then send</small>
          <div className="review-actions">
            <button
              type="button"
              className="ghost small"
              onClick={() => {
                set("");
                setReview(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="ghost small"
              onClick={() => {
                set("");
                setReview(false);
                mic.start();
              }}
            >
              <MicIcon live={false} /> Retake
            </button>
            <button
              type="button"
              className="primary small"
              disabled={busy || (!text.trim() && !hasPhotos)}
              onClick={() => submit(text)}
            >
              Send
            </button>
          </div>
        </div>
      )}
      {hasPhotos && !mic.live && !busy && (
        <div className="tray" aria-label={staged.length + " photos ready to send"}>
          {staged.map((p, i) => (
            <figure key={p.url}>
              <img src={p.url} alt={"Photo " + (i + 1)} />
              <button
                type="button"
                className="remove"
                aria-label={"Remove photo " + (i + 1)}
                disabled={busy}
                onClick={() => unstage?.(i)}
              >
                ×
              </button>
            </figure>
          ))}
          {room > 0 && (
            <button
              type="button"
              className="tray-add"
              aria-label="Add another photo"
              disabled={busy || preparing}
              onClick={() => openMenu("menu")}
            >
              <Glyph d="M12 5v14M5 12h14" size={18} />
            </button>
          )}
          <small className="tray-note">Add a note if you like, then send.</small>
        </div>
      )}
      <form
        className={mic.live ? "recording" : review ? "reviewing" : ""}
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
      >
        {mic.live ? (
          <button
            type="button"
            className="cancel-rec"
            aria-label="Cancel recording, send nothing"
            onClick={mic.cancel}
          >
            <Glyph d="M6 6l12 12M18 6 6 18" size={20} />
          </button>
        ) : (
          (photo || !!exercises.length) && (
            <button
              type="button"
              className="add"
              aria-label="Add a photo or pick an exercise"
              aria-haspopup="menu"
              aria-expanded={!!menu}
              onClick={() => openMenu(menu ? "" : "menu")}
            >
              <Glyph d="M12 5v14M5 12h14" size={20} />
            </button>
          )
        )}
        <input
          ref={camera}
          className="file"
          name="camera"
          aria-label="Camera"
          tabIndex={-1}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            void add(e.target.files, true);
            e.target.value = "";
          }}
        />
        <input
          ref={gallery}
          className="file"
          name="gallery"
          aria-label="Gallery"
          tabIndex={-1}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            void add(e.target.files, false);
            e.target.value = "";
          }}
        />
        {checkIn && (
          <PhysiqueSheet
            close={() => setCheckIn(false)}
            done={() =>
              photo?.(
                "Physique check-in saved. The analysis appears in Progress › Physique in about a minute.",
              )
            }
          />
        )}
        {mic.live ? (
          <p className="live-text" aria-live="polite" dir="auto">
            {mic.transcript || <span className="listening">Listening… tap the stop button when you’re done</span>}
          </p>
        ) : (
          <textarea
            ref={box}
            rows={1}
            name="message"
            autoComplete="off"
            maxLength={4000}
            dir="auto"
            aria-label={placeholder}
            placeholder={hasPhotos && !busy ? "Add a note…" : placeholder}
            value={text}
            enterKeyHint="enter"
            onKeyDown={(e) => {
              // Enter sends on a keyboard; on a phone the on-screen Enter adds a line and the send button sends.
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                !matchMedia("(pointer: coarse)").matches
              ) {
                e.preventDefault();
                submit(text);
              }
            }}
            onChange={(e) => {
              set(e.target.value);
              pick(undefined);
              show("");
            }}
          />
        )}
        {mic.supported && !review && (
          <>
            {!mic.live && (
              <button
                type="button"
                className="lang"
                aria-label="Switch speech language"
                onClick={mic.toggleLang}
              >
                {mic.en ? "EN" : "HE"}
              </button>
            )}
            <button
              type="button"
              disabled={busy && !mic.live}
              className={"mic " + (mic.live ? "live" : "")}
              aria-label={mic.live ? "Finish recording" : "Talk"}
              title={mic.live ? "Tap to finish" : "Tap to talk"}
              aria-pressed={mic.live}
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => (mic.live ? mic.finish() : (show(""), mic.start()))}
            >
              <MicIcon live={mic.live} />
            </button>
          </>
        )}
        {(text.trim() || (hasPhotos && !busy)) && !mic.live && !review && (
          <button className="primary send" disabled={busy || preparing} aria-label={hasPhotos ? "Send photos" : "Send"}>
            <Glyph d="M12 19V5M6 11l6-6 6 6" size={20} />
          </button>
        )}
      </form>
    </div>
  );
}
