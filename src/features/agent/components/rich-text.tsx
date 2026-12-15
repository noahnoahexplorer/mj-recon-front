import { Fragment, type ReactNode } from "react";

import { cn } from "@/lib/utils";

type Block = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: string[] };

const BULLET = /^\s*[-•*]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;

function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.replace(/^#{1,6}\s+/, "").trimEnd();
    const last = blocks.at(-1);
    if (!line.trim()) {
      if (last && !(last.kind === "p" && last.lines.length === 0)) blocks.push({ kind: "p", lines: [] });
      continue;
    }
    if (BULLET.test(line)) {
      const item = line.replace(BULLET, "");
      if (last?.kind === "ul") last.items.push(item);
      else blocks.push({ kind: "ul", items: [item] });
    } else if (NUMBER.test(line)) {
      const item = line.replace(NUMBER, "");
      if (last?.kind === "ol") last.items.push(item);
      else blocks.push({ kind: "ol", items: [item] });
    } else if (last?.kind === "p") {
      last.lines.push(line);
    } else {
      blocks.push({ kind: "p", lines: [line] });
    }
  }
  return blocks.filter((b) => (b.kind === "p" ? b.lines.length > 0 : b.items.length > 0));
}

/** **bold** and `code`, nothing else: the answer is plain words, not a document. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={i} className="rounded-[5px] bg-ink/[0.06] px-1 py-px font-mono text-[0.9em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/**
 * What MJ AI says, set as text: paragraphs, short lists, bold. Rendered from plain strings (no
 * HTML is ever interpreted). While `streaming`, a caret follows the last word.
 */
export function RichText({ text, streaming = false, className }: { text: string; streaming?: boolean; className?: string }) {
  const blocks = toBlocks(text);
  const caret = streaming ? (
    <span aria-hidden className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[0.18em] animate-caret rounded-full bg-accent" />
  ) : null;

  return (
    <div className={cn("flex flex-col gap-2 text-[14.5px] leading-[1.6] text-ink mobile:text-[15.5px]", className)}>
      {blocks.map((b, i) => {
        const last = i === blocks.length - 1;
        if (b.kind === "p") {
          return (
            <p key={i} className="[overflow-wrap:anywhere]">
              {b.lines.map((line, j) => (
                <Fragment key={j}>
                  {j > 0 ? <br /> : null}
                  {inline(line)}
                </Fragment>
              ))}
              {last ? caret : null}
            </p>
          );
        }
        const List = b.kind === "ul" ? "ul" : "ol";
        return (
          <List
            key={i}
            className={cn(
              "flex flex-col gap-1 pl-5 marker:text-ink-4",
              b.kind === "ul" ? "list-disc" : "list-decimal marker:tnum",
            )}
          >
            {b.items.map((item, j) => (
              <li key={j} className="pl-0.5 [overflow-wrap:anywhere]">
                {inline(item)}
                {last && j === b.items.length - 1 ? caret : null}
              </li>
            ))}
          </List>
        );
      })}
      {blocks.length === 0 ? caret : null}
    </div>
  );
}
