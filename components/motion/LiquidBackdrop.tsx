/**
 * The soft colour that drifts behind every page: four large, pale blobs from
 * the palette, fixed to the window. Radial gradients moved by transform only
 * (the liquid-* rules in globals.css), so each frame is a composite. They
 * stand still with reduced motion.
 */
export function LiquidBackdrop() {
  return (
    <div aria-hidden className="liquid-backdrop pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <span className="liquid-blob liquid-blob-1" />
      <span className="liquid-blob liquid-blob-2" />
      <span className="liquid-blob liquid-blob-3" />
      <span className="liquid-blob liquid-blob-4" />
    </div>
  );
}

/** Glass bubbles drifting up through a section, for a page's closing moment. */
export function LiquidOrbs() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <span className="liquid-orb left-[8%] top-[58%] h-16 w-16 [animation-delay:-3s]" />
      <span className="liquid-orb left-[78%] top-[18%] h-24 w-24 [animation-delay:-9s]" />
      <span className="liquid-orb left-[66%] top-[70%] h-10 w-10 [animation-delay:-6s]" />
      <span className="liquid-orb left-[18%] top-[14%] h-12 w-12 [animation-delay:-12s]" />
    </div>
  );
}
