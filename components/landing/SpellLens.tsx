"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { preload } from "react-dom";
import { animate, motion, useMotionTemplate, useMotionValue, useMotionValueEvent, useReducedMotion, useSpring, useTransform } from "motion/react";
import { ArrowRight } from "lucide-react";
import { HatArt } from "@/components/scene/HatArt";
import { SPRING_LAYOUT } from "@/components/motion/primitives";
import { cn } from "@/lib/utils";
import { invoice, paintInvoice, SIGNATURE, TALL, type Look } from "./invoice";
import { createLens, type Lens } from "./lens-gl";
import { atRest, hatTransform, REST, stepHat } from "./hat-physics";

/*
 * The hero's picture: one invoice, and a glass lens that shows it after a
 * spell. Every size is in cqw, hundredths of the sheet's width, so the page
 * and what the lens shows of it line up at any size.
 */

/** The lens across, ring and all. */
const LENS = 58;
/** How much the plain lens magnifies, where the drawn one can't be. */
const ZOOM = 1.08;
/** How far the lens's canvas reaches past the sheet on every side. */
const ROOM = 34;

const SPELLS: { id: string; label: string; tool: string; name: string; base: Look; after: Look; at: [number, number] }[] = [
  { id: "excel", label: "Excel", tool: "pdf-to-excel", name: "PDF to Excel", base: "page", after: "excel", at: [65, 80] },
  { id: "sign", label: "Sign", tool: "sign-pdf", name: "Fill & Sign PDF", base: "page", after: "signed", at: [66, 102] },
  { id: "redact", label: "Redact", tool: "redact-pdf", name: "Redact PDF", base: "page", after: "redacted", at: [29, 42] },
  { id: "translate", label: "Translate", tool: "translate-pdf", name: "Translate PDF", base: "page", after: "french", at: [29, 70] },
  { id: "scan", label: "Scan", tool: "scan-to-pdf", name: "Scan to PDF", base: "photo", after: "page", at: [29, 42] },
];

/** The invoice in HTML. */
const Invoice = memo(function Invoice({ look }: { look: Look }) {
  const photo = look === "photo";
  return (
    <span className={cn("absolute inset-0 block overflow-hidden rounded-[0.9cqw]", photo ? "bg-[#E6D9BF]" : "bg-white")}>
      {invoice(look).map((m, i) =>
        m.kind === "box" ? (
          <span
            key={i}
            className="absolute"
            style={{
              left: `${m.x}cqw`, top: `${m.y}cqw`, width: `${m.w}cqw`, height: `${m.h}cqw`, opacity: m.alpha,
              ...(m.line ? { border: `${m.line}cqw solid ${m.color}` } : { background: m.color }),
            }}
          />
        ) : (
          <span
            key={i}
            className={cn("absolute whitespace-nowrap leading-none", m.display && "font-display")}
            style={{
              left: m.x === undefined ? undefined : `${m.x}cqw`, right: m.right === undefined ? undefined : `${m.right}cqw`, top: `${m.y}cqw`,
              fontSize: `${m.size}cqw`, fontWeight: m.weight, color: photo ? "#5d5345" : m.color,
              letterSpacing: m.spacing ? `${m.spacing}em` : undefined, marginRight: m.spacing ? `${-m.spacing}em` : undefined,
            }}
          >
            {m.text}
          </span>
        )
      )}
      {look === "signed" && (
        <svg viewBox="0 0 140 56" className="absolute overflow-visible" style={{ left: `${SIGNATURE.x}cqw`, top: `${SIGNATURE.y}cqw`, width: `${SIGNATURE.w}cqw` }}>
          <path fill="none" stroke={SIGNATURE.color} strokeWidth={SIGNATURE.width} strokeLinecap="round" strokeLinejoin="round" d={SIGNATURE.d} />
        </svg>
      )}
      {photo ? (
        <>
          {/* A phone photo: warm light, a shadow, a crease and a coffee ring. */}
          <span className="absolute inset-0 bg-[linear-gradient(118deg,rgb(60_44_20/0.42),transparent_46%,rgb(90_60_10/0.18))]" />
          <span className="absolute inset-x-0 top-[61cqw] h-[2cqw] bg-[linear-gradient(180deg,rgb(60_44_20/0.28),rgb(255_255_255/0.35))]" />
          <span className="absolute left-[58cqw] top-[22cqw] h-[24cqw] w-[24cqw] rounded-[49%_51%_52%_48%] border-[1.2cqw] border-[#8a5a2b]/45" />
        </>
      ) : (
        // The lamp falls off across the sheet, as it does across the sky behind it.
        <span className="absolute inset-0 bg-[linear-gradient(135deg,transparent_40%,rgb(96_78_52/0.1))]" />
      )}
    </span>
  );
});

