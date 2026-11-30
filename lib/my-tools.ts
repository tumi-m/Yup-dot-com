/**
 * Recently opened and pinned tools, kept in this browser only (no account
 * needed), the way PDF24 offers "Last used" and "Favorites" over its tool
 * list. The pure helpers take and return plain state so they can be tested;
 * the storage helpers below never throw, so blocked site data only means
 * the lists stay empty.
 */

export const MY_TOOLS_KEY = "pdfw-my-tools";
/** Fired on this window when the lists change, so every view updates. */
export const MY_TOOLS_EVENT = "pdfw-my-tools-change";

export const MAX_RECENT = 6;
export const MAX_PINNED = 8;

export interface MyTools {
  recent: string[];
  pinned: string[];
}

export const EMPTY_MY_TOOLS: MyTools = Object.freeze({ recent: [], pinned: [] }) as MyTools;

function slugList(value: unknown, known: (slug: string) => boolean, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== "string" || !known(v) || out.includes(v)) continue;
    out.push(v);
    if (out.length === max) break;
  }
  return out;
}

/**
 * Reads stored JSON. Anything broken reads as empty, and tools that are no
 * longer on the site (or are switched off) are dropped.
 */
export function parseMyTools(raw: string | null, known: (slug: string) => boolean): MyTools {
  if (!raw) return EMPTY_MY_TOOLS;
  try {
    const data = JSON.parse(raw) as Partial<MyTools> | null;
    if (!data || typeof data !== "object") return EMPTY_MY_TOOLS;
    return { recent: slugList(data.recent, known, MAX_RECENT), pinned: slugList(data.pinned, known, MAX_PINNED) };
  } catch {
    return EMPTY_MY_TOOLS;
  }
}

/** The tool goes to the front of the recent list; the oldest falls off. */
export function withRecent(state: MyTools, slug: string): MyTools {
  if (state.recent[0] === slug) return state;
  return { ...state, recent: [slug, ...state.recent.filter((s) => s !== slug)].slice(0, MAX_RECENT) };
}

export function isPinned(state: MyTools, slug: string): boolean {
  return state.pinned.includes(slug);
}

/**
 * Pins or unpins a tool. A new pin goes last, so pins keep the order they
 * were made in. When the pins are full, a new one is refused (`full`) rather
 * than silently pushing an old one out.
 */
export function withPinToggled(state: MyTools, slug: string): { state: MyTools; full: boolean } {
  if (isPinned(state, slug)) return { state: { ...state, pinned: state.pinned.filter((s) => s !== slug) }, full: false };
  if (state.pinned.length >= MAX_PINNED) return { state, full: true };
  return { state: { ...state, pinned: [...state.pinned, slug] }, full: false };
}

export function withRecentCleared(state: MyTools): MyTools {
  return state.recent.length ? { ...state, recent: [] } : state;
}

export interface MyToolEntry {
  slug: string;
  pinned: boolean;
}

/** Pinned tools first, in pin order, then recent ones that aren't pinned. */
export function yourTools(state: MyTools, max: number = MAX_PINNED + MAX_RECENT): MyToolEntry[] {
  return [
    ...state.pinned.map((slug) => ({ slug, pinned: true })),
    ...state.recent.filter((s) => !state.pinned.includes(s)).map((slug) => ({ slug, pinned: false })),
  ].slice(0, max);
}

// ---- browser storage ----

type Store = Pick<Storage, "getItem" | "setItem">;

function store(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readMyToolsRaw(s: Store | null = store()): string | null {
  try {
    return s?.getItem(MY_TOOLS_KEY) ?? null;
  } catch {
    return null;
  }
}

/** Saves the lists and tells this window's views. False when the browser won't keep them. */
export function writeMyTools(state: MyTools, s: Store | null = store()): boolean {
  try {
    if (!s) return false;
    s.setItem(MY_TOOLS_KEY, JSON.stringify({ recent: state.recent, pinned: state.pinned }));
    if (typeof window !== "undefined") window.dispatchEvent(new Event(MY_TOOLS_EVENT));
    return true;
  } catch {
    return false;
  }
}
