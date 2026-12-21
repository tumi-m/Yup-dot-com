"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CornerDownLeft, Pin, Search, X } from "lucide-react";
import { TOOLS } from "@/lib/tools";
import { isPinned } from "@/lib/my-tools";
import { allMatchesHref, flatTools, isQuickFindShortcut, matchesBeyondList, moveActive, opensQuickFind, quickFindGroups, shortcutLabel } from "@/components/quick-find";
import { useHydrated, useMyTools } from "@/components/YourTools";
import { cn } from "@/lib/utils";

/** Opens the search from anywhere on the page: the header's button sends this. */
export const QUICK_FIND_OPEN = "pdfw-quick-find-open";

export function openQuickFind() {
  window.dispatchEvent(new Event(QUICK_FIND_OPEN));
}

/**
 * The header's search button: "Search tools" with the shortcut on wide
 * screens, an icon on phones.
 */
export function QuickFindButton({ compact = false, className }: { compact?: boolean; className?: string }) {
  const hydrated = useHydrated();
  const label = hydrated ? shortcutLabel(navigator.platform || navigator.userAgent) : "Ctrl K";
  return (
    <button
      type="button"
      onClick={openQuickFind}
      aria-label="Search tools"
      aria-keyshortcuts="Control+K Meta+K"
      className={cn(
        compact
          ? "flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          : "flex h-10 items-center gap-2 rounded-full border border-foreground/15 bg-foreground/[0.04] pl-3.5 pr-2 text-sm text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11",
        className
      )}
    >
      <Search className={compact ? "h-5 w-5" : "h-4 w-4"} />
      {!compact && (
        <>
          <span>Search tools</span>
          <kbd className="rounded-md border border-foreground/20 px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">
            {label}
          </kbd>
        </>
      )}
    </button>
  );
}

/**
 * A quick tool search, opened with Ctrl+K (⌘K on a Mac) or the header's
 * button on any page with the site header. Nothing typed shows the visitor's
 * own tools and the most used; arrows move, Enter opens, Escape closes.
 */
export function QuickFind() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const { state: my } = useMyTools();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isQuickFindShortcut(e, navigator.platform || navigator.userAgent)) return;
      const mine = contentRef.current;
      const other = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).some((d) => d !== mine);
      if (!opensQuickFind(!!mine, other)) return;
      e.preventDefault();
      setOpen((o) => !o);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(QUICK_FIND_OPEN, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(QUICK_FIND_OPEN, onOpen);
    };
  }, []);

  // Each opening starts fresh.
  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
    }
  }, [open]);

  const groups = useMemo(() => quickFindGroups(query, TOOLS, my), [query, my]);
  const flat = useMemo(() => flatTools(groups), [groups]);
  const inAll = useMemo(() => matchesBeyondList(query, TOOLS), [query]);
  const current = flat[Math.min(active, flat.length - 1)];
  const optionId = (slug: string) => `${listId}-${slug}`;

  // Keep the highlighted tool in view as the arrows move.
  useEffect(() => {
    if (!current) return;
    document.getElementById(optionId(current.slug))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.slug]);

  // Enter follows the highlighted tool's own link, so it navigates exactly as a click does.
  function go(slug: string) {
    document.getElementById(optionId(slug))?.click();
  }

  let index = -1;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:duration-200 data-[state=closed]:duration-fast" />
        <DialogPrimitive.Content
          ref={contentRef}
          onOpenAutoFocus={(e) => {
            const was = document.activeElement;
            returnTo.current = was instanceof HTMLElement && was !== document.body ? was : null;
            e.preventDefault();
            inputRef.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            // Opened from code or a shortcut: focus goes back to where it was.
            const el = returnTo.current;
            returnTo.current = null;
            if (!el?.isConnected) return;
            e.preventDefault();
            el.focus({ preventScroll: true });
          }}
          className="fixed left-1/2 top-[max(1rem,12vh)] z-50 flex max-h-[min(36rem,calc(100dvh-max(1rem,12vh)-1rem))] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl shadow-primary/10 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=open]:duration-base data-[state=closed]:duration-fast data-[state=open]:ease-out data-[state=closed]:ease-in motion-reduce:data-[state=closed]:zoom-out-100 motion-reduce:data-[state=open]:zoom-in-100"
        >
          <DialogPrimitive.Title className="sr-only">Search tools</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Type to find a tool. Use the arrow keys to choose, Enter to open it, and Escape to close.
          </DialogPrimitive.Description>
          <div className="relative flex items-center border-b border-border/70">
            <Search aria-hidden className="pointer-events-none absolute left-4 h-5 w-5 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={flat.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={current ? optionId(current.slug) : undefined}
              aria-label="Search tools"
              placeholder="What do you want to do?"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                // Enter that picks a word while typing Chinese, Japanese or Korean isn't a choice of tool.
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  if (current) {
                    e.preventDefault();
                    go(current.slug);
                  }
                  return;
                }
                // Home and End stay with the text being typed.
                if (e.key === "Home" || e.key === "End") return;
                const next = moveActive(e.key, Math.min(active, flat.length - 1), flat.length);
                if (next === null) return;
                e.preventDefault();
                setActive(next);
              }}
              className="h-14 w-full bg-transparent pl-12 pr-14 text-base outline-none placeholder:text-muted-foreground"
            />
            <DialogPrimitive.Close
              className="absolute right-1.5 flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <div ref={listRef} id={listId} role="listbox" aria-label="Tools" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            {groups.map((g) => (
              <div key={g.id} role="group" aria-labelledby={`${listId}-${g.id}`} className="pb-1">
                <div id={`${listId}-${g.id}`} role="presentation" className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  {g.label}
                </div>
                {g.tools.map((t) => {
                  index += 1;
                  const i = index;
                  const selected = i === Math.min(active, flat.length - 1);
                  return (
                    <Link
                      key={`${g.id}-${t.slug}`}
                      id={optionId(t.slug)}
                      role="option"
                      aria-selected={selected}
                      tabIndex={-1}
                      href={`/tools/${t.slug}`}
                      onMouseMove={() => active !== i && setActive(i)}
                      onClick={() => setOpen(false)}
                      className={cn(
                        "flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 text-sm outline-none transition-colors duration-100",
                        selected ? "bg-primary/10 text-foreground" : "text-foreground/90"
                      )}
                    >
                      <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", t.tint)}>
                        <t.icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{t.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{t.description}</span>
                      </span>
                      {isPinned(my, t.slug) && <Pin aria-label="Pinned" className="h-3.5 w-3.5 shrink-0 -rotate-45 fill-current text-primary/70" />}
                      {selected && <CornerDownLeft aria-hidden className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" />}
                    </Link>
                  );
                })}
              </div>
            ))}
            {inAll > 0 && (
              <div className="px-3 pb-2 pt-1 text-sm">
                <Link href={allMatchesHref(query)} onClick={() => setOpen(false)} className="tap font-medium text-primary underline-offset-2 hover:underline">
                  See all {inAll} matching tools
                </Link>
              </div>
            )}
            {!flat.length && (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
                <p>No tool matches that.</p>
                <Link href="/tools" onClick={() => setOpen(false)} className="tap font-medium text-primary underline-offset-2 hover:underline">
                  Browse all tools
                </Link>
              </div>
            )}
          </div>
          <p aria-live="polite" className="sr-only">
            {query.trim() ? (flat.length ? `${flat.length} tool${flat.length === 1 ? "" : "s"}` : "No match") : ""}
          </p>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
