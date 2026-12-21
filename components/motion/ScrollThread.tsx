/** A thread of colour along the top edge that fills as the page scrolls (globals.css). */
export function ScrollThread() {
  return <div aria-hidden className="scroll-thread pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] origin-left" />;
}
