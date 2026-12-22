/**
 * The wizard's hat: a paper sculpture, folded and lit from the upper left
 * like the scenery behind it. A picture, so its folds and shadows are real.
 * With `shadow` it is the picture that also drops one, down and to the right:
 * one file, so the two never arrive apart. Either way the hat itself fills
 * the box.
 */
export function HatArt({ className = "w-full", shadow = false }: { className?: string; shadow?: boolean }) {
  return (
    <span aria-hidden className={`pointer-events-none block ${className}`}>
      <span className="relative block aspect-[560/528]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={shadow ? "/scenery/hat-cast.webp" : "/scenery/hat.webp"}
          alt=""
          draggable={false}
          decoding="async"
          fetchPriority={shadow ? "high" : undefined}
          className={shadow ? "absolute -left-[6%] -top-[5%] h-[126%] w-[124%] max-w-none" : "absolute inset-0 h-full w-full"}
        />
      </span>
    </span>
  );
}
