"use client";

import { AnimatePresence, motion } from "motion/react";
import { ContinueList, useLocalDocs } from "@/components/ContinueEditing";
import { useMyTools, YourToolsRow } from "@/components/YourTools";
import { ENTER_T, EXIT_T } from "@/components/motion/primitives";
import { cn } from "@/lib/utils";

/**
 * For a returning visitor: the documents they were editing on this device
 * and their pinned and recent tools, right under the hero. Everything comes
 * from this browser, so a first visit (or blocked site data) shows nothing.
 */
export function PickUp() {
  const { state, clearRecent } = useMyTools();
  const { docs, total, remove } = useLocalDocs(3);
  const hasTools = state.pinned.length + state.recent.length > 0;
  const hasDocs = docs.length > 0;
  const show = hasTools || hasDocs;

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.section
          key="pickup"
          aria-labelledby="pickup-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: ENTER_T }}
          exit={{ opacity: 0, transition: EXIT_T }}
          className="border-t border-border py-12 sm:py-16"
        >
          <div className="container">
            <h2 id="pickup-title" className="text-2xl font-bold tracking-tight sm:text-3xl">
              Pick up where you left off
            </h2>
            {/* Columns may shrink below their content: a long file name is cut short, not the page widened. */}
            <div className={cn("mt-6 grid grid-cols-1 gap-8", hasDocs && hasTools && "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-12")}>
              {hasDocs && <ContinueList docs={docs} total={total} onRemove={remove} headingLevel={3} moreHref="/tools/edit-pdf#continue" />}
              {hasTools && <YourToolsRow my={state} onClearRecent={clearRecent} headingLevel={3} />}
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
