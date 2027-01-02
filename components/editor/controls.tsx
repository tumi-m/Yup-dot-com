"use client";

import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/** The editor's ink, in the order of the toolbar. */
export const COLORS = [
  { value: "#1e1b4b", name: "Navy" },
  { value: "#dc2626", name: "Red" },
  { value: "#ea580c", name: "Orange" },
  { value: "#16a34a", name: "Green" },
  { value: "#2563eb", name: "Blue" },
  { value: "#7c3aed", name: "Violet" },
];
export const HIGHLIGHTS = [
  { value: "#fde047", name: "Yellow" },
  { value: "#86efac", name: "Green" },
  { value: "#93c5fd", name: "Blue" },
  { value: "#fca5a5", name: "Red" },
  { value: "#f0abfc", name: "Pink" },
];

/** A dab of colour that is chosen by pressing it. */
export function Swatch({ color, active, onClick }: { color: { value: string; name: string }; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={color.name}
      aria-pressed={active}
      title={color.name}
      className={cn(
        // The colour itself is the information: high contrast keeps it.
        "h-6 w-6 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.14)] transition-transform duration-200 forced-color-adjust-none hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transform-none pointer-coarse:h-8 pointer-coarse:w-8",
        active && "ring-2 ring-ring ring-offset-2"
      )}
      style={{ background: color.value }}
    />
  );
}

/**
 * The toolbar's colours, and any other from the browser's own picker. The
 * picker shows the colour in use when it isn't one of these.
 */
export function ColourPicker({ label, value, colours = COLORS, onChange }: {
  /** Names the picker, e.g. "Stroke". */
  label: string;
  value: string;
  colours?: { value: string; name: string }[];
  /** `continuous`: dragged about in the picker, one undo step in all. */
  onChange: (value: string, continuous: boolean) => void;
}) {
  const own = !colours.some((c) => c.value === value.toLowerCase());
  return (
    <div className="flex flex-wrap items-center gap-2">
      {colours.map((c) => (
        <Swatch key={c.value} color={c} active={c.value === value.toLowerCase()} onClick={() => onChange(c.value, false)} />
      ))}
      <span
        className={cn(
          "relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-foreground/50 text-muted-foreground forced-color-adjust-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 hover:border-foreground hover:text-foreground pointer-coarse:h-8 pointer-coarse:w-8",
          own && "border-solid border-black/15 ring-2 ring-ring ring-offset-2"
        )}
        style={own ? { background: value } : undefined}
      >
        {!own && <Plus aria-hidden className="h-3.5 w-3.5" />}
        <input
          type="color"
          value={value}
          aria-label={`${label}: another colour`}
          title="Another colour"
          onChange={(e) => onChange(e.target.value, true)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </span>
    </div>
  );
}
