"use client";

import { useEffect, useRef } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "motion/react";
import { RESIZE_T, useAmbient } from "@/components/motion/primitives";
import { PALETTE } from "@/lib/palette";
import type { ToolHue } from "@/lib/tools";
import { cn } from "@/lib/utils";
import { CLOUDS, FAR, GROUND, MID, NEAR, ROUNDS, STRIP, TOWER, TOWER_LIGHTS, TOWER_SHADOW } from "./shapes";

/*
 * The product's scenery: sheets of card, cut by knife and stacked. One lamp
 * lights all of it from the upper left, so every sheet has a lit edge there
 * and drops its shadow to the lower right, tight where it touches and soft
 * further out, in a deeper shade of whatever it falls on. Sheets shift
 * against each other by their height, as they do when you move your head;
 * nothing spins, so no shadow ever points the wrong way.
 *
 * All of it is decoration: hidden from assistive technology, and left out of
 * print and high contrast.
 */

/**
 * How dark a sheet's shadow is: [where it nearly touches, further out]. The
 * soft one is a small blurred picture (scripts/draw-scenery.mjs) and the tight
 * one plain outlines, so a sheet is painted once and then only moved. As CSS
 * filters the same shadows were worked out again on every frame.
 */
const DEPTH = { night: [0.3, 0.62], day: [0.1, 0.17] } as const;
type Light = keyof typeof DEPTH;

/** One sheet: its shadows, the lit hair of its cut edge, its colour and its grain. */
function Sheet({ d, fill, light, lit, soft, box, grain, sheen, unit = 1 }: {
  d: string;
  fill: string;
  light: Light;
  /** How bright the cut edge facing the lamp is, 0 to 1. */
  lit: number;
  /** The soft shadow's picture and where it lies. */
  soft?: string;
  box?: { x: number; y: number; w: number; h: number };
  /** The grain's pattern, if it has any. */
  grain?: string;
  sheen?: boolean;
  /** Drawing units to a pixel on screen. */
  unit?: number;
}) {
  const [near, far] = DEPTH[light];
  const move = (x: number, y: number) => `translate(${+(x * unit).toFixed(2)} ${+(y * unit).toFixed(2)})`;
  return (
    <>
      {soft && box && <image href={`/scenery/shadows/${soft}.webp`} x={box.x} y={box.y} width={box.w} height={box.h} opacity={far} preserveAspectRatio="none" />}
      <path d={d} fill="#050720" opacity={near * 0.4} transform={move(2.6, 3.8)} />
      <path d={d} fill="#050720" opacity={near * 0.7} transform={move(1.5, 2.2)} />
      <path d={d} fill="#050720" opacity={near} transform={move(0.7, 1)} />
      {lit > 0 && <path d={d} fill={sheen ? "url(#paper-lit)" : "#fff"} opacity={lit} transform={move(-0.7, -0.9)} />}
      <path d={d} fill={fill} />
      {sheen && <path d={d} fill="url(#paper-light)" />}
      {grain && <path d={d} fill={`url(#${grain})`} />}
    </>
  );
}

/** Paper grain, once per scene; `size` keeps it one size on sheets drawn at different scales. */
function Grain({ id, size = 384 }: { id: string; size?: number }) {
  return (
    <pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse">
      <image href="/scenery/grain.webp" width={size} height={size} />
    </pattern>
  );
}

const WHOLE = { x: 0, y: 0, w: STRIP.w, h: STRIP.h };

/** One of the hills: a long strip, its middle at the middle of the window. */
function Strip({ d, fill, light, lit = 0, soft, box = WHOLE, lights, plain, className }: {
  d: string;
  fill: string;
  light: Light;
  lit?: number;
  soft?: string;
  box?: { x: number; y: number; w: number; h: number };
  lights?: string;
  /** Without grain, where it runs on into the page. */
  plain?: boolean;
  className?: string;
}) {
  return (
    <svg viewBox={`0 0 ${STRIP.w} ${STRIP.h}`} className={cn("strip", className)}>
      <Sheet d={d} fill={fill} light={light} lit={lit} soft={soft} box={box} grain={plain ? undefined : "paper-grain"} />
      {lights && <path d={lights} fill={PALETTE.amber[200]} />}
    </svg>
  );
}

const ROUND_BOX = { x: -60, y: -60, w: 1120, h: 1120 };

type Tilt = { x: MotionValue<number>; y: MotionValue<number> };

/** Moves with the pointer by `z`: how high the sheet stands. */
function Lift({ z, tilt, children }: { z: number; tilt: Tilt; children: React.ReactNode }) {
  const x = useTransform(tilt.x, (v) => v * z);
  const y = useTransform(tilt.y, (v) => v * z * 0.6);
  return (
    <motion.div className="absolute inset-0" style={{ x, y }}>
      {children}
    </motion.div>
  );
}

