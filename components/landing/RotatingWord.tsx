"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const FLIP = { type: "spring", stiffness: 230, damping: 13, mass: 0.7 } as const;

/**
 * Turns through `words` in place, each on the back of the last: the card tips
 * away until it is edge-on, and swings down showing the next, a little past
 * level and back. Never two words at once, never one cut short. The box takes
 * each word's own width, so a centred line stays centred. Once round, landing
 * back on the first word; never with reduced motion.
 */
export function RotatingWord({
  words,
  className,
  interval = 2600,
  rounds = 1,
}: {
  words: string[];
  className?: string;
  interval?: number;
  rounds?: number;
}) {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const last = words.length * rounds;
  const sizers = useRef<(HTMLSpanElement | null)[]>([]);
  const [width, setWidth] = useState<number>();

  useEffect(() => {
    if (reduce || step >= last) return;
    const t = setTimeout(() => setStep((s) => s + 1), step === 0 ? interval + 1400 : interval);
    return () => clearTimeout(t);
  }, [reduce, step, last, interval]);

  const index = step % words.length;
  useEffect(() => {
    if (step > 0) setWidth(sizers.current[index]?.offsetWidth);
  }, [step, index]);

  return (
    <motion.span
      className="relative inline-grid justify-items-start whitespace-nowrap pb-[0.12em] align-bottom [perspective:7em]"
      animate={width === undefined ? undefined : { width }}
      transition={{ type: "spring", stiffness: 260, damping: 30 }}
      // A new size of type is a new width: let it find its own again.
      onAnimationComplete={() => step >= last && setWidth(undefined)}
      aria-hidden
    >
      {words.map((w, i) => (
        <span
          key={w}
          ref={(el) => {
            sizers.current[i] = el;
          }}
          className={`invisible ${i === index && width === undefined ? "col-start-1 row-start-1" : "absolute left-0 top-0"} ${className ?? ""}`}
        >
          {w}
        </span>
      ))}
      <AnimatePresence initial={false} mode="wait">
        <motion.span
          key={words[index]}
          className={`col-start-1 row-start-1 inline-block origin-[50%_60%] [backface-visibility:hidden] ${className ?? ""}`}
          initial={{ rotateX: -90 }}
          animate={{ rotateX: 0, transition: FLIP }}
          exit={{ rotateX: 90, transition: { duration: 0.14, ease: [0.5, 0, 1, 0.7] } }}
        >
          {words[index]}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
}
