"use client";

import { ArrowDown, Check } from "lucide-react";
import { Reveal, useAmbient } from "@/components/motion/primitives";
import { cn } from "@/lib/utils";

/*
 * The moving pictures on Scan to PDF. Every loop is CSS on transform and
 * opacity (the scan-* rules in globals.css), pauses offscreen and, with
 * reduced motion, rests on its finished frame.
 */

/** Grey bars standing in for lines of writing on a small page. */
function Lines({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <span className={cn("absolute inset-x-[18%] flex flex-col gap-[9%]", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className={cn("h-[2px] rounded-full bg-slate-400/80", i === rows - 1 ? "w-3/5" : "w-full")} />
      ))}
    </span>
  );
}

/**
 * A photographed page being scanned: the corners are found, a beam passes
 * over it, then it straightens and comes out clean.
 */
export function ScanDemo({ className }: { className?: string }) {
  const ref = useAmbient<HTMLDivElement>();
  return (
    <div ref={ref} aria-hidden className={cn("relative mx-auto h-36 w-44", className)}>
      <span className="scan-glow absolute inset-6 rounded-full bg-primary/20 blur-2xl" />
      <div className="scan-demo-sheet absolute left-1/2 top-1/2 -ml-9 -mt-12 h-24 w-[4.5rem]">
        <div className="relative h-full w-full overflow-hidden rounded-md border border-border bg-white shadow-lg shadow-primary/10">
          <span className="absolute left-[18%] top-[12%] h-[5px] w-2/5 rounded-full bg-slate-700/80" />
          <Lines rows={6} className="top-[28%] h-[60%]" />
          {/* The shadow and yellow cast of a photo, cleared when the page is done. */}
          <span className="scan-demo-shade absolute inset-0 bg-gradient-to-br from-slate-500/45 via-slate-300/20 to-amber-300/45 opacity-0" />
          <span className="scan-demo-beam absolute inset-x-0 top-0 h-7 border-b-2 border-primary bg-gradient-to-b from-transparent to-primary/35 opacity-0" />
        </div>
        <div className="scan-demo-brackets absolute -inset-2">
          <span className="absolute left-0 top-0 h-3.5 w-3.5 rounded-tl-[5px] border-l-2 border-t-2 border-primary" />
          <span className="absolute right-0 top-0 h-3.5 w-3.5 rounded-tr-[5px] border-r-2 border-t-2 border-primary" />
          <span className="absolute bottom-0 left-0 h-3.5 w-3.5 rounded-bl-[5px] border-b-2 border-l-2 border-primary" />
          <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-br-[5px] border-b-2 border-r-2 border-primary" />
        </div>
        <span className="scan-demo-check absolute -bottom-3 -right-3 flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-white shadow-md shadow-emerald-500/30">
          <Check className="h-4 w-4" strokeWidth={3} />
        </span>
      </div>
    </div>
  );
}

/** Step 1: a phone takes a photo of the page. */
function PhotographArt() {
  return (
    <div className="relative h-[4.5rem] w-11 rounded-[10px] border-2 border-foreground/70 bg-card shadow-sm">
      <span className="absolute inset-x-1 bottom-3.5 top-1 overflow-hidden rounded-[5px] bg-muted">
        <span className="absolute left-1/2 top-1/2 -ml-3 -mt-4 h-8 w-6 -rotate-6 rounded-[2px] bg-white shadow-sm">
          <Lines rows={4} className="top-[18%] h-[64%]" />
        </span>
        <span className="scan-s1-flash absolute inset-0 bg-white opacity-0" />
      </span>
      <span className="scan-s1-shutter absolute bottom-[3px] left-1/2 -ml-1 h-2 w-2 rounded-full border border-foreground/70" />
      <span className="scan-s1-count absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground shadow">
        1
      </span>
    </div>
  );
}

/** Step 2: the outline is dragged out to the page's corners. */
function CornersArt() {
  const handle = "absolute h-2.5 w-2.5 rounded-full border-2 border-primary bg-card";
  return (
    <div className="relative h-16 w-12 -rotate-6">
      <span className="absolute inset-0 rounded-[3px] border border-border bg-white shadow-sm">
        <Lines rows={5} className="top-[16%] h-[68%]" />
      </span>
      <span className="scan-s2-box absolute -inset-1 origin-top-left rounded-[4px] border-2 border-primary bg-primary/10">
        <span className={cn(handle, "-left-1.5 -top-1.5")} />
        <span className={cn(handle, "-right-1.5 -top-1.5")} />
        <span className={cn(handle, "-bottom-1.5 -left-1.5")} />
        <span className={cn(handle, "-bottom-1.5 -right-1.5")} />
        <span className="scan-s2-touch absolute -bottom-3 -right-3 h-6 w-6 rounded-full bg-primary/30 opacity-0 ring-2 ring-primary/40" />
      </span>
    </div>
  );
}

/** Step 3: the finished PDF comes down. */
function DownloadArt() {
  return (
    <div className="relative h-16 w-12">
      <span className="scan-s3-page absolute inset-0 rounded-[3px] border border-border bg-white shadow-sm">
        <span className="absolute left-1 top-1 rounded-[2px] bg-rose-500 px-[3px] text-[6px] font-bold leading-[9px] text-white">PDF</span>
        <Lines rows={4} className="top-[34%] h-[50%]" />
      </span>
      <span className="scan-s3-arrow absolute -bottom-2.5 -right-3 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md shadow-primary/30">
        <ArrowDown className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
    </div>
  );
}

const ART = [PhotographArt, CornersArt, DownloadArt];

/**
 * The three steps as cards, each with a small picture of the step. The
 * pictures play one after another, and the number of the one playing lights up.
 */
export function ScanSteps({ steps }: { steps: [string, string][] }) {
  const ref = useAmbient<HTMLOListElement>();
  return (
    <ol ref={ref} className="mt-5 grid gap-3 sm:grid-cols-3">
      {steps.map(([title, body], i) => {
        const Art = ART[i];
        return (
          <Reveal
            as="li"
            key={title}
            className={cn(
              "group flex gap-4 rounded-2xl border border-border bg-card p-3 transition-[transform,border-color,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg hover:shadow-primary/5 motion-reduce:transform-none sm:block sm:p-4",
              `scan-step-${i + 1}`
            )}
          >
            {Art && (
              <div
                aria-hidden
                className="relative flex h-28 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-primary/15 via-primary/5 to-transparent sm:h-28 sm:w-full"
              >
                <Art />
              </div>
            )}
            <div className="min-w-0 py-1 sm:mt-4 sm:py-0">
              <span className="relative flex h-6 w-6 items-center justify-center rounded-full border border-primary/40 text-xs font-semibold text-primary">
                {i + 1}
                <span
                  aria-hidden
                  className="scan-step-on absolute -inset-px flex items-center justify-center rounded-full bg-primary text-primary-foreground opacity-0 shadow-md shadow-primary/40"
                >
                  {i + 1}
                </span>
              </span>
              <p className="mt-2 font-semibold text-foreground">{title}</p>
              <p className="mt-1">{body}</p>
            </div>
          </Reveal>
        );
      })}
    </ol>
  );
}