/** Where a mouse is over the scene's section, from -1 to 1, softened. Still for touch and reduced motion. */
function useTilt(scene: React.RefObject<HTMLElement | null>): Tilt {
  const reduce = useReducedMotion();
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const x = useSpring(px, { stiffness: 38, damping: 16 });
  const y = useSpring(py, { stiffness: 38, damping: 16 });
  useEffect(() => {
    const area = scene.current?.parentElement;
    if (!area || reduce) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      // From the window, not the element: no layout is read as the mouse moves.
      px.set(-((e.clientX / window.innerWidth) * 2 - 1));
      py.set(-((e.clientY / window.innerHeight) * 2 - 1));
    };
    const leave = () => {
      px.set(0);
      py.set(0);
    };
    area.addEventListener("pointermove", move, { passive: true });
    area.addEventListener("pointerleave", leave);
    return () => {
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", leave);
    };
  }, [scene, reduce, px, py]);
  return { x, y };
}

/** Deterministic, so server and client draw the same sky. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}
const rand = seeded(42);
const STARS = Array.from({ length: 26 }, (_, i) => ({
  left: rand() * 100,
  top: rand() * 100,
  size: i % 6 === 0 ? 10 + rand() * 8 : 1.6 + rand() * 1.6,
  /** Every sixth is cut from card with four points, like the ones on the hat. */
  point: i % 6 === 0,
  delay: rand() * 4,
  duration: 3 + rand() * 4,
}));

/** A quiet handful of stars, twinkling (opacity only) while on screen. */
export function Stars({ className }: { className?: string }) {
  const ref = useAmbient<HTMLDivElement>();
  return (
    <div ref={ref} aria-hidden className={cn("scenery pointer-events-none absolute inset-0 overflow-hidden text-amber-200", className)}>
      {STARS.map((s, i) => (
        <span
          key={i}
          className={cn("absolute motion-safe:animate-twinkle", !s.point && "rounded-full bg-indigo-100", i % 2 === 1 && "hidden sm:block")}
          style={{
            left: `${s.left}%`,
            top: `${s.top}%`,
            width: s.size,
            height: s.size,
            animationDelay: `${s.delay}s`,
            animationDuration: `${s.duration}s`,
          }}
        >
          {s.point && (
            <svg viewBox="0 0 20 20" className="h-full w-full overflow-visible">
              <path d="M10 0c.8 6 3.2 9.2 10 10-6.8.8-9.2 4-10 10-.8-6-3.2-9.2-10-10C6.8 9.2 9.2 6 10 0Z" fill="currentColor" />
            </svg>
          )}
        </span>
      ))}
    </div>
  );
}

/** Sheets of the dusk sky, widest first: [size as a share of the scene unit, colour]. */
const RINGS: [number, string][] = [
  [2.05, "#1A2479"],
  [1.68, PALETTE.indigo[800]],
  [1.32, PALETTE.indigo[700]],
  [1.02, "#4358DC"],
  [0.7, PALETTE.coral[300]],
  [0.57, PALETTE.amber[200]],
  [0.44, PALETTE.amber[50]],
];
/** The widest sheets, painted together: they cover most of the screen, and moving them would show the least. */
const STILL = 3;

function Ring({ i, className }: { i: number; className?: string }) {
  const [size, color] = RINGS[i];
  return (
    <svg
      viewBox="0 0 1000 1000"
      className={cn("sky-round", className)}
      style={{ width: `calc(var(--u) * ${size})`, "--at": `${(RINGS.length - i) * 0.07}s` } as React.CSSProperties}
    >
      <defs>
        <Grain id={`grain-${i}`} size={(384 / size) * 1.05} />
      </defs>
      <Sheet d={ROUNDS[i]} fill={color} light="night" lit={i < STILL ? 0.22 : 0.5} soft={`round-${i}`} box={ROUND_BOX} grain={`grain-${i}`} sheen unit={1.05 / size} />
    </svg>
  );
}

/** What hangs from the foot of a scene glides with it when the page above changes height, as the page does. */
const GLIDE = { layout: "position", transition: { layout: RESIZE_T } } as const;

