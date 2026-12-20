import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Exercise, Picture, Pictures } from "../api";
import { ExerciseImage } from "./ExerciseImage";

/** Turns a coach picture into the Exercise-like object ExerciseImage takes. */
export const asExercise = (name: string, pic: Picture): Exercise => ({
  id: 0,
  name_en: name,
  aliases: [],
  muscles: [],
  kind: "weight",
  image_path: pic.image_path,
  image_frames: pic.image_frames,
  image_source: pic.image_source,
});

/** Case-insensitive lookup: the coach's name may differ in case from the key or the user's exercise. */
export function find<T>(record: Record<string, T> | undefined, name: string): T | undefined {
  if (!record) return undefined;
  if (record[name]) return record[name];
  const key = Object.keys(record).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? record[key] : undefined;
}

type Open = (name: string, pic?: Picture) => void;
const Ctx = createContext<{ open: Open }>({ open: () => {} });

/** Provides the "tap a picture → big motion picture" sheet to everything below it. */
export function PicturesProvider({ exercises, children }: { exercises: Exercise[]; children: ReactNode }) {
  const [shown, show] = useState<{ name: string; pic?: Picture }>();
  // Any navigation (tab, back button, "Open history") closes the sheet.
  useEffect(() => {
    const close = () => show(undefined);
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, []);
  return (
    <Ctx.Provider value={{ open: (name, pic) => show({ name, pic }) }}>
      {children}
      {shown && <PictureSheet {...shown} exercises={exercises} close={() => show(undefined)} />}
    </Ctx.Provider>
  );
}
export const usePictureSheet = () => useContext(Ctx).open;

/** A small motion thumbnail; nothing at all when there's no picture. */
export function Thumb({ name, pic, open = true }: { name: string; pic?: Picture; open?: boolean }) {
  const sheet = usePictureSheet();
  if (!pic?.image_path) return null;
  const img = <ExerciseImage ex={asExercise(name, pic)} lazy hideOnError />;
  return open ? (
    <button type="button" className="thumb" aria-label={"Show " + name} onClick={() => sheet(name, pic)}>
      {img}
    </button>
  ) : (
    <span className="thumb">{img}</span>
  );
}

/** A row of exercise thumbnails with names. Names without a picture show as plain text. */
export function PictureStrip({ names, pictures }: { names?: string[]; pictures?: Pictures }) {
  const sheet = usePictureSheet();
  const list = [...new Set(names?.length ? names : Object.keys(pictures || {}))];
  if (!list.length) return null;
  return (
    <ul className="pic-strip" aria-label="Exercises">
      {list.map((name) => {
        const pic = find(pictures, name);
        return (
          <li key={name}>
            {pic?.image_path ? (
              <button type="button" onClick={() => sheet(name, pic)}>
                <span className="thumb">
                  <ExerciseImage ex={asExercise(name, pic)} lazy hideOnError />
                </span>
                <span className="pic-name" dir="auto">
                  {name}
                </span>
              </button>
            ) : (
              <span className="pic-name plain" dir="auto">
                {name}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Bottom sheet: the big motion picture of one exercise, and its history if it's one of yours. */
function PictureSheet({
  name,
  pic,
  exercises,
  close,
}: {
  name: string;
  pic?: Picture;
  exercises: Exercise[];
  close: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mine = exercises.find(
    (e) =>
      e.name_en.toLowerCase() === name.toLowerCase() ||
      e.name_he === name ||
      e.aliases?.some((a) => a.toLowerCase() === name.toLowerCase()),
  );
  useEffect(() => {
    box.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const ex = pic?.image_path ? asExercise(name, pic) : mine;
  return createPortal(
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} className="bottom-sheet picture-sheet" role="dialog" aria-modal="true" aria-label={name} tabIndex={-1}>
        <div className="sheet-head">
          <b dir="auto">{name}</b>
          <button type="button" className="ghost small" onClick={close}>
            Close
          </button>
        </div>
        {ex?.image_path ? (
          <div className="big-picture">
            <ExerciseImage ex={ex} hideOnError />
          </div>
        ) : (
          <p className="empty">No picture for this exercise yet.</p>
        )}
        {mine && (
          <a
            className="primary wide link-button"
            href={"#Exercises/" + mine.id}
            onClick={close}
          >
            Open history
          </a>
        )}
      </div>
    </div>,
    document.body,
  );
}
