/**
 * The soft colour that drifts behind every page: four large, pale blobs from
 * the palette, fixed to the window. Radial gradients moved by transform only
 * (the liquid-* rules in globals.css), so each frame is a composite. They
 * stand still with reduced motion. Where the browser can tie an animation to
 * scrolling, the whole layer also slides a little as the page moves, so the
 * colour seems to sit further back than the content.
 */
export function LiquidBackdrop() {
  return (
    <>
      {/* A thread of colour along the top edge that fills as the page scrolls. */}
      <div aria-hidden className="scroll-thread pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] origin-left" />
      <div aria-hidden className="liquid-backdrop pointer-events-none fixed -inset-y-[20vh] inset-x-0 -z-10 overflow-hidden">
        <span className="liquid-blob liquid-blob-1" />
        <span className="liquid-blob liquid-blob-2" />
        <span className="liquid-blob liquid-blob-3" />
        <span className="liquid-blob liquid-blob-4" />
      </div>
    </>
  );
}

/** Glass bubbles drifting up through a section, for a page's closing moment. */
export function LiquidOrbs() {
  return (
    <div aria-hidden className="liquid-orbs pointer-events-none absolute inset-0">
      <span className="liquid-orb left-[8%] top-[58%] h-16 w-16 [animation-delay:-3s]" />
      <span className="liquid-orb left-[78%] top-[18%] h-24 w-24 [animation-delay:-9s]" />
      <span className="liquid-orb left-[66%] top-[70%] h-10 w-10 [animation-delay:-6s]" />
      <span className="liquid-orb left-[18%] top-[14%] h-12 w-12 [animation-delay:-12s]" />
    </div>
  );
}