/** The sun and the sky round it. `className` places its centre, and can set the scene unit (--u). */
function Rings({ className, tilt, near }: { className: string; tilt: Tilt; near: boolean }) {
  return (
    <motion.div {...GLIDE} className={cn("absolute h-0 w-0 [--u:36rem] sm:[--u:44rem] lg:[--u:min(66vw,60rem)]", className)}>
      <div className="sun-set">
        {!near && (
          <div className="absolute inset-0">
            {RINGS.slice(0, STILL).map(([size], i) => (
              <Ring key={size} i={i} />
            ))}
          </div>
        )}
        {RINGS.slice(STILL).map(([size], i) => (
          <Lift key={size} z={6 + i * 2} tilt={tilt}>
            <Ring i={i + STILL} className="sky-round-open" />
          </Lift>
        ))}
      </div>
    </motion.div>
  );
}

function Cloud({ index, fill, className }: { index: number; fill: string; className: string }) {
  const [w, h, d] = CLOUDS[index];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className={cn("absolute overflow-visible", className)}>
      <Sheet d={d} fill={fill} light="night" lit={0.6} soft={`cloud-${index}`} box={{ x: -40, y: -40, w: w + 80, h: h + 80 }} grain="paper-grain" />
    </svg>
  );
}

/** Paint shared by every sheet in a scene. */
function Paint() {
  return (
    <svg aria-hidden width="0" height="0" className="absolute">
      <defs>
        <Grain id="paper-grain" />
        {/* The lamp falls off across a sheet. */}
        <linearGradient id="paper-light" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.09" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#050720" stopOpacity="0.1" />
        </linearGradient>
        {/* A round sheet's cut edge: bright where it faces the lamp, gone by its sides. */}
        <linearGradient id="paper-lit" x1="0.1" y1="0" x2="0.62" y2="0.72">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.45" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function Sink({ by, children }: { by: number; children: React.ReactNode }) {
  return (
    <div className="hill-sink absolute inset-0" style={{ "--sink": `${by}px` } as React.CSSProperties}>
      {children}
    </div>
  );
}

/**
 * Dusk: rings of card round the setting sun, stars at the top, a wizard's
 * tower on the hills. `ground` ends in the page's own paper, so what follows
 * reads as the nearest hill.
 */
export function Dusk({ sun, stars = "h-1/2", ground = true, clouds = true, tower = true, near = false, className }: {
  sun: string;
  /** How far down the stars reach, so none sits against small text. */
  stars?: string;
  ground?: boolean;
  clouds?: boolean;
  tower?: boolean;
  /** Only the sheets close round the sun, where a title stands just below them. */
  near?: boolean;
  className?: string;
}) {
  const ref = useAmbient<HTMLDivElement>();
  const tilt = useTilt(ref);
  return (
    <div ref={ref} aria-hidden className={cn("scenery scene pointer-events-none absolute inset-0 overflow-hidden card-stock bg-indigo-900", className)}>
      <Paint />
      <Rings className={sun} tilt={tilt} near={near} />
      <Stars className={cn("bottom-auto", stars)} />
      {clouds && (
        <div className={cn("absolute h-0 w-0 max-lg:hidden", sun)}>
          <Lift z={17} tilt={tilt}>
            <div className="cloud-drift [--drift:70s]">
              <Cloud index={1} fill={PALETTE.coral[100]} className="left-[13.8rem] top-[-18.6rem] min-[1800px]:left-[20rem] min-[1800px]:top-[-21rem]" />
            </div>
            <div className="cloud-drift [--drift:95s]">
              <Cloud index={0} fill={PALETTE.indigo[200]} className="left-[-29rem] top-[-1.5rem] hidden min-[1400px]:max-[1799px]:block" />
              {/* Wide windows have room for more weather. */}
              <Cloud index={2} fill={PALETTE.indigo[200]} className="left-[-31rem] top-[-5rem] hidden min-[1800px]:block" />
              <Cloud index={1} fill={PALETTE.indigo[300]} className="left-[-88rem] top-[-4rem] hidden min-[2000px]:block" />
            </div>
          </Lift>
        </div>
      )}
      <motion.div {...GLIDE} className="absolute inset-x-0 bottom-0 h-[420px]">
      <Sink by={56}>
        <Lift z={15} tilt={tilt}>
          <Strip d={FAR} soft="far" fill="#5A6DDE" light="night" lit={0.3} />
        </Lift>
        <Lift z={19} tilt={tilt}>
          {tower && <Strip className="max-xl:hidden" d={TOWER} soft="tower" box={TOWER_SHADOW} fill="#1F2D8C" light="night" lit={0.35} lights={TOWER_LIGHTS} />}
          <Strip d={MID} soft="mid" fill={PALETTE.indigo[700]} light="night" lit={0.26} />
        </Lift>
      </Sink>
      {/* The nearest hill keeps the page's own pace, so the ones behind sink past it. */}
      <Lift z={24} tilt={tilt}>
        <Strip d={NEAR} soft="near" fill={PALETTE.indigo[900]} light="night" lit={0.2} />
      </Lift>
      {ground && <Strip d={GROUND} fill={PALETTE.paper[50]} light="night" lit={0} plain />}
      </motion.div>
    </div>
  );
}

/** Which stretch of the hills each hue shows, so no two kinds of page have the same trees. */
const STRETCH: Record<ToolHue | "stone", number> = { indigo: 0, coral: 190, sky: -380, sage: -300, amber: 70, crimson: 130, graphite: -200, stone: 520 };

/** Morning in one hue: a pale sun behind the title, hills under the work. */
export function Morning({ hue, low = false, className }: {
  hue: ToolHue | "stone";
  /** Only the nearest hill, for a page whose text runs down to it. */
  low?: boolean;
  className?: string;
}) {
  const c = PALETTE[hue];
  const mix = (a: string, b: string, share: number) => `color-mix(in srgb, ${a} ${share}%, ${b})`;
  return (
    <div aria-hidden className={cn("scenery scene pointer-events-none absolute inset-x-0 top-0 h-[460px] overflow-hidden", className)} style={{ background: c[100], "--stretch": `${STRETCH[hue]}px` } as React.CSSProperties}>
      <Paint />
      {/* Wide enough that the whole title sits on the sun, off its edges. */}
      <div className="absolute left-1/2 top-[170px] h-0 w-0">
        {[[1060, mix(c[50], c[100], 45), 1], [650, c[50], 4]].map(([w, fill, r]) => (
          <svg key={r} viewBox="0 0 1000 1000" className="sky-round" style={{ width: w }}>
            <Sheet d={ROUNDS[r as number]} fill={fill as string} light="day" lit={0.9} soft={`round-${r}`} box={ROUND_BOX} unit={1000 / (w as number)} />
          </svg>
        ))}
      </div>
      {!low && <Strip d={FAR} soft="far" fill={mix(c[200], c[100], 55)} light="day" lit={0.6} />}
      {!low && <Strip d={MID} soft="mid" fill={mix(c[300], c[200], 22)} light="day" lit={0.5} />}
      <Strip d={NEAR} soft="near" fill={mix(c[300], c[200], low ? 30 : 75)} light="day" lit={0.45} className={low ? "strip-low" : undefined} />
      <Strip d={GROUND} fill={PALETTE.paper[50]} light="day" lit={0.7} plain />
    </div>
  );
}

/** First light, for the page that lists every tool: the palette's blues stepping back to an amber sun. */
export function MorningAll({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("scenery scene pointer-events-none absolute inset-x-0 top-0 overflow-hidden bg-indigo-100", className)} style={{ "--stretch": "-520px" } as React.CSSProperties}>
      <Paint />
      <div className="absolute left-1/2 top-[150px] h-0 w-0">
        {[[860, PALETTE.amber[50], 1], [560, "#FFEFD6", 4]].map(([w, fill, r]) => (
          <svg key={r} viewBox="0 0 1000 1000" className="sky-round" style={{ width: w }}>
            <Sheet d={ROUNDS[r as number]} fill={fill as string} light="day" lit={0.9} soft={`round-${r}`} box={ROUND_BOX} unit={1000 / (w as number)} />
          </svg>
        ))}
      </div>
      <Strip d={FAR} soft="far" fill={PALETTE.indigo[200]} light="day" lit={0.6} className="strip-low" />
      <Strip d={MID} soft="mid" fill={PALETTE.indigo[400]} light="day" lit={0.4} className="strip-low" />
      <Strip d={NEAR} soft="near" fill={PALETTE.indigo[600]} light="day" lit={0.3} />
      <Strip d={GROUND} fill={PALETTE.paper[50]} light="day" lit={0.6} plain />
    </div>
  );
}

/** A small stack of the evening's sheets, to set something on. */
export function Halo({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("scenery pointer-events-none absolute h-0 w-0 [--u:17.5rem] sm:[--u:23rem]", className)}>
      <Paint />
      {RINGS.slice(STILL).map(([size], i) => (
        <Ring key={size} i={i + STILL} />
      ))}
    </div>
  );
}

/** The crest of the next section, drawn above its own top edge. */
export function Crest({ fill, hill = "near", light = "day" }: { fill: string; hill?: "mid" | "near"; light?: Light }) {
  return (
    <div aria-hidden className={cn("scenery scene pointer-events-none absolute inset-x-0 bottom-full overflow-hidden", hill === "mid" ? "h-[210px]" : "h-[170px]")}>
      <Paint />
      <Strip d={hill === "mid" ? MID : NEAR} soft={hill} fill={fill} light={light} lit={0.25} className={hill === "mid" ? "strip-crest-mid" : "strip-crest-near"} />
    </div>
  );
}
