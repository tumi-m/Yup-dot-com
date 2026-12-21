"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Pin, X } from "lucide-react";
import { ENTER_T, EXIT_T, staggerDelay } from "@/components/motion/primitives";
import { getTool, type ToolMeta } from "@/lib/tools";
import {
  EMPTY_MY_TOOLS,
  MAX_PINNED,
  MY_TOOLS_EVENT,
  MY_TOOLS_KEY,
  isPinned,
  parseMyTools,
  readMyToolsRaw,
  withPinToggled,
  withRecent,
  withRecentCleared,
  writeMyTools,
  yourTools,
  type MyTools,
} from "@/lib/my-tools";
import { cn } from "@/lib/utils";
import { focusableAfter } from "@/components/list-focus";

const known = (slug: string) => !!getTool(slug);

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === MY_TOOLS_KEY) onChange();
  };
  window.addEventListener(MY_TOOLS_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(MY_TOOLS_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const noSubscribe = () => () => {};

/** False on the server and in the first render, so stored lists never cause a hydration mismatch. */
export function useHydrated(): boolean {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

/**
 * The visitor's recent and pinned tools, from this browser. Every view on
 * the page (and in other tabs) updates when they change.
 */
export function useMyTools() {
  const raw = useSyncExternalStore(subscribe, () => readMyToolsRaw(), () => null);
  const state = useMemo(() => parseMyTools(raw, known), [raw]);
  const ready = useHydrated();

  const recordVisit = useCallback((slug: string) => {
    const now = parseMyTools(readMyToolsRaw(), known);
    const next = withRecent(now, slug);
    if (next !== now) writeMyTools(next);
  }, []);

  /** Returns "full" when the pins are full and nothing changed. */
  const togglePin = useCallback((slug: string): "pinned" | "unpinned" | "full" | "failed" => {
    const now = parseMyTools(readMyToolsRaw(), known);
    const { state: next, full } = withPinToggled(now, slug);
    if (full) return "full";
    if (!writeMyTools(next)) return "failed";
    return isPinned(next, slug) ? "pinned" : "unpinned";
  }, []);

  const clearRecent = useCallback(() => {
    writeMyTools(withRecentCleared(parseMyTools(readMyToolsRaw(), known)));
  }, []);

  return { state: ready ? state : EMPTY_MY_TOOLS, ready, recordVisit, togglePin, clearRecent };
}

/** Puts the tool at the front of the visitor's recent tools when its page opens. */
export function RecordToolVisit({ slug }: { slug: string }) {
  const { recordVisit } = useMyTools();
  useEffect(() => recordVisit(slug), [slug, recordVisit]);
  return null;
}

/** Pin or unpin this tool. Pinned tools lead the visitor's own list. */
export function PinToolButton({ slug, className }: { slug: string; className?: string }) {
  const { state, ready, togglePin } = useMyTools();
  const [note, setNote] = useState({ text: "", warn: false });
  const pinned = isPinned(state, slug);
  const name = getTool(slug)?.name ?? "this tool";

  return (
    <span className={cn("inline-flex flex-col items-center gap-1", className)}>
      <button
        type="button"
        aria-pressed={pinned}
        disabled={!ready}
        onClick={() => {
          const r = togglePin(slug);
          // The button itself shows a pin worked; only a refusal is shown in words.
          setNote(
            r === "full"
              ? { text: `You can pin up to ${MAX_PINNED} tools. Unpin one first.`, warn: true }
              : r === "failed"
                ? { text: "This browser won't keep pins. Allow site storage to use them.", warn: true }
                : { text: r === "pinned" ? `${name} pinned. Find it under Your tools.` : `${name} unpinned.`, warn: false }
          );
        }}
        className={cn(
          "inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-[background-color,border-color,color,transform] duration-200 hover:duration-100 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-0 motion-reduce:active:scale-100",
          pinned
            ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
            : "paper-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
        )}
      >
        <Pin className={cn("h-4 w-4 transition-transform duration-200", pinned && "-rotate-45 fill-current")} />
        {pinned ? "Pinned" : "Pin tool"}
      </button>
      <span role="status" className={cn("text-xs text-muted-foreground", !note.warn && "sr-only")}>
        {note.text}
      </span>
    </span>
  );
}

function ToolChip({ tool, pinned, index }: { tool: ToolMeta; pinned: boolean; index: number }) {
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0, transition: { ...ENTER_T, delay: staggerDelay(index) } }}
      exit={{ opacity: 0, transition: EXIT_T }}
    >
      <Link
        href={`/tools/${tool.slug}`}
        className="paper-card group flex min-h-11 items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-sm font-medium hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", tool.tint)}>
          <tool.icon className="h-4 w-4" />
        </span>
        <span className="transition-colors duration-200 group-hover:text-primary">{tool.name}</span>
        {pinned && (
          <>
            <Pin aria-hidden className="h-3.5 w-3.5 -rotate-45 fill-current text-primary/70" />
            <span className="sr-only">, pinned</span>
          </>
        )}
      </Link>
    </motion.li>
  );
}

/**
 * The visitor's pinned and recent tools as a row of chips, with a way to
 * clear the recent ones. Renders nothing until there is something to show.
 */
export function YourToolsRow({
  my,
  onClearRecent,
  headingLevel = 2,
  className,
}: {
  my: MyTools;
  onClearRecent: () => void;
  headingLevel?: 2 | 3;
  className?: string;
}) {
  const entries = yourTools(my)
    .map((e) => ({ ...e, tool: getTool(e.slug) }))
    .filter((e): e is { slug: string; pinned: boolean; tool: ToolMeta } => !!e.tool);
  const rootRef = useRef<HTMLDivElement>(null);
  if (!entries.length) return null;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const hasRecent = entries.some((e) => !e.pinned);

  // "Clear recent" goes once it is pressed (and the whole row, with nothing
  // pinned): focus moves to the first pinned tool, or on to the next control.
  function clearRecent() {
    const root = rootRef.current;
    const after = entries.some((e) => e.pinned) ? null : focusableAfter(root);
    onClearRecent();
    requestAnimationFrame(() => {
      const el = after ?? root?.querySelector<HTMLElement>("ul a");
      if (el?.isConnected) el.focus();
    });
  }

  return (
    <div ref={rootRef} className={className}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <Heading className={cn("font-display font-bold", headingLevel === 2 ? "text-2xl" : "text-xl")}>Your tools</Heading>
        {hasRecent && (
          <button
            type="button"
            onClick={clearRecent}
            className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden className="h-3.5 w-3.5" /> Clear recent
          </button>
        )}
      </div>
      <ul className="flex flex-wrap gap-2" aria-label="Your pinned and recent tools">
        <AnimatePresence initial={false}>
          {entries.map((e, i) => (
            <ToolChip key={e.slug} tool={e.tool} pinned={e.pinned} index={i} />
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}

/** Self-contained "Your tools" row for pages that show nothing else from this browser. */
export function YourTools({ className, headingLevel }: { className?: string; headingLevel?: 2 | 3 }) {
  const { state, clearRecent } = useMyTools();
  return <YourToolsRow my={state} onClearRecent={clearRecent} className={className} headingLevel={headingLevel} />;
}