/** Glass and brass have weight: it lags a hand, runs a little past where it is sent, and comes back. */
const LENS_SPRING = { stiffness: 95, damping: 13.5, mass: 1.15 } as const;
/** How far a let-go lens slides on, in seconds of its speed. */
const THROW = 0.22;
/** How long each spell is shown before the next, the first time through. */
const SHOW_MS = 4400;

/**
 * Shows each spell once, then rests on the first. The lens follows a mouse
 * over the page and can be dragged by a finger; choosing a spell, or taking
 * the lens, stops the tour.
 */
export function SpellLens({ className }: { className?: string }) {
  // With the page, not after it: the hat and the invoice it sits on appear together.
  preload("/scenery/hat-cast.webp", { as: "image", fetchPriority: "high" });
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  const [stopped, setStopped] = useState(false);
  /** The lens comes in once, when it can be drawn; "plain" where WebGL isn't there. */
  const [glass, setGlass] = useState<"waiting" | "drawn" | "plain">("waiting");
  const sheet = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lensRef = useRef<Lens | null>(null);
  const picture = useRef<HTMLCanvasElement | null>(null);
  /** The pile gives when something lands on it: the whole of it down, the sheets below askew. */
  const pileY = useMotionValue(0);
  const underA = useMotionValue(4.6);
  const underB = useMotionValue(-3.2);
  /** How far the lens is off the page, 0 to 1: it lifts to move, and its shadow with it. */
  const lift = useRef(0);
  /** The hat's picture is in, so it can be dropped on; `hatOn` settles once it has landed. */
  const hat = useRef<HTMLDivElement>(null);
  const hatOn = useRef<Promise<void> | null>(null);
  const fonts = useRef({ sans: "sans-serif", display: "sans-serif" });
  const spell = SPELLS[index];

  const cx = useMotionValue(SPELLS[0].at[0]);
  const cy = useMotionValue(SPELLS[0].at[1]);
  const x = useSpring(cx, LENS_SPRING);
  const y = useSpring(cy, LENS_SPRING);
  const blend = useMotionValue(1);
  /** It comes out of the hat small and grows to size on the way down. */
  const grown = useMotionValue(1);
  const left = useTransform(x, (v) => v - LENS / 2);
  const top = useTransform(y, (v) => v - LENS / 2);
  const place = useMotionTemplate`translate(${left}cqw, ${top}cqw)`;

  const draw = useCallback(() => {
    const speed = Math.hypot(x.getVelocity(), y.getVelocity());
    lift.current += (Math.min(1, speed / 150) - lift.current) * 0.16;
    lensRef.current?.draw([x.get(), y.get()], blend.get(), grown.get(), lift.current);
  }, [x, y, blend, grown]);
  useMotionValueEvent(x, "change", draw);
  useMotionValueEvent(y, "change", draw);
  useMotionValueEvent(blend, "change", draw);
  useMotionValueEvent(grown, "change", draw);

  const paint = useCallback((look: Look, ink = 1) => {
    const c = (picture.current ??= document.createElement("canvas"));
    const unit = 13;
    c.width = 100 * unit;
    c.height = TALL * unit;
    const g = c.getContext("2d");
    if (g) paintInvoice(g, look, unit, fonts.current, ink);
    return c;
  }, []);

  // The hat: a body with weight, run only while it is moving.
  const body = useRef({ ...REST });
  const running = useRef(0);
  const run = useCallback(() => {
    if (running.current) return;
    let was = performance.now();
    const tick = (now: number) => {
      const el = hat.current;
      if (!el) return void (running.current = 0);
      const hit = stepHat(body.current, (now - was) / 1000);
      was = now;
      if (hit > 90) {
        // What the hat loses, the paper takes: down a little, and the loose sheets slip.
        const push = hit * 0.16;
        animate(pileY, 0, { type: "spring", stiffness: 520, damping: 15, velocity: push });
        animate(underA, 4.6, { type: "spring", stiffness: 210, damping: 9, velocity: push * 0.34 });
        animate(underB, -3.2, { type: "spring", stiffness: 180, damping: 8, velocity: -push * 0.28 });
      }
      el.style.transform = hatTransform(body.current);
      running.current = atRest(body.current) ? 0 : requestAnimationFrame(tick);
    };
    running.current = requestAnimationFrame(tick);
  }, [pileY, underA, underB]);
  /** A nudge from below, as a spell leaves it. */
  const nudge = useCallback(
    (up: number, turn: number) => {
      if (reduce || body.current.y < 0) return;
      body.current.vy = -up;
      body.current.vl += turn;
      run();
    },
    [reduce, run]
  );
  useEffect(() => {
    const el = hat.current;
    const img = el?.querySelector("img");
    if (!el) return;
    const drops = window.matchMedia("(min-width: 1024px) and (prefers-reduced-motion: no-preference)").matches;
    let off = false;
    hatOn.current = new Promise((landed) => {
      const go = () => {
        if (off) return;
        el.style.visibility = "visible";
        if (!drops) return landed();
        // From just above the window, already tipping.
        Object.assign(body.current, REST, { y: -(el.getBoundingClientRect().bottom + 20), vy: 240, lean: 15, vl: -34 });
        el.style.transform = hatTransform(body.current);
        run();
        setTimeout(landed, 760);
      };
      if (!img || img.complete) go();
      else {
        img.addEventListener("load", go, { once: true });
        img.addEventListener("error", go, { once: true });
      }
    });
    return () => {
      off = true;
      cancelAnimationFrame(running.current);
      running.current = 0;
    };
  }, [run]);

  // Set up the drawn lens once the page's fonts are in.
  const look = useRef<Look>(spell.after);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let off = false;
    let observer: ResizeObserver | undefined;
    const lost = (e: Event) => {
      e.preventDefault();
      lensRef.current = null;
      setGlass("plain");
    };
    const style = getComputedStyle(document.documentElement);
    fonts.current = {
      sans: `${style.getPropertyValue("--font-sans") || "Inter"}, sans-serif`,
      display: `${style.getPropertyValue("--font-display") || "Inter"}, sans-serif`,
    };
    const { sans, display } = fonts.current;
    void Promise.all([`400 20px ${sans}`, `600 20px ${sans}`, `700 20px ${sans}`, `700 20px ${display}`].map((f) => document.fonts.load(f)))
      .catch(() => null)
      .then(() => hatOn.current)
      .then(() => {
        if (off) return;
        const lens = createLens(el, [-ROOM, -ROOM], [100 + 2 * ROOM, TALL + 2 * ROOM], LENS / 2);
        if (!lens) return setGlass("plain");
        lensRef.current = lens;
        lens.resize();
        lens.show(paint(look.current));
        draw();
        observer = new ResizeObserver(() => {
          lens.resize();
          draw();
        });
        observer.observe(el);
        el.addEventListener("webglcontextlost", lost);
        // Out of the hat (which lies over the canvas and hides the start), solid
        // all the way, growing as it swings down to its place.
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          x.jump(5);
          y.jump(-9);
          grown.jump(0.06);
          x.set(cx.get());
          y.set(cy.get());
          animate(grown, 1, { type: "spring", stiffness: 70, damping: 13, mass: 1 });
          // It kicks the hat on its way out.
          nudge(260, 95);
        }
        setGlass("drawn");
      });
    return () => {
      off = true;
      observer?.disconnect();
      el.removeEventListener("webglcontextlost", lost);
      lensRef.current?.end();
      lensRef.current = null;
    };
  }, [draw, paint, x, y, cx, cy, grown, nudge]);

  // A new spell: the page under the glass turns into the next one as the lens travels.
  useEffect(() => {
    if (look.current === spell.after) return;
    look.current = spell.after;
    const lens = lensRef.current;
    if (!lens) return;
    const signing = spell.after === "signed" && !reduce;
    lens.show(paint(spell.after, signing ? 0 : 1));
    nudge(150, Math.random() < 0.5 ? -55 : 55);
    if (reduce) {
      blend.jump(1);
      draw();
      return;
    }
    blend.jump(0);
    const turn = animate(blend, 1, { duration: 0.5, ease: [0.4, 0, 0.3, 1], delay: 0.06 });
    // The signature writes itself once the lens has nearly arrived.
    const pen = signing
      ? animate(0, 1, {
          duration: 1.5,
          delay: 0.55,
          ease: [0.45, 0.05, 0.45, 0.98],
          onUpdate: (v) => {
            lens.update(paint("signed", v));
            draw();
          },
        })
      : null;
    return () => {
      turn.stop();
      pen?.stop();
    };
  }, [spell.after, reduce, blend, draw, paint, nudge]);

  const moveTo = useCallback(
    ([nx, ny]: readonly [number, number]) => {
      cx.set(nx);
      cy.set(ny);
      if (reduce) {
        x.jump(nx);
        y.jump(ny);
      }
    },
    [cx, cy, x, y, reduce]
  );

  useEffect(() => {
    if (reduce || held || stopped || step >= SPELLS.length) return;
    const id = setTimeout(() => {
      // Off screen or in a background tab, the tour waits.
      const box = sheet.current?.getBoundingClientRect();
      if (document.hidden || !box || box.bottom < 0 || box.top > window.innerHeight) {
        setStopped(true);
        return;
      }
      const next = (index + 1) % SPELLS.length;
      setStep((s) => s + 1);
      setIndex(next);
      moveTo(SPELLS[next].at);
    }, SHOW_MS);
    return () => clearTimeout(id);
  }, [reduce, held, stopped, step, index, moveTo]);

  /** The pointer's place on the sheet, kept near enough that the lens never leaves it. */
  function follow(e: React.PointerEvent) {
    const box = sheet.current?.getBoundingClientRect();
    if (!box) return;
    const unit = box.width / 100;
    moveTo([
      Math.min(100, Math.max(0, (e.clientX - box.left) / unit)),
      Math.min(TALL, Math.max(0, (e.clientY - box.top) / unit)),
    ]);
  }

  return (
    <div className={cn("mx-auto w-full max-w-[17.5rem] sm:max-w-[21rem] lg:max-w-[22.5rem] [@media(min-width:1024px)_and_(max-height:820px)]:max-w-[19.5rem] min-[1800px]:max-w-[28rem]", className)}>
      <div className="relative">
        {/* The pile the invoice sits on. */}
        <motion.span aria-hidden className="pile absolute inset-0 rounded-[3px] bg-[#EDE7DA]" style={{ rotate: underA, y: pileY }} />
        <motion.span aria-hidden className="pile absolute inset-0 rounded-[3px] bg-[#F8F4EA]" style={{ rotate: underB, y: pileY }} />

        <motion.div
          ref={sheet}
          aria-hidden
          style={{ y: pileY }}
          className="relative cursor-none [container-type:inline-size]"
          onPointerEnter={(e) => e.pointerType === "mouse" && setHeld(true)}
          onPointerMove={(e) => e.pointerType === "mouse" && follow(e)}
          onPointerLeave={(e) => {
            if (e.pointerType !== "mouse") return;
            setHeld(false);
            moveTo(spell.at);
          }}
        >
          <div className="pile relative rounded-[0.9cqw]" style={{ height: `${TALL}cqw` }}>
            <Invoice look="page" />
            <span className={cn("absolute inset-0 transition-opacity duration-slow", spell.base === "photo" ? "opacity-100" : "opacity-0")}>
              <Invoice look="photo" />
            </span>
          </div>

          <canvas
            ref={canvas}
            className={cn("pointer-events-none absolute max-w-none ", glass !== "drawn" && "invisible")}
            style={{ left: `${-ROOM}cqw`, top: `${-ROOM}cqw`, width: `${100 + 2 * ROOM}cqw`, height: `${TALL + 2 * ROOM}cqw` }}
          />

          {/* What a finger takes hold of; without WebGL, also the plain lens. */}
          <motion.div
            data-lens
            className="absolute left-0 top-0 touch-none rounded-full"
            style={{ width: `${LENS}cqw`, height: `${LENS}cqw`, transform: place }}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse") return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setStopped(true);
            }}
            onPointerMove={(e) => {
              if (e.pointerType !== "mouse" && e.currentTarget.hasPointerCapture(e.pointerId)) follow(e);
            }}
            onPointerUp={(e) => {
              if (e.pointerType === "mouse") return;
              // Let go on the move, it slides on by its own weight.
              const [vx, vy] = [x.getVelocity(), y.getVelocity()];
              if (Math.hypot(vx, vy) < 25) return;
              moveTo([
                Math.min(96, Math.max(4, x.get() + vx * THROW)),
                Math.min(TALL - 4, Math.max(4, y.get() + vy * THROW)),
              ]);
            }}
          >
            {glass === "plain" && <PlainLens look={spell.after} x={x} y={y} />}
          </motion.div>
        </motion.div>

        <div aria-hidden className="pointer-events-none absolute -left-[21%] -top-[27.5%] w-[48%] -rotate-[13deg]">
          {/* Dropped on as the page opens, then nudged by each spell (hat-physics.ts). */}
          <div ref={hat} className="hat origin-[50%_88%] will-change-transform lg:motion-safe:invisible">
            <HatArt shadow />
          </div>
        </div>
      </div>

      <div className="relative -mx-6 mt-10 flex flex-col items-center gap-3 sm:-mx-10">
        <SpellTabs
          index={index}
          reduce={!!reduce}
          onPick={(i) => {
            setStopped(true);
            setIndex(i);
            moveTo(SPELLS[i].at);
          }}
        />
        <Link
          href={`/tools/${spell.tool}`}
          className="glass-night group inline-flex min-h-11 items-center gap-1.5 rounded-full px-5 text-sm font-semibold text-white transition-colors duration-200 hover:text-amber-200"
        >
          Open {spell.name}
          <ArrowRight className="h-4 w-4 transition-transform duration-200 ease-out group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  );
}

