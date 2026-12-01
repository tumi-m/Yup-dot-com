/**
 * A label that sticks to the top of its own scroll box slid under the site
 * header with the box when the page scrolled, and showed through the header's
 * glass. This is how far down the box the label sticks instead, so it rests
 * just below the header for as long as the box has room for it.
 */
export function stickyTopBelow(headerBottom: number, boxTop: number, boxHeight: number, labelHeight: number): number {
  const under = headerBottom - boxTop;
  if (!(under > 0)) return 0;
  return Math.round(Math.max(0, Math.min(under, boxHeight - labelHeight)));
}
