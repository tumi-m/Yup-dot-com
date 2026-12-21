"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CATEGORY_HUE, getTool, relatedTools, type ToolHue } from "@/lib/tools";
import { Reveal } from "@/components/motion/primitives";
import { cn } from "@/lib/utils";
import { PinToolButton, RecordToolVisit } from "@/components/YourTools";

/** The page's own icon wears its category's full colour. */
const SEAL: Record<ToolHue, string> = {
  indigo: "bg-indigo-600",
  coral: "bg-coral-600",
  sky: "bg-sky-600",
  graphite: "bg-graphite-800",
  amber: "bg-amber-600",
  crimson: "bg-crimson-600",
  sage: "bg-sage-600",
};

export function ToolHeader({ slug }: { slug: string }) {
  const tool = getTool(slug)!;
  // CSS entrances: the title is the page's largest text and must paint
  // without waiting for hydration.
  return (
    <div className="text-center">
      <div className="relative mx-auto h-16 w-16 motion-safe:animate-pop">
        <span className={cn("flex h-16 w-16 items-center justify-center rounded-2xl text-white shadow-lg shadow-graphite-900/20", SEAL[CATEGORY_HUE[tool.category]])}>
          <tool.icon className="h-8 w-8" />
        </span>
      </div>
      {/* The page's largest text: moves in, but is visible from the first frame. */}
      <h1 className="mt-4 font-display text-5xl font-bold leading-[1.05] motion-safe:animate-rise-soft">
        {tool.name}
      </h1>
      <p className="mx-auto mt-2.5 max-w-lg text-lg text-foreground/80 motion-safe:animate-rise [animation-delay:0.1s]">
        {tool.description}
      </p>
      <RecordToolVisit slug={slug} />
      <PinToolButton slug={slug} className="mt-4 motion-safe:animate-rise [animation-delay:0.15s]" />
    </div>
  );
}

/** The tool's own next steps, or same-category tools, then the most-used ones (lib/tools relatedTools). */
export function RelatedTools({ slug }: { slug: string }) {
  const related = relatedTools(slug);

  return (
    <section className="mt-20">
      <h2 className="mb-5 text-center font-display text-2xl font-bold">More tools</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {related.map((t) => (
          <Reveal key={t.slug}>
            <Link
              href={`/tools/${t.slug}`}
              className="group flex min-h-14 items-center gap-3 paper-card rounded-xl p-3 hover:-translate-y-0.5 motion-reduce:transform-none"
            >
              <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", t.tint)}>
                <t.icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.name}</span>
              <ArrowRight className="h-4 w-4 -translate-x-1 text-muted-foreground opacity-0 transition-[transform,opacity] duration-200 ease-out group-hover:translate-x-0 group-hover:opacity-100 group-hover:duration-150" />
            </Link>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
