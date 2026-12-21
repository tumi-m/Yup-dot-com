import { cn } from "@/lib/utils";

/** "New" in starlight; "AI" and "Pro" as a chip of night sky. */
export function ToolBadge({ badge, className }: { badge: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wide",
        badge === "New" ? "bg-amber-200 text-amber-900" : "bg-indigo-900 text-amber-200",
        className
      )}
    >
      {badge}
    </span>
  );
}
