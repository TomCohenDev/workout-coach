import { useEffect, useLayoutEffect, useState, useRef, type ReactNode, type TouchEvent } from "react";
import {
  api,
  ApiError,
  pretty,
  mock,
  localDate,
  sunday,
  type Exercise,
  type Message,
  type ResponseData,
  type TodayData,
  type ReportRow,
  type HistoryRow,
  type ReviewRow,
  type ApplyResult,
  type Profile,
  type Pictures,
  type FoodDay,
} from "./api";
import { queue, count, flush } from "./offline";
import { watchForUpdates } from "./update";
import { Today } from "./screens/Today";
import { Onboarding } from "./screens/Onboarding";
import { Progress } from "./screens/Progress";
import { Exercises } from "./screens/Exercises";
import { ExerciseDetail } from "./screens/ExerciseDetail";
import { Coach } from "./screens/Coach";
import { Me } from "./screens/Me";
import { Food } from "./screens/Food";
import { PhysiqueView } from "./components/Physique";
import { ChatBox, MAX_PHOTOS, type Staged } from "./components/ChatBox";
import { LogCard } from "./components/LogCard";
import { PicturesProvider } from "./components/Pictures";
import { Markdown, plainText } from "./components/Markdown";

// Tab order: Coach is the left-most tab; the app still opens on Today.
const tabs = ["Coach", "Today", "Food", "Progress", "Exercises", "Me"];
const icons: Record<string, string> = {
  Today: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-12 5 3 3 5-5",
  Food: "M7 3v7M5 3v4a2 2 0 0 0 4 0V3M7 10v11M17 21V3c-2 1-3 3-3 6s1 4 3 4",
  Progress: "M4 20V12m8 8V4m8 16V8",
  Exercises: "M2 10v4m3-8v12m3-10v8m0-4h8m0-4v8m3-10v12m3-8v4",
  Coach: "M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-.8L3 21l1.5-5A9 9 0 1 1 21 11ZM8 11h.1m3.9 0h.1m3.9 0h.1",
  Me: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 21a7.5 7.5 0 0 1 15 0",
};
const PAGE = 50;
type Exchange = {
  user?: string;
  /** Photo URLs sent with the message (shown above the text). */
  photos?: string[];
  reply?: string;
  warn?: boolean;
  pending?: boolean;
  /** What to say while waiting (default: typing dots). */
  waitingText?: string;
  saved?: ApplyResult & { date?: string };
};

function Back({ to, label }: { to: string; label: string }) {
  return (
    <a className="back ghost" href={"#" + to}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 5l-7 7 7 7" />
      </svg>
      {label}
    </a>
  );
}

/** The reply text to show for a server result. */
function replyOf({ message, result }: ResponseData, claudeReady?: boolean) {
  if ("pending" in result || ("type" in result && result.type === "pending"))
    return {
      text: claudeReady === false ? "AI unavailable, will parse when back" : "Saved. Working on it…",
      warn: claudeReady === false,
    };
  if ("type" in result && result.type === "duplicate") return { text: "Already saved." };
  if ("reason" in result && result.reason) return { text: result.reason };
  if ("undone" in result && result.undone) return { text: "Last log undone" };
  if ("clarification" in result && result.clarification) return { text: result.clarification };
  if ("reply" in result && result.reply && !("added" in result)) return { text: result.reply };
  if (message?.parsed && "clarification" in message.parsed && message.parsed.clarification)
    return { text: message.parsed.clarification };
  if ("added" in result && result.added?.length) return { text: "reply" in result ? result.reply : "Saved ✓" };
  return { text: "" };
}

