import { useState } from "react";
import { mock, type Exercise } from "../api";

/**
 * The exercise picture. When there are several frames (start and end of the movement), they cross-fade in a loop so
 * the picture shows the motion. Reduced-motion users see the first frame only.
 */
export function ExerciseImage({
  ex,
  lazy = false,
  hideOnError = false,
}: {
  ex: Exercise;
  lazy?: boolean;
  /** Show nothing (instead of the muscle placeholder) when there's no picture or it fails to load. */
  hideOnError?: boolean;
}) {
  const [failed, set] = useState("");
  const path = ex.image_path;
  const frames = ex.image_frames && ex.image_frames.length > 1 ? ex.image_frames : path ? [path] : [];
  const src = (p: string) => (mock ? p : "/media/" + p);
  if (!path || ex.image_source === "none" || failed === path)
    return hideOnError ? null : (
      <span className="placeholder" dir="auto">
        {ex.muscles?.[0] || ex.kind}
      </span>
    );
  if (frames.length < 2)
    return (
      <img width="400" height="300" loading={lazy ? "lazy" : "eager"} alt="" src={src(path)} onError={() => set(path)} />
    );
  return (
    <span className={"motion frames-" + frames.length} aria-label={ex.name_en + ": how the movement goes"} role="img">
      {frames.map((f, i) => (
        <img
          key={f}
          width="400"
          height="300"
          loading={lazy ? "lazy" : "eager"}
          alt=""
          src={src(f)}
          style={{ animationDelay: `${i * 1.4}s` }}
          onError={() => i === 0 && set(path)}
        />
      ))}
    </span>
  );
}
