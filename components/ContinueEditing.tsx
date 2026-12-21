"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, FileText, Trash2 } from "lucide-react";
import { ENTER_T, EXIT_T, staggerDelay } from "@/components/motion/primitives";
import { deleteLocalDoc, listLocalDocSummaries } from "@/lib/local-store";
import { docTitle, editedLabel, localDocHref, pagesLabel, recentDocs, type LocalDocSummary } from "@/lib/local-docs";
import { cn, formatBytes } from "@/lib/utils";
import { focusableAfter } from "@/components/list-focus";

/**
 * Documents opened in the editor without an account, newest first. Loaded
 * after the page shows; site data blocked or no IndexedDB reads as none.
 */
export function useLocalDocs(max = 3) {
  const [docs, setDocs] = useState<LocalDocSummary[]>([]);
  const [all, setAll] = useState(0);
  const load = useCallback(() => {
    listLocalDocSummaries()
      .then((list) => {
        setAll(list.length);
        setDocs(recentDocs(list, max));
      })
      .catch(() => {
        setAll(0);
        setDocs([]);
      });
  }, [max]);
  useEffect(() => {
    load();
    // Coming Back to this page from the editor shows the newest edit.
    window.addEventListener("pageshow", load);
    return () => window.removeEventListener("pageshow", load);
  }, [load]);
  const remove = useCallback(
    async (id: string) => {
      await deleteLocalDoc(id);
      load();
    },
    [load]
  );
  return { docs, total: all, remove };
}

function DocRow({
  doc,
  index,
  onRemove,
  rowRef,
}: {
  doc: LocalDocSummary;
  index: number;
  onRemove: (id: string) => Promise<void>;
  rowRef: (el: HTMLAnchorElement | null) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const askRef = useRef<HTMLButtonElement>(null);
  const title = docTitle(doc.name);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
    else if (wasConfirming.current) askRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, transition: { ...ENTER_T, delay: staggerDelay(index) } }}
      exit={{ opacity: 0, transition: EXIT_T }}
      className="paper-card flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl p-2"
    >
      <Link
        ref={rowRef}
        href={localDocHref(doc.id)}
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
          <FileText className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold transition-colors duration-200 group-hover:text-primary" title={title}>
            {title}
          </span>
          <span className="block text-xs text-muted-foreground">
            {editedLabel(doc.updatedAt)} · {pagesLabel(doc.pageCount)}
            {doc.size > 0 && <span className="hidden sm:inline"> · {formatBytes(doc.size)}</span>}
          </span>
        </span>
        <span className="hidden items-center gap-1 text-sm font-medium text-primary sm:inline-flex">
          Continue
          <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transform-none" />
        </span>
      </Link>
      <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">
        {confirming ? (
          <>
            <span className="mr-1 text-xs text-muted-foreground" id={`remove-${doc.id}`}>
              {failed ? "Couldn't remove it." : "Remove from this device?"}
            </span>
            <button
              ref={confirmRef}
              type="button"
              aria-describedby={`remove-${doc.id}`}
              onClick={() => {
                onRemove(doc.id).catch(() => setFailed(true));
              }}
              className="inline-flex h-11 items-center rounded-full bg-destructive px-4 text-sm font-medium text-destructive-foreground transition-colors hover:bg-destructive/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Remove
            </button>
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                setConfirming(false);
              }}
              className="inline-flex h-11 items-center rounded-full px-4 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Keep
            </button>
          </>
        ) : (
          <button
            ref={askRef}
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Remove ${title} from this device`}
            className="flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
    </motion.li>
  );
}

/**
 * "Continue editing": the documents kept on this device from the editor, so
 * a visitor without an account can pick up where they left off. Renders
 * nothing when there are none.
 */
export function ContinueList({
  docs,
  total,
  onRemove,
  headingLevel = 2,
  moreHref,
  className,
}: {
  docs: LocalDocSummary[];
  total: number;
  onRemove: (id: string) => Promise<void>;
  headingLevel?: 2 | 3;
  /** Where the rest are listed, when this list shows only some. */
  moreHref?: string;
  className?: string;
}) {
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const rootRef = useRef<HTMLDivElement>(null);
  if (!docs.length) return null;
  const Heading = headingLevel === 2 ? "h2" : "h3";

  // After a removal, focus moves to the next document (or the one before).
  // When the last one goes the list goes with it, so focus moves on to the
  // next control on the page, never to the page's start.
  async function remove(id: string) {
    const i = docs.findIndex((d) => d.id === id);
    const nextId = docs[i + 1]?.id ?? docs[i - 1]?.id;
    const after = nextId ? null : focusableAfter(rootRef.current);
    await onRemove(id);
    requestAnimationFrame(() => {
      const el = nextId ? links.current.get(nextId) : after;
      if (el?.isConnected) el.focus();
    });
  }

  return (
    <div ref={rootRef} className={className}>
      <Heading className={cn("mb-3 font-display font-bold", headingLevel === 2 ? "text-2xl" : "text-xl")}>Continue editing</Heading>
      <ul className="space-y-2">
        <AnimatePresence initial={false}>
          {docs.map((d, i) => (
            <DocRow
              key={d.id}
              doc={d}
              index={i}
              onRemove={remove}
              rowRef={(el) => {
                if (el) links.current.set(d.id, el);
                else links.current.delete(d.id);
              }}
            />
          ))}
        </AnimatePresence>
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">
        Kept in this browser only, until you remove them.
        {total > docs.length && moreHref && (
          <>
            {" "}
            <Link href={moreHref} className="tap font-medium text-primary underline-offset-2 hover:underline">
              See all {total}
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

/** Self-contained "Continue editing" list, e.g. under the editor's dropzone. */
export function ContinueEditing({
  className,
  headingLevel,
  max,
  moreHref,
}: {
  className?: string;
  headingLevel?: 2 | 3;
  max?: number;
  /** Where the rest are listed, when `max` leaves some out. */
  moreHref?: string;
}) {
  const { docs, total, remove } = useLocalDocs(max);
  return (
    <AnimatePresence>
      {docs.length > 0 && (
        <motion.div key="continue" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: ENTER_T }} exit={{ opacity: 0, transition: EXIT_T }}>
          <ContinueList docs={docs} total={total} onRemove={remove} headingLevel={headingLevel} moreHref={moreHref} className={className} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