const TAB =
  "flex h-11 items-center whitespace-nowrap rounded-full px-2.5 text-[13px] font-semibold max-[359px]:px-2 sm:px-4 sm:text-sm";

/**
 * The spells' buttons. The chosen one's amber pill is a window onto a second,
 * dark-lettered copy of the row: as it slides, each letter changes colour
 * exactly where the pill's edge crosses it, so no label is ever lost.
 */
function SpellTabs({ index, reduce, onPick }: { index: number; reduce: boolean; onPick: (i: number) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState(false);
  const l = useMotionValue(0);
  const r = useMotionValue(0);
  const left = useSpring(l, SPRING_LAYOUT);
  const right = useSpring(r, SPRING_LAYOUT);
  const clipPath = useMotionTemplate`inset(0px ${right}px 0px ${left}px round 9999px)`;

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const place = (jump: boolean) => {
      const tab = el.children[index] as HTMLElement | undefined;
      if (!tab) return;
      const [a, b] = [tab.offsetLeft, el.clientWidth - tab.offsetLeft - tab.offsetWidth];
      if (jump) {
        l.jump(a);
        r.jump(b);
        left.jump(a);
        right.jump(b);
      } else {
        l.set(a);
        r.set(b);
      }
    };
    place(reduce || !measured);
    setMeasured(true);
    // Only a change of size, not the observer's first call, moves it at once.
    let first = true;
    const observer = new ResizeObserver(() => {
      if (!first) place(true);
      first = false;
    });
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, reduce]);

  return (
    <div className="glass-night max-w-full rounded-full p-1">
      <div className="relative">
        <div ref={row} role="group" aria-label="See the page after a spell" className="relative flex">
          {SPELLS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={i === index}
              onClick={() => onPick(i)}
              className={cn(TAB, i === index && !measured ? "bg-amber-200 text-indigo-900" : "text-white transition-colors duration-200", i !== index && "hover:text-amber-200")}
            >
              {s.label}
            </button>
          ))}
        </div>
        {measured && (
          <motion.div aria-hidden className="pointer-events-none absolute inset-0 flex bg-amber-200 text-indigo-900 forced-colors:hidden" style={{ clipPath }}>
            {SPELLS.map((s) => (
              <span key={s.id} className={TAB}>
                {s.label}
              </span>
            ))}
          </motion.div>
        )}
      </div>
    </div>
  );
}

