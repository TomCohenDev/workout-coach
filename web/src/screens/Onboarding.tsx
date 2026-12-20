import { useState } from "react";
import { api } from "../api";
import { ChatBox } from "../components/ChatBox";
export function Onboarding({ done }: { done: (s: string) => void }) {
  const [lines, set] = useState([
      "What are you training for, and how many days a week can you train?",
    ]),
    [busy, wait] = useState(false);
  return (
    <>
      <section className="welcome">
        <svg viewBox="0 0 240 170" aria-hidden="true">
          <g
            transform="rotate(-28 120 85)"
            stroke="currentColor"
            strokeWidth="2"
            fill="var(--panel-2)"
          >
            <rect
              x="12"
              y="77"
              width="216"
              height="16"
              rx="5"
              fill="currentColor"
            />
            {[0, 1].map((i) => (
              <g
                key={i}
                transform={i ? "translate(240 0) scale(-1 1)" : undefined}
              >
                {[26, 44, 62].map((x, j) => (
                  <rect
                    key={x}
                    x={x}
                    y={57 - j * 13}
                    width="17"
                    height={56 + j * 26}
                    rx="7"
                  />
                ))}
              </g>
            ))}
          </g>
        </svg>
        <small className="kicker">Training setup</small>
        <h1>Meet your coach</h1>
        <p>
          Tell me about your goals and schedule so I can build your first plan.
        </p>
      </section>
      {lines.map((s, i) => (
        <p className={"bubble " + (i % 2 ? "user" : "assistant")} dir="auto" key={i}>
          {s}
        </p>
      ))}
      {lines.length === 1 && !busy && (
        <aside className="example">
          <small>Try saying</small>
          “I want to get stronger. I can train three days a week for 45
          minutes.”
        </aside>
      )}
      <ChatBox
        busy={busy}
        placeholder="Tell your coach…"
        send={async (s) => {
          wait(true);
          try {
            const r = await api.onboard(s);
            set([...lines, s, r.reply]);
            if (r.done) done(r.reply);
            requestAnimationFrame(() =>
              document.body.scrollTo(0, document.body.scrollHeight),
            );
          } finally {
            wait(false);
          }
        }}
      />
    </>
  );
}
