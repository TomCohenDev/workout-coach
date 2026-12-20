declare const __BUILD__: string;

/**
 * Notices a newer deploy (a different /version.json than this build) every minute and whenever the app comes back to
 * the foreground. When it's safe (nothing typed, no photos staged) it reloads; otherwise it calls onUpdate so the app
 * can show an "Update" button.
 */
export function watchForUpdates(isBusy: () => boolean, onUpdate: () => void): () => void {
  if (import.meta.env.DEV) return () => undefined;
  let notified = false;
  const check = async () => {
    try {
      const r = await fetch("/version.json", { cache: "no-store" });
      if (!r.ok) return;
      const { build } = (await r.json()) as { build?: string };
      if (!build || build === __BUILD__) return;
      if (!isBusy()) location.reload();
      else if (!notified) {
        notified = true;
        onUpdate();
      }
    } catch {
      /* offline: try later */
    }
  };
  const visible = () => document.visibilityState === "visible" && void check();
  const timer = setInterval(check, 60_000);
  document.addEventListener("visibilitychange", visible);
  window.addEventListener("focus", visible);
  void check();
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", visible);
    window.removeEventListener("focus", visible);
  };
}
