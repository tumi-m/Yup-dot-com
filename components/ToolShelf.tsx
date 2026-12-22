import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CATEGORY_HUE, CATEGORY_LABELS, TOOLS, type ToolHue } from "@/lib/tools";
import { groupOf, type ToolGroup } from "@/components/tool-filter";
import { Reveal } from "@/components/motion/primitives";
import { ToolBadge } from "@/components/ToolBadge";
import { cn } from "@/lib/utils";

/** Folder colours by hue, written out so Tailwind finds them. */
const FOLDER: Record<ToolHue, { tab: string; count: string; icon: string; row: string }> = {
  indigo: { tab: "bg-indigo-200 text-indigo-900", count: "text-indigo-800", icon: "text-indigo-600", row: "hover:bg-indigo-50" },
  coral: { tab: "bg-coral-200 text-coral-900", count: "text-coral-800", icon: "text-coral-600", row: "hover:bg-coral-50" },
  sky: { tab: "bg-sky-200 text-sky-900", count: "text-sky-800", icon: "text-sky-600", row: "hover:bg-sky-50" },
  graphite: { tab: "bg-graphite-300 text-graphite-900", count: "text-graphite-900", icon: "text-graphite-700", row: "hover:bg-graphite-100" },
  amber: { tab: "bg-amber-200 text-amber-900", count: "text-amber-800", icon: "text-amber-600", row: "hover:bg-amber-50" },
  crimson: { tab: "bg-crimson-200 text-crimson-900", count: "text-crimson-800", icon: "text-crimson-600", row: "hover:bg-crimson-50" },
  sage: { tab: "bg-sage-200 text-sage-900", count: "text-sage-800", icon: "text-sage-600", row: "hover:bg-sage-50" },
};

function Folder({ group }: { group: ToolGroup }) {
  const c = FOLDER[CATEGORY_HUE[group]];
  const tools = TOOLS.filter((t) => groupOf(t.category) === group);
  return (
    <Reveal className="group/folder">
      <section aria-labelledby={`shelf-${group}`}>
        {/* The folder's tab, with the edges of its papers showing beside it. */}
        <div className="relative flex h-12 items-end">
          <span aria-hidden className="absolute bottom-0 left-6 right-5 h-5 rounded-t-lg bg-[#EFE9DC] shadow-[2px_1px_3px_rgb(36_34_28/0.18),inset_1px_1px_0_white] transition-transform duration-slow ease-out group-hover/folder:-translate-y-1.5 motion-reduce:transform-none" />
          <span aria-hidden className="absolute bottom-0 left-6 right-9 h-3.5 rounded-t-lg bg-white shadow-[2px_1px_3px_rgb(36_34_28/0.18)] transition-transform duration-slow ease-out group-hover/folder:-translate-y-1 motion-reduce:transform-none" />
          <h3 id={`shelf-${group}`} className={cn("relative rounded-t-2xl px-5 pb-1.5 pt-3 shadow-[inset_1px_1px_0_rgb(255_255_255/0.8)] font-display text-xl font-bold leading-6", c.tab)}>
            {CATEGORY_LABELS[group]}
          </h3>
        </div>
        <div className={cn("card-lift relative rounded-2xl rounded-tl-none p-2", c.tab)}>
          <ul className="grid grid-cols-2 rounded-xl bg-card p-1.5 text-foreground shadow-[1px_1.5px_2px_rgb(36_34_28/0.14)] md:grid-cols-1">
            {tools.map((t) => (
              <li key={t.slug}>
                <Link
                  href={`/tools/${t.slug}`}
                  className={cn(
                    "group flex min-h-11 items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm font-medium leading-tight transition-colors duration-200 hover:duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3 sm:px-3 sm:text-[0.9375rem]",
                    c.row
                  )}
                >
                  <t.icon className={cn("h-[1.125rem] w-[1.125rem] shrink-0", c.icon)} />
                  <span className="min-w-0">{t.name}</span>
                  {t.badge && <ToolBadge badge={t.badge} className="max-sm:hidden" />}
                  <ArrowRight className="ml-auto hidden h-4 w-4 shrink-0 -translate-x-1 opacity-0 transition-[transform,opacity] duration-200 ease-out group-hover:translate-x-0 group-hover:opacity-60 md:block" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </Reveal>
  );
}

/** Folders in columns of about the same height; phones read them column by column. */
const COLUMNS: { groups: ToolGroup[]; className: string }[] = [
  { groups: ["organize", "edit"], className: "" },
  { groups: ["convert", "security"], className: "" },
  { groups: ["extract", "slides", "media"], className: "md:max-lg:col-span-2 md:max-lg:grid md:max-lg:grid-cols-3" },
];

/** The home page's catalogue: every tool, filed under its category. */
export function ToolShelf() {
  return (
    <div className="grid items-start gap-x-6 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
      {COLUMNS.map((col) => (
        <div key={col.groups[0]} className={cn("grid gap-x-6 gap-y-8", col.className)}>
          {col.groups.map((g) => (
            <Folder key={g} group={g} />
          ))}
        </div>
      ))}
    </div>
  );
}
