/**
 * "Continue editing": the documents opened in the editor without an account
 * stay on this device (lib/local-store.ts). These helpers decide which to
 * offer and how to say when each was last changed. No React, so they can be
 * unit tested.
 */

export interface LocalDocSummary {
  id: string;
  name: string;
  pageCount: number;
  size: number;
  updatedAt: number;
}

/** The editor page for a document kept on this device. */
export function localDocHref(id: string): string {
  return `/edit/${encodeURIComponent(id)}`;
}

/** Newest first, at most `max`. Entries without an id or a time are skipped. */
export function recentDocs(docs: LocalDocSummary[], max = 3): LocalDocSummary[] {
  return docs
    .filter((d) => typeof d.id === "string" && d.id && Number.isFinite(d.updatedAt))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, max);
}

/** The name as shown: without ".pdf", and never empty. */
export function docTitle(name: string): string {
  const base = name.replace(/\.pdf$/i, "").trim();
  return base || "Untitled";
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Whole calendar days from `then` to `now` on this device's clock (a 23- or 25-hour day when clocks change is still one). */
function calendarDays(then: number, now: number): number {
  const day = (t: number) => {
    const d = new Date(t);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.round((day(now) - day(then)) / DAY);
}

/**
 * "Edited just now", "Edited 5 min ago", "Edited 3 hours ago", "Edited
 * yesterday", "Edited 4 days ago", then the date. Under a day is counted in
 * hours; from there on by the calendar, so Monday morning's edit reads
 * "2 days ago" on Wednesday morning, not "yesterday".
 */
export function editedLabel(updatedAt: number, now: number = Date.now(), locale?: string): string {
  const ago = Math.max(0, now - updatedAt);
  if (ago < MINUTE) return "Edited just now";
  if (ago < HOUR) return `Edited ${Math.floor(ago / MINUTE)} min ago`;
  if (ago < DAY) {
    const h = Math.floor(ago / HOUR);
    return `Edited ${h} hour${h === 1 ? "" : "s"} ago`;
  }
  const days = Math.max(1, calendarDays(updatedAt, now));
  if (days === 1) return "Edited yesterday";
  if (days < 7) return `Edited ${days} days ago`;
  const date = new Date(updatedAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  return `Edited ${date}`;
}

export function pagesLabel(count: number): string {
  return `${count} page${count === 1 ? "" : "s"}`;
}
