import type { ReactNode } from "react";
import type { Pictures } from "../api";
import { ExerciseImage } from "./ExerciseImage";
import { asExercise, find, usePictureSheet } from "./Pictures";

/**
 * A small, safe Markdown renderer for coach answers. It builds React nodes from text (never raw HTML).
 * Supported: paragraphs and line breaks, "- " / "* " / "• " / "1." lists (one nested level), ### and #### headings,
 * **bold**, *italic*, `code`, and [[Exercise Name]] as an inline exercise chip. Everything else stays plain text.
 */

type Item = { text: string; ordered: boolean; children: Item[] };
type Block =
  | { kind: "p"; lines: string[] }
  | { kind: "h"; level: 3 | 4; text: string }
  | { kind: "list"; ordered: boolean; items: Item[] };

const LIST = /^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/;

function parse(src: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] | null = null;
  let list: { ordered: boolean; items: Item[] } | null = null;
  const close = () => {
    if (para?.length) blocks.push({ kind: "p", lines: para });
    if (list?.items.length) blocks.push({ kind: "list", ...list });
    para = null;
    list = null;
  };
  for (const raw of src.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) {
      close();
      continue;
    }
    const h = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (h) {
      close();
      // # and ## are shown at the small heading size too: answers stay compact.
      blocks.push({ kind: "h", level: h[1].length >= 4 ? 4 : 3, text: h[2] });
      continue;
    }
    const m = line.match(LIST);
    if (m) {
      const indent = m[1].replace(/\t/g, "  ").length,
        ordered = !!m[3],
        item: Item = { text: m[4], ordered, children: [] };
      if (para) {
        blocks.push({ kind: "p", lines: para });
        para = null;
      }
      if (!list) list = { ordered, items: [] };
      const parent = list.items.at(-1);
      if (indent >= 2 && parent) parent.children.push(item);
      else list.items.push(item);
      continue;
    }
    // A plain line right after a list item continues that item.
    if (list && /^\s{2,}/.test(raw) && list.items.length) {
      const last = list.items.at(-1)!;
      (last.children.at(-1) || last).text += " " + line.trim();
      continue;
    }
    if (list) {
      blocks.push({ kind: "list", ...list });
      list = null;
    }
    (para ||= []).push(line.trim());
  }
  close();
  return blocks;
}

const INLINE = /(\[\[[^\]\n]+\]\]|\*\*[^*\n]+\*\*|`[^`\n]+`|(?<![*\w])\*(?![\s*])[^*\n]+?\*(?!\*)|(?<![_\w])_(?![\s_])[^_\n]+?_(?![_\w]))/g;

function Chip({ name, pictures }: { name: string; pictures?: Pictures }) {
  const sheet = usePictureSheet();
  const pic = find(pictures, name);
  if (!pic?.image_path)
    return (
      <span className="ex-chip plain" dir="auto">
        {name}
      </span>
    );
  return (
    <button type="button" className="ex-chip" onClick={() => sheet(name, pic)} aria-label={"Show " + name}>
      <span className="chip-thumb">
        <ExerciseImage ex={asExercise(name, pic)} lazy hideOnError />
      </span>
      <span dir="auto">{name}</span>
    </button>
  );
}

function inline(text: string, pictures: Pictures | undefined, key = ""): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0,
    i = 0;
  for (const m of text.matchAll(INLINE)) {
    const t = m[0],
      at = m.index!;
    if (at > last) out.push(text.slice(last, at));
    const k = key + "-" + i++;
    if (t.startsWith("[[")) out.push(<Chip key={k} name={t.slice(2, -2).trim()} pictures={pictures} />);
    else if (t.startsWith("**")) {
      const inner = t.slice(2, -2);
      out.push(
        <strong key={k} className={/\d/.test(inner) ? "md-num" : undefined}>
          {inline(inner, pictures, k)}
        </strong>,
      );
    } else if (t.startsWith("`")) out.push(<code key={k}>{t.slice(1, -1)}</code>);
    else out.push(<em key={k}>{inline(t.slice(1, -1), pictures, k)}</em>);
    last = at + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function List({ items, ordered, pictures, k }: { items: Item[]; ordered: boolean; pictures?: Pictures; k: string }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className="md-list">
      {items.map((it, i) => (
        <li key={i} dir="auto">
          {inline(it.text, pictures, k + i)}
          {!!it.children.length && (
            <List items={it.children} ordered={it.children[0].ordered} pictures={pictures} k={k + i + "c"} />
          )}
        </li>
      ))}
    </Tag>
  );
}

export function Markdown({ text, pictures }: { text: string; pictures?: Pictures }) {
  return (
    <div className="md">
      {parse(text).map((b, i) => {
        if (b.kind === "h") {
          const H = b.level === 3 ? "h3" : "h4";
          return (
            <H key={i} dir="auto">
              {inline(b.text, pictures, "h" + i)}
            </H>
          );
        }
        if (b.kind === "list") return <List key={i} items={b.items} ordered={b.ordered} pictures={pictures} k={"l" + i} />;
        return (
          <p key={i} dir="auto">
            {b.lines.map((l, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {inline(l, pictures, "p" + i + "-" + j)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

/** The same text without Markdown marks, for one-line previews. */
export function plainText(text: string) {
  return text
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, "")
    .replace(/\s*\n\s*/g, " · ")
    .trim();
}
