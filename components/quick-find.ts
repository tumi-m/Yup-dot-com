import type { ToolMeta } from "@/lib/tools";
import { filterTools } from "./tool-filter";
import { yourTools, type MyTools } from "@/lib/my-tools";

/**
 * The quick tool search (Ctrl+K or ⌘K from any page). With nothing typed it
 * offers the visitor's own tools, then the most used; typing searches every
 * tool the way the /tools search does.
 */

/** The most used tools, offered when nothing is typed. */
export const POPULAR = ["merge-pdf", "compress-pdf", "pdf-to-word", "edit-pdf", "sign-pdf", "jpg-to-pdf", "split-pdf", "ocr-pdf"];

export const MAX_RESULTS = 8;

export interface QuickFindGroup {
  id: "yours" | "popular" | "results";
  label: string;
  tools: ToolMeta[];
}

export function quickFindGroups(query: string, tools: ToolMeta[], my: MyTools): QuickFindGroup[] {
  const bySlug = new Map(tools.map((t) => [t.slug, t]));
  if (query.trim()) {
    const found = filterTools(tools, "all", query).slice(0, MAX_RESULTS);
    return found.length ? [{ id: "results", label: "Tools", tools: found }] : [];
  }
  const yours = yourTools(my, 6)
    .map((e) => bySlug.get(e.slug))
    .filter((t): t is ToolMeta => !!t);
  const popular = POPULAR.filter((s) => !yours.some((t) => t.slug === s))
    .map((s) => bySlug.get(s))
    .filter((t): t is ToolMeta => !!t)
    .slice(0, Math.max(3, MAX_RESULTS - yours.length));
  return [
    ...(yours.length ? [{ id: "yours" as const, label: "Your tools", tools: yours }] : []),
    ...(popular.length ? [{ id: "popular" as const, label: "Most used", tools: popular }] : []),
  ];
}

/** The groups' tools in the order the arrow keys move through them. */
export function flatTools(groups: QuickFindGroup[]): ToolMeta[] {
  return groups.flatMap((g) => g.tools);
}

/** Arrow keys move the highlight and wrap; Home and End jump. Null for other keys. */
export function moveActive(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
      return (current + 1) % count;
    case "ArrowUp":
      return current <= 0 ? count - 1 : current - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Ctrl+K, or ⌘K on a Mac. Not with Alt or Shift, which other shortcuts use. */
export function isQuickFindShortcut(e: KeyLike): boolean {
  return e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
}

/** How the shortcut is written for this device. */
export function shortcutLabel(platform: string): string {
  return /mac|iphone|ipad|ipod/i.test(platform) ? "⌘K" : "Ctrl K";
}
