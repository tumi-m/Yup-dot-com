/** Pure helpers for lists people remove items from or reorder, kept apart so tests can run them. */

/** Which item takes focus when one is removed: the next, else the one before; null when none is left. */
export function focusAfterRemove(ids: string[], removed: string): string | null {
  const i = ids.indexOf(removed);
  if (i < 0) return null;
  return ids[i + 1] ?? ids[i - 1] ?? null;
}

/** What a screen reader hears when a file is moved with the arrow keys. */
export function movedMessage(name: string, to: number, total: number): string {
  return `${name} moved to position ${to + 1} of ${total}`;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

interface NodeLike<T> {
  contains(other: T): boolean;
  compareDocumentPosition(other: T): number;
}

/** The first of `candidates` (in page order) that comes after `block` and isn't inside it. */
export function firstAfter<T>(candidates: T[], block: NodeLike<T>): T | null {
  // Node.DOCUMENT_POSITION_FOLLOWING
  return candidates.find((c) => !block.contains(c) && (block.compareDocumentPosition(c) & 4) !== 0) ?? null;
}

/**
 * Where focus goes when `block` is about to leave the page with the focus
 * inside it: the next control after it, so a keyboard user carries on from
 * the same place instead of the top of the page.
 */
export function focusableAfter(block: Element | null | undefined): HTMLElement | null {
  if (!block) return null;
  const all = Array.from(block.ownerDocument.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
  return firstAfter<HTMLElement>(all, block);
}