export default function App() {
  const [route, navigate] = useState(location.hash);
  useEffect(() => {
    const change = () => navigate(location.hash);
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  // The old Coach settings page now lives in Me.
  useEffect(() => {
    if (route === "#Coach/settings") location.replace("#Me");
  }, [route]);
  const [page, selected] = route.slice(1).split("/");
  const known = tabs.indexOf(page),
    tab = known >= 0 ? known : tabs.indexOf("Today"),
    name = tabs[tab],
    id = Number(selected) || undefined,
    physique = name === "Progress" && selected === "physique",
    reportsView = name === "Coach" && selected === "reports",
    chatView = name === "Coach" && !id && !reportsView;
  function open(exercise?: number) {
    location.hash = tabs[tab] + (exercise ? "/" + exercise : "");
  }

  const [data, load] = useState<TodayData>(),
    [list, catalog] = useState<Exercise[]>([]),
    [reports, report] = useState<ReportRow[]>([]),
    [earlier, keepEarlier] = useState<HistoryRow[]>([]),
    [reviews, keepReviews] = useState<ReviewRow[]>([]),
    [profile, setProfile] = useState<Partial<Profile>>(),
    [foodToday, setFoodToday] = useState<FoodDay>(),
    [estimating, setEstimating] = useState(false),
    [staged, setStaged] = useState<Staged[]>([]),
    [updateReady, setUpdateReady] = useState(false),
    [photoBusy, setPhotoBusy] = useState<{ text: string; urls: string[] }>();
  const [messages, setMessages] = useState<Message[]>([]),
    [hasMore, setHasMore] = useState(false),
    [loadingOlder, setLoadingOlder] = useState(false),
    [exchange, setExchange] = useState<Exchange>(),
    [expanded, setExpanded] = useState(false),
    [pinned, pin] = useState(false),
    [error, fail] = useState(""),
    [waiting, badge] = useState(0),
    [busy, wait] = useState(""),
    [sendingId, setSendingId] = useState("");
  const [online, connect] = useState(navigator.onLine);
  const version = useRef(0),
    scrollAfter = useRef(false),
    anchor = useRef<number | null>(null);

  function refresh() {
    const v = ++version.current;
    const current = () => v === version.current;
    const problem = (e: Error) => {
      if (current()) fail(e.message);
    };
    fail("");
    api.today().then((d) => current() && load(d)).catch(problem);
    api.exercises().then((d) => current() && catalog(d)).catch(problem);
    api
      .profile()
      .then((d) => current() && setProfile(d?.profile))
      .catch(() => {});
    api
      .food(localDate())
      .then((d) => current() && setFoodToday(d))
      .catch(() => {});
    api
      .reports()
      .then((d) => {
        if (!current()) return;
        report(d.reports);
        keepEarlier(d.history || []);
      })
      .catch(problem);
    api
      .reviews()
      .then((d) => current() && keepReviews(d))
      .catch(() => {});
    api
      .messages("all")
      .then((rows) => {
        if (!current()) return;
        rows.sort((a, b) => a.id - b.id);
        const first = rows[0]?.id ?? Infinity;
        setMessages((old) => {
          if (!old.length) setHasMore(rows.length >= PAGE);
          return [...old.filter((m) => m.id < first), ...rows];
        });
      })
      .catch(problem);
  }
  async function loadOlder() {
    if (loadingOlder || !hasMore || !messages.length) return;
    setLoadingOlder(true);
    try {
      const rows = (await api.messages("all", messages[0].id)).sort((a, b) => a.id - b.id);
      anchor.current = document.body.scrollHeight;
      setHasMore(rows.length >= PAGE);
      setMessages((old) => [...rows.filter((r) => r.id < (old[0]?.id ?? Infinity)), ...old]);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingOlder(false);
    }
  }
  // Keep the reading position when older messages are added above.
  useLayoutEffect(() => {
    if (anchor.current == null) return;
    document.body.scrollBy(0, document.body.scrollHeight - anchor.current);
    anchor.current = null;
  }, [messages]);

  function tell(next: Exchange) {
    setExchange(next);
    setExpanded(true);
    pin(false);
  }
  // A reply the server is still writing (long coach answers): remember where the chat was, then show the answer as
  // soon as it lands, without a refresh.
  const awaiting = useRef<{ afterId: number; text?: string } | null>(null);
  const [isAwaiting, setAwaiting] = useState(false);
  function received(r: ResponseData, sentText?: string) {
    scrollAfter.current = true;
    const { result, message } = r;
    if ("type" in result && result.type === "pending") {
      awaiting.current = { afterId: message?.id ?? Math.max(0, ...messages.map((m) => m.id)), text: sentText ?? message?.text };
      setAwaiting(true);
    }
    const { text, warn } = replyOf(r, data?.claudeReady);
    tell({
      user: sentText ?? message?.text,
      reply: text,
      warn,
      saved: "added" in result && result.added?.length ? { ...result, date: "date" in result ? result.date : undefined } : undefined,
    });
    refresh();
  }
  // While a message waits for the AI (busy coach, a long answer, or AI down), refresh every 4 s so the result shows up
  // by itself.
  useEffect(() => {
    if (!data?.pending && !data?.answering && !isAwaiting) return;
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [data?.pending, data?.answering, isAwaiting]);
  useEffect(() => {
    const a = awaiting.current;
    if (!a) return;
    const answer = messages.find((m) => m.role === "assistant" && m.id > a.afterId);
    if (answer) {
      awaiting.current = null;
      setAwaiting(false);
      tell({ user: a.text, reply: answer.text });
      scrollAfter.current = true;
    }
  }, [messages]);
  // Exercise pictures the server is still finding (library pick or drawing) arrive a bit later: while a recent answer
  // names an exercise without a picture, check again every 15 s (up to ~5 minutes).
  const pictureTries = useRef(0);
  const missingPictures = messages.slice(-12).some((m) => {
    if (m.role !== "assistant" || !m.text.includes("[[")) return false;
    const pics = ((m.parsed as { pictures?: Record<string, unknown> } | null)?.pictures) ?? {};
    return [...m.text.matchAll(/\[\[([^\]]{2,60})\]\]/g)].some((x) => !pics[x[1]!.trim()]);
  });
  useEffect(() => {
    if (!missingPictures || pictureTries.current >= 20) return;
    const t = setTimeout(() => {
      pictureTries.current++;
      refresh();
    }, 15000);
    return () => clearTimeout(t);
  }, [missingPictures, messages]);
  async function sync() {
    try {
      badge(await count());
      await flush((r) => received(r));
      badge(await count());
    } catch (e) {
      tell({ reply: String(e), warn: true });
    }
  }
  useEffect(() => {
    function resume() {
      connect(navigator.onLine);
      refresh();
      void sync();
    }
    function offline() {
      connect(false);
    }
    resume();
    window.addEventListener("online", resume);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", resume);
    const timer = setInterval(() => {
      if (navigator.onLine && !document.hidden) resume();
    }, 60000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
      window.removeEventListener("focus", resume);
    };
  }, []);

  // Tab changes: remember the direction for the slide, start at the top (the chat starts at the bottom).
  // The direction is worked out during render, so the new view mounts with the right slide at once.
  const prevTab = useRef(tab),
    dirRef = useRef(""),
    switchedAt = useRef(0);
  if (prevTab.current !== tab) {
    dirRef.current = tab > prevTab.current ? "next" : "prev";
    prevTab.current = tab;
    switchedAt.current = Date.now();
  }
  const dir = dirRef.current;
  useEffect(() => {
    if (chatView) bottom();
    else document.body.scrollTo(0, 0);
  }, [tab, id, physique, reportsView]);

  function bottom() {
    requestAnimationFrame(() => document.body.scrollTo(0, document.body.scrollHeight));
  }
  // The dock (composer + last exchange) changes height: the page keeps exactly that much room under the last message.
  const dockRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = dockRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const set = () => document.documentElement.style.setProperty("--dock-h", el.offsetHeight + "px");
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  });
  // Pictures and long answers grow after they are laid out: when you were at the bottom, stay there.
  const atBottom = useRef(true);
  useEffect(() => {
    if (!chatView || typeof ResizeObserver === "undefined") return;
    const body = document.body;
    const onScroll = () => {
      atBottom.current = body.scrollHeight - (body.scrollTop + body.clientHeight) < 80;
    };
    body.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(() => {
      if (atBottom.current && anchor.current == null) body.scrollTo(0, body.scrollHeight);
    });
    const conv = document.querySelector(".conversation.full");
    if (conv) ro.observe(conv);
    if (dockRef.current) ro.observe(dockRef.current);
    return () => {
      body.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, [chatView, tab, reportsView]);
  // In the chat, new messages keep it pinned to the bottom (unless you've scrolled up to read older ones).
  useLayoutEffect(() => {
    if (!chatView || anchor.current != null) return;
    const gap = document.body.scrollHeight - (document.body.scrollTop + document.body.clientHeight);
    if (scrollAfter.current || gap < 500) bottom();
    if (!busy) scrollAfter.current = false;
  }, [messages, busy, chatView]);

  // The server saves a message before the AI answers it, so a refresh in between already brings it. From then on the
  // chat shows the saved message instead of the local copy.
  const arrived = !!sendingId && messages.some((m) => m.client_id === sendingId);
  const newClientId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  async function send(text: string) {
    const clientId = newClientId();
    scrollAfter.current = true;
    setSendingId(clientId);
    wait(text);
    tell({ user: text, pending: true });
    if (chatView) bottom();
    const createdAt = Date.now();
    try {
      if (navigator.onLine && !waiting) {
        try {
          const r = await api.send(text, undefined, { clientId, createdAt });
          received(r, text);
          return;
        } catch (e) {
          if (e instanceof ApiError || !(e instanceof TypeError)) throw e;
        }
      }
      await queue(text, undefined, clientId, createdAt);
      badge(await count());
      tell({ user: text, reply: "Offline. Saved on this phone, it sends when you're back online.", warn: true });
      if (navigator.onLine) void sync();
    } catch (e) {
      tell({ user: text, reply: e instanceof Error ? e.message : String(e), warn: true });
      throw e;
    } finally {
      wait("");
    }
  }
  // Photos staged in the composer go out together with the note; the AI decides what they show.
  async function sendPhotos(text: string) {
    if (!navigator.onLine) {
      tell({ reply: "You're offline. The photos stay here; send them when you're back online.", warn: true });
      throw new Error("Offline: photos kept for later.");
    }
    const photos = staged,
      urls = photos.map((p) => p.url),
      clientId = newClientId();
    scrollAfter.current = true;
    setSendingId(clientId);
    setPhotoBusy({ text, urls });
    setEstimating(true);
    tell({ user: text, photos: urls, pending: true, waitingText: "Looking at your photos…" });
    if (chatView) bottom();
    try {
      const body = new FormData();
      photos.forEach((p, i) => body.append("photo", p.blob, "photo-" + (i + 1) + ".jpg"));
      body.append("text", text);
      body.append("clientId", clientId);
      const { result } = await api.sendPhotos(body);
      // Sent: the bubble now shows the server's copies, so the staged previews can go.
      setStaged([]);
      setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 60000);
      tell({ user: text, photos: urls, reply: result.reply });
      if (result.type === "physique") window.dispatchEvent(new Event("physique-changed"));
      refresh();
    } catch (e) {
      // Keep the staged photos so nothing is lost; show why.
      tell({ user: text, photos: urls, reply: e instanceof Error ? e.message : String(e), warn: true });
      throw e;
    } finally {
      setPhotoBusy(undefined);
      setEstimating(false);
    }
  }
  async function undo() {
    try {
      const r = await api.undo();
      tell({ reply: r.undone ? "Last log undone" : r.reason || "Nothing to undo" });
      refresh();
    } catch (e) {
      tell({ reply: String(e), warn: true });
    }
  }

  // The last exchange collapses after 8 s, or when the page scrolls, unless it's being used.
  useEffect(() => {
    if (!expanded || pinned || busy) return;
    const t = setTimeout(() => setExpanded(false), 8000);
    const start = document.body.scrollTop;
    const scroll = () => Math.abs(document.body.scrollTop - start) > 60 && setExpanded(false);
    document.body.addEventListener("scroll", scroll, { passive: true });
    return () => {
      clearTimeout(t);
      document.body.removeEventListener("scroll", scroll);
    };
  }, [expanded, pinned, busy, exchange]);

  // Swipe left / right on the content to change tabs.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  function touchStart(e: TouchEvent) {
    swipe.current = null;
    // One swipe at a time: ignore new ones while the last tab change is still sliding in.
    if (e.touches.length !== 1 || Date.now() - switchedAt.current < 320) return;
    const t = e.target as HTMLElement;
    if (t.closest("input, textarea, select, .chart, .segmented, .side-by-side, .checkin .photos, .previews, .bottom-sheet, [data-noswipe]")) return;
    for (let el: HTMLElement | null = t; el && el !== e.currentTarget; el = el.parentElement) {
      const o = getComputedStyle(el).overflowX;
      if ((o === "auto" || o === "scroll") && el.scrollWidth > el.clientWidth) return;
    }
    swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }
  function touchEnd(e: TouchEvent) {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.changedTouches[0].clientX - s.x,
      dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < 1.6 * Math.abs(dy)) return;
    const next = tab + (dx < 0 ? 1 : -1);
    if (next >= 0 && next < tabs.length) location.hash = tabs[next];
  }

  const date = data?.date || localDate();
  // Days trained: past log days (from exercises and parsed log messages) plus today if anything is logged.
  const trainedDays = [
    ...list.flatMap((ex) => (ex.last_date && ex.last_date < date ? [ex.last_date] : [])),
    ...messages.flatMap((m) =>
      m.status === "done" &&
      m.for_date &&
      m.for_date < date &&
      m.parsed &&
      "kind" in m.parsed &&
      m.parsed.kind === "log" &&
      m.parsed.entries?.length
        ? [m.for_date]
        : [],
    ),
    ...(data?.sessions.length ? [date] : []),
  ];
  // The first-run setup lives in the Coach tab only, so it never hides logged workouts or the tabs.
  const onboarding = data?.onboarded === false && name === "Coach" && !id;
  const saved = exchange?.saved;
  const confirmation = saved?.added.map((g) => ({
    ...g,
    exercise: list.find((e) => e.id === g.exercise.id) || g.exercise,
    sets: g.sets.map((s) => data?.sessions.flatMap((x) => x.sets).find((x) => x.id === s.id) || s),
  }));
  const aiDown = !!data?.pending && data.claudeReady === false;
  // The HTTP request can finish while the coach continues in the background.
  const thinking = !!busy || !!data?.answering || (!aiDown && (isAwaiting || !!data?.pending));
  // The reply's exercise pictures live on its saved message (they arrive with the next refresh).
  const replyMessage = exchange?.reply
    ? [...messages].reverse().find((m) => m.role === "assistant" && m.text === exchange.reply)
    : undefined;
  const replyPictures =
    replyMessage?.parsed && "pictures" in replyMessage.parsed ? replyMessage.parsed.pictures : undefined;
  const card = confirmation && (
    <LogCard groups={confirmation} prs={saved?.prs} undo={undo} refresh={refresh} open={open} date={saved?.date} />
  );

  let content;
  if (physique)
    content = (
      <>
        <Back to="Progress" label="Progress" />
        <PhysiqueView />
      </>
    );
  else if (id)
    content = (
      <>
        <Back to={tabs[tab]} label={tabs[tab]} />
        <ExerciseDetail id={id} refresh={refresh} />
      </>
    );
  else
    content = (
      <>
        <header>
          <h1>{tabs[tab]}</h1>
          <span className="date">
            {mock && <em className="demo">Demo data</em>}
            {pretty(date)}
          </span>
        </header>
        {name === "Today" &&
          (data ? (
            <Today
              data={data}
              open={open}
              refresh={refresh}
              week={sunday(date)}
              days={trainedDays}
              profile={profile}
              food={foodToday}
            />
          ) : (
            <p className="empty">{error ? "You can still write a log below." : "Loading today…"}</p>
          ))}
        {name === "Food" && (
          <Food
            today={date}
            todayDay={foodToday}
            reloadToday={refresh}
            ask={(t) => void send(t).catch(() => {})}
            eatToday={data?.report?.nutrition?.eat_today}
            estimating={estimating}
          />
        )}
        {name === "Progress" && <Progress list={list} date={date} open={open} profile={profile} />}
        {name === "Exercises" && <Exercises list={list} open={open} />}
        {name === "Coach" && (
          <>
            <div className="segmented tabs-switch" role="tablist" aria-label="Coach">
              <a role="tab" aria-selected={!reportsView} aria-pressed={!reportsView} href="#Coach">
                Chat
              </a>
              <a role="tab" aria-selected={reportsView} aria-pressed={reportsView} href="#Coach/reports">
                Reports
              </a>
            </div>
            {reportsView ? (
              <Coach reports={reports} reviews={reviews} earlier={earlier} refresh={refresh} />
            ) : (
              <div className="conversation full">
                {hasMore && (
                  <Older load={loadOlder} busy={loadingOlder} />
                )}
                {!hasMore && messages.length > 0 && <p className="chat-start">Start of your conversation</p>}
                {!messages.length && !busy && (
                  <section className="card empty-card">
                    <b>Your coach is here</b>
                    <p className="muted">
                      Log sets (“bench 100 kg 3×5”), ask a question (“should I deload?”), or update your goal (“I weigh
                      84 today”). Everything goes through this one chat.
                    </p>
                  </section>
                )}
                {messages.map((m, i) => {
                  const day = (m.for_date || m.created_at || "").slice(0, 10),
                    prev = i ? (messages[i - 1].for_date || messages[i - 1].created_at || "").slice(0, 10) : "";
                  return (
                    <div key={m.id} className="msg">
                      {day && day !== prev && <p className="day-sep">{pretty(day)}</p>}
                      <div className={"bubble " + m.role} dir="auto">
                        <BubblePhotos
                          paths={
                            m.parsed && "photos" in m.parsed && m.parsed.photos?.length
                              ? m.parsed.photos
                              : m.image_path
                                ? [m.image_path]
                                : []
                          }
                        />
                        {m.role === "assistant" ? (
                          <Markdown
                            text={m.text}
                            pictures={m.parsed && "pictures" in m.parsed ? m.parsed.pictures : undefined}
                          />
                        ) : (
                          m.text
                        )}
                        {m.status === "undone" && <small>Undone</small>}
                        {m.status === "pending" && !(busy && m.client_id === sendingId) && <small className="pending-note">Waiting for the AI…</small>}
                      </div>
                    </div>
                  );
                })}
                {photoBusy && (
                  <>
                    {!arrived && (
                      <div className="bubble user" dir="auto">
                        <BubblePhotos urls={photoBusy.urls} />
                        {photoBusy.text}
                      </div>
                    )}
                    <p className="bubble assistant looking" role="status">
                      <span className="typing" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>{" "}
                      Looking at your photos…
                    </p>
                  </>
                )}
                {thinking && (
                  <>
                    {busy && !arrived && (
                      <p className="bubble user" dir="auto">
                        {busy}
                      </p>
                    )}
                    <p className="bubble assistant" role="status" aria-label="Coach is typing">
                      <span className="typing">
                        <i />
                        <i />
                        <i />
                      </span>
                    </p>
                  </>
                )}
                {!busy && exchange?.reply && exchange.warn && (
                  <p className="bubble notice-warn" role="status" dir="auto">
                    {exchange.reply}
                  </p>
                )}
                {aiDown && !exchange?.warn && (
                  <p className="bubble notice-warn" role="status">
                    AI unavailable, will parse when back
                  </p>
                )}
                {card}
              </div>
            )}
          </>
        )}
        {name === "Me" && <Me profile={profile} update={setProfile} />}
      </>
    );

  // Pick up a newer deploy by itself: reload when nothing is in progress, otherwise offer an Update button.
  const busyRef = useRef(false);
  busyRef.current =
    thinking ||
    staged.length > 0 ||
    !!photoBusy ||
    !!(document.activeElement instanceof HTMLTextAreaElement && document.activeElement.value.trim());
  useEffect(() => watchForUpdates(() => busyRef.current, () => setUpdateReady(true)), []);
  return (
    <PicturesProvider exercises={list}>
    <main className={"chat" + (onboarding ? " onboarding" : "")}>
      {updateReady && (
        <div className="status update" role="status">
          A new version of the app is ready.{" "}
          <button onClick={() => location.reload()}>Update</button>
        </div>
      )}
      {(!online || waiting > 0 || error) && (
        <div className={"status" + (!online ? " offline" : error ? " error" : "")} role="status" dir="auto">
          <span>
            {!online ? "Offline. Logs are saved on this phone." : error}
            {waiting > 0 && " " + waiting + (waiting === 1 ? " message" : " messages") + " waiting to send."}
          </span>
          {online && (
            <button
              className="ghost small"
              onClick={() => {
                refresh();
                void sync();
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {onboarding ? (
        <Onboarding
          done={(s) => {
            tell({ reply: s });
            refresh();
          }}
        />
      ) : (
        <>
          <div className="view-clip" onTouchStart={touchStart} onTouchEnd={touchEnd}>
            {/* Keyed by tab: a new tab replaces the element, so an unfinished slide never stacks. */}
            <div key={tab} className={"view " + dir}>
              {content}
            </div>
          </div>
          <div className="dock" ref={dockRef}>
            {!chatView && exchange && (exchange.user || exchange.reply || exchange.pending || exchange.photos?.length) && (
              <ExchangePanel
                exchange={exchange}
                pictures={replyPictures}
                expanded={expanded}
                busy={thinking}
                card={card}
                pin={() => pin(true)}
                expand={() => {
                  setExpanded(true);
                  pin(true);
                }}
                close={() => setExchange(undefined)}
              />
            )}
            <ChatBox
              send={send}
              photo={(s) => {
                tell({ reply: s });
                refresh();
              }}
              exercises={list}
              placeholder="Log or ask your coach…"
              staged={staged}
              stage={(add) => setStaged((old) => [...old, ...add].slice(0, MAX_PHOTOS))}
              unstage={(i) =>
                setStaged((old) => {
                  URL.revokeObjectURL(old[i].url);
                  return old.filter((_, j) => j !== i);
                })
              }
              sendPhotos={sendPhotos}
              busy={!!busy || !!photoBusy}
              showBusy={false}
            />
          </div>
          <nav>
            {tabs.map((t, i) => (
              <a key={t} aria-current={i === tab ? "page" : undefined} href={"#" + t}>
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={icons[t]} />
                </svg>
                <span>{t}</span>
              </a>
            ))}
          </nav>
        </>
      )}
    </main>
    </PicturesProvider>
  );
}

/** Photo thumbnails in a chat bubble: server paths (under /media/) or local preview URLs. */
function BubblePhotos({ paths, urls }: { paths?: string[]; urls?: string[] }) {
  const src = [
    ...(urls || []),
    ...(paths || []).map((p) => (mock || /^(blob:|data:|https?:)/.test(p) ? p : "/media/" + p)),
  ];
  if (!src.length) return null;
  return (
    <span className={"bubble-photos n" + Math.min(src.length, 4)}>
      {src.slice(0, 4).map((u, i) => (
        <a key={u + i} href={u} target="_blank" rel="noreferrer" aria-label={"Open photo " + (i + 1)}>
          <img src={u} alt="" loading="lazy" />
        </a>
      ))}
    </span>
  );
}

/** Loads older messages when it scrolls into view (infinite scroll up), or on tap. */
function Older({ load, busy }: { load: () => void; busy: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && latest.current(), { rootMargin: "200px 0px 0px" });
    // Start observing after the first scroll to the bottom, so it doesn't fire on arrival.
    const t = setTimeout(() => io.observe(el), 800);
    return () => {
      clearTimeout(t);
      io.disconnect();
    };
  }, []);
  return (
    <button ref={ref} className="ghost small earlier" disabled={busy} onClick={load}>
      {busy ? "Loading…" : "Earlier messages"}
    </button>
  );
}

/** The last thing said and answered, shown above the composer wherever you are. */
function ExchangePanel({
  exchange,
  pictures,
  expanded,
  busy,
  card,
  pin,
  expand,
  close,
}: {
  exchange: Exchange;
  pictures?: Pictures;
  expanded: boolean;
  busy: boolean;
  card: ReactNode;
  pin: () => void;
  expand: () => void;
  close: () => void;
}) {
  const waiting = busy || exchange.pending;
  if (!expanded)
    return (
      <div className="exchange-bar">
        <button className="exchange-open" onClick={expand} aria-label="Show the last reply">
          <span className={"dot" + (exchange.warn ? " warn" : "")} aria-hidden="true" />
          <span className="exchange-snippet" dir="auto">
            {waiting
              ? exchange.waitingText || "Coach is answering…"
              : plainText(exchange.reply || exchange.user || (exchange.photos?.length ? "Photos sent" : ""))}
          </span>
        </button>
        <a className="ghost small" href="#Coach">
          Open chat
        </a>
        <button className="ghost small icon-x" aria-label="Dismiss" onClick={close}>
          ×
        </button>
      </div>
    );
  return (
    <div className="exchange" onPointerDown={pin} onFocus={pin} role="region" aria-label="Last message">
      <div className="exchange-head">
        <small>Coach</small>
        <a className="ghost small" href="#Coach">
          Open chat
        </a>
        <button className="ghost small icon-x" aria-label="Dismiss" onClick={close}>
          ×
        </button>
      </div>
      {(exchange.user || !!exchange.photos?.length) && (
        <div className="ex-user" dir="auto">
          <BubblePhotos urls={exchange.photos} />
          {exchange.user}
        </div>
      )}
      {waiting ? (
        <p className="ex-reply" aria-label="Coach is answering">
          <span className="typing">
            <i />
            <i />
            <i />
          </span>
          {exchange.waitingText && <span className="waiting-text"> {exchange.waitingText}</span>}
        </p>
      ) : (
        exchange.reply && (
          <div className={"ex-reply" + (exchange.warn ? " warn" : "")} dir="auto" role="status">
            {exchange.warn ? exchange.reply : <Markdown text={exchange.reply} pictures={pictures} />}
          </div>
        )
      )}
      {!waiting && card}
    </div>
  );
}