/** A lens in plain HTML, for browsers without WebGL. */
function PlainLens({ look, x, y }: { look: Look; x: ReturnType<typeof useSpring>; y: ReturnType<typeof useSpring> }) {
  const tx = useTransform(x, (v) => LENS / 2 - ZOOM * v);
  const ty = useTransform(y, (v) => LENS / 2 - ZOOM * v);
  const transform = useMotionTemplate`translate(${tx}cqw, ${ty}cqw) scale(${ZOOM})`;
  return (
    <>
      <span className="absolute inset-0 rounded-full shadow-[3.4cqw_5.3cqw_6cqw_rgb(14_18_76/0.36),0.8cqw_1.4cqw_1.4cqw_rgb(14_18_76/0.3)]" />
      <span className="absolute inset-[1cqw] block overflow-hidden rounded-full">
        <motion.span className="absolute -left-[1cqw] -top-[1cqw] block origin-top-left" style={{ width: "100cqw", height: `${TALL}cqw`, transform }}>
          <Invoice look={look} />
        </motion.span>
      </span>
      <span className="absolute inset-0 rounded-full border-[1.8cqw] border-[#C08A33] shadow-[inset_0.5cqw_0.7cqw_1.2cqw_rgb(16_23_95/0.3)]" />
    </>
  );
}
