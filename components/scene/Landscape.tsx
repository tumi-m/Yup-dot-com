"use client";

import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "motion/react";
import { RESIZE_T, useAmbient } from "@/components/motion/primitives";
import { PALETTE } from "@/lib/palette";
import type { ToolHue } from "@/lib/tools";
import { cn } from "@/lib/utils";
import { CLOUDS, FAR, FAR_TREES, GROUND, MID, MID_TREES, NEAR, NEAR_TREES, ROUNDS, STRIP, TOWER, TOWER_LIGHTS, TOWER_SHADOW } from "./shapes";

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

type Box = { x: number; y: number; w: number; h: number };

/**
 * One sheet: its shadows, its colour, its grain, and its relief: a picture of
 * faint white and black that rounds the cut edge, lit where it faces the lamp
 * (scripts/draw-scenery.mjs), and so works over any colour.
 */
function Sheet({ d, fill, light, soft, box, relief, reliefBox, grain, sheen, unit = 1, under }: {
  d: string;
  fill: string;
  light: Light;
  /** The soft shadow's picture and where it lies. */
  soft?: string;
  box?: Box;
  relief?: string;
  reliefBox?: Box;
  /** The grain's pattern, if it has any. */
  grain?: string;
  sheen?: boolean;
  /** Drawing units to a pixel on screen. */
  unit?: number;
  /** Card behind this sheet that shares its shadow and relief: [outline, colour]. */
  under?: [string, string];
}) {
  const [near, far] = DEPTH[light];
  const move = (x: number, y: number) => `translate(${+(x * unit).toFixed(2)} ${+(y * unit).toFixed(2)})`;
  /** Everything of this sheet's, back to front. */
  const all = under ? [under[0], d] : [d];
  return (
    <>
      {soft && box && <image href={`/scenery/shadows/${soft}.webp`} x={box.x} y={box.y} width={box.w} height={box.h} opacity={far} preserveAspectRatio="none" />}
      {all.map((o, i) => (
        <g key={i} fill="#050720">
          <path d={o} opacity={near * 0.4} transform={move(2.6, 3.8)} />
          <path d={o} opacity={near * 0.8} transform={move(1.2, 1.8)} />
        </g>
      ))}
      {under && <path d={under[0]} fill={under[1]} />}
      <path d={d} fill={fill} />
      {sheen && <path d={d} fill="url(#paper-light)" />}
      {grain && all.map((o, i) => <path key={i} d={o} fill={`url(#${grain})`} />)}
      {relief && reliefBox && <image href={`/scenery/relief/${relief}.webp`} x={reliefBox.x} y={reliefBox.y} width={reliefBox.w} height={reliefBox.h} />}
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

/** The hills, by name: [outline, the trees tucked behind it]. */
const HILL = { far: [FAR, FAR_TREES], mid: [MID, MID_TREES], near: [NEAR, NEAR_TREES], ground: [GROUND, ""] } as const;

/** One of the hills: a long strip, its middle at the middle of the window. */
function Strip({ hill, fill, trees, light, className }: {
  hill: keyof typeof HILL;
  fill: string;
  /** The trees' card, a shade off the hill's own. */
  trees?: string;
  light: Light;
  className?: string;
}) {
  const [d, behind] = HILL[hill];
  const plain = hill === "ground";
  return (
    <svg viewBox={`0 0 ${STRIP.w} ${STRIP.h}`} className={cn("strip", className)}>
      <Sheet
        d={d} fill={fill} light={light} under={trees && behind ? [behind, trees] : undefined}
        soft={plain ? undefined : hill} box={WHOLE} relief={hill} reliefBox={WHOLE}
        // The ground has no grain: it runs on into the page.
        grain={plain ? undefined : "paper-grain"}
      />
    </svg>
  );
}

/** The wizard's tower, stacked from its pieces, on the strip it shares with the middle hill. */
function Tower() {
  const box = TOWER_SHADOW;
  return (
    <svg viewBox={`0 0 ${STRIP.w} ${STRIP.h}`} className="strip max-xl:hidden">
      <image href="/scenery/shadows/tower.webp" x={box.x} y={box.y} width={box.w} height={box.h} opacity={DEPTH.night[1]} />
      {TOWER.map(([roof, d], i) => (
        <path key={i} d={d} fill={roof ? PALETTE.coral[600] : "#27359A"} />
      ))}
      {/* Windows are holes: dark at the lip nearest the lamp, lamplight further in. */}
      <path d={TOWER_LIGHTS} fill="#7A4A12" />
      <path d={TOWER_LIGHTS} fill={PALETTE.amber[200]} transform="translate(0.9 1.3)" clipPath="url(#tower-panes)" />
      <clipPath id="tower-panes">
        <path d={TOWER_LIGHTS} />
      </clipPath>
      <image href="/scenery/relief/tower.webp" x={box.x} y={box.y} width={box.w} height={box.h} />
    </svg>
  );
}

const ROUND_BOX = { x: -60, y: -60, w: 1120, h: 1120 };
const ROUND = { x: 0, y: 0, w: 1000, h: 1000 };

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
      <Sheet d={ROUNDS[i]} fill={color} light="night" soft={`round-${i}`} box={ROUND_BOX} relief={`round-${i}`} reliefBox={ROUND} grain={`grain-${i}`} sheen unit={1.05 / size} />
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
      <Sheet d={d} fill={fill} light="night" soft={`cloud-${index}`} box={{ x: -40, y: -40, w: w + 80, h: h + 80 }} relief={`cloud-${index}`} reliefBox={{ x: 0, y: 0, w, h }} grain="paper-grain" />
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
      </defs>
    </svg>
  );
}

/** Folded down out of sight until the scene opens, then stands up `after` seconds, a little too far and back. */
function Fold({ after, children }: { after: number; children: React.ReactNode }) {
  return (
    <div className="fold absolute inset-0" style={{ "--after": `${after}s` } as React.CSSProperties}>
      {children}
    </div>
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
export function Dusk({ sun, stars = "h-1/2", ground = true, clouds = true, tower = true, near = false, low = false, className }: {
  sun: string;
  /** How far down the stars reach, so none sits against small text. */
  stars?: string;
  ground?: boolean;
  clouds?: boolean;
  tower?: boolean;
  /** Only the sheets close round the sun, where a title stands just below them. */
  near?: boolean;
  /** The hills stand further down, clear of what is in the middle. */
  low?: boolean;
  className?: string;
}) {
  const names = ["far", "mid", "near", ...ROUNDS.map((_, i) => `round-${i}`).slice(near ? STILL : 0)];
  const art = names.flatMap((n) => [`/scenery/relief/${n}.webp`, `/scenery/shadows/${n}.webp`]);
  for (const src of art) preload(src, { as: "image" });
  // The hills lie folded away until their shadows and lit edges are in, then
  // stand up: card that gained them where it stood would seem to pop.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let off = false;
    const show = () => !off && setOpen(true);
    void Promise.all(art.map((src) => Object.assign(new Image(), { src }).decode().catch(() => null))).then(show);
    const late = setTimeout(show, 1600);
    return () => {
      off = true;
      clearTimeout(late);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const ref = useAmbient<HTMLDivElement>();
  const tilt = useTilt(ref);
  return (
    <div ref={ref} aria-hidden data-open={open || undefined} className={cn("scenery scene pop-up pointer-events-none absolute inset-0 overflow-hidden card-stock bg-indigo-900", className)}>
      <Paint />
      <Rings className={sun} tilt={tilt} near={near} />
      <Stars className={cn("bottom-auto top-[70px] overflow-visible", stars)} />
      {clouds && (
        <div className={cn("cloud-in absolute h-0 w-0 max-lg:hidden", sun)}>
          <Lift z={17} tilt={tilt}>
            <div className="cloud-drift [--drift:70s]">
              <Cloud index={1} fill={PALETTE.coral[100]} className="left-[13.8rem] top-[-18.6rem] [@media(max-height:820px)]:top-[-14.8rem] min-[1800px]:left-[20rem] min-[1800px]:top-[-21rem]" />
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
      <motion.div {...GLIDE} className={cn("absolute inset-x-0 h-[420px]", low ? "-bottom-[150px]" : "bottom-0")}>
      <Sink by={56}>
        <Lift z={15} tilt={tilt}>
          <Fold after={0}>
            <Strip hill="far" fill="#5A6DDE" trees="#5061CE" light="night" />
          </Fold>
        </Lift>
        <Lift z={19} tilt={tilt}>
          {tower && (
            <Fold after={0.34}>
              <Tower />
            </Fold>
          )}
          <Fold after={0.1}>
            <Strip hill="mid" fill="#3447B2" trees="#2D3EA2" light="night" />
          </Fold>
        </Lift>
      </Sink>
      {/* The nearest hill keeps the page's own pace, so the ones behind sink past it. */}
      <Lift z={24} tilt={tilt}>
        <Fold after={0.2}>
          <Strip hill="near" fill="#141C6B" trees="#101759" light="night" />
        </Fold>
      </Lift>
      {ground && <Strip hill="ground" fill={PALETTE.paper[50]} light="night" />}
      </motion.div>
    </div>
  );
}

/** Which stretch of the hills each hue shows, so no two kinds of page have the same trees. */
const STRETCH: Record<ToolHue | "stone", number> = { indigo: -290, coral: 190, sky: -380, sage: 420, amber: 70, crimson: -160, graphite: 620, stone: 520 };

/** Morning in one hue: a pale sun behind the title, hills under the work. */
export function Morning({ hue, low = false, stretch, className }: {
  hue: ToolHue | "stone";
  /** Only the nearest hill, for a page whose text runs down to it. */
  low?: boolean;
  /** Another part of the hills than the hue's own, in pixels. */
  stretch?: number;
  className?: string;
}) {
  const c = PALETTE[hue];
  const mix = (a: string, b: string, share: number) => `color-mix(in srgb, ${a} ${share}%, ${b})`;
  return (
    <div aria-hidden className={cn("scenery scene pointer-events-none absolute inset-x-0 top-0 h-[460px] overflow-hidden", className)} style={{ background: c[100], "--stretch": `${stretch ?? STRETCH[hue]}px` } as React.CSSProperties}>
      <Paint />
      {/* Wide enough that the whole title sits on the sun, off its edges. */}
      <div className="absolute left-1/2 top-[170px] h-0 w-0">
        {[[1060, mix(c[50], c[100], 45), 1], [650, c[50], 4]].map(([w, fill, r]) => (
          <svg key={r} viewBox="0 0 1000 1000" className="sky-round" style={{ width: w }}>
            <Sheet d={ROUNDS[r as number]} fill={fill as string} light="day" soft={`round-${r}`} box={ROUND_BOX} relief={`round-${r}`} reliefBox={ROUND} unit={1000 / (w as number)} />
          </svg>
        ))}
      </div>
      {!low && <Strip hill="far" fill={mix(c[200], c[100], 55)} trees={mix(c[200], c[100], 90)} light="day" />}
      {!low && <Strip hill="mid" fill={mix(c[300], c[200], 22)} trees={mix(c[300], c[200], 48)} light="day" />}
      <Strip hill="near" fill={mix(c[300], c[200], low ? 30 : 75)} trees={mix(c[400], c[300], low ? 0 : 35)} light="day" className={low ? "strip-low" : undefined} />
      <Strip hill="ground" fill={PALETTE.paper[50]} light="day" />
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
            <Sheet d={ROUNDS[r as number]} fill={fill as string} light="day" soft={`round-${r}`} box={ROUND_BOX} relief={`round-${r}`} reliefBox={ROUND} unit={1000 / (w as number)} />
          </svg>
        ))}
      </div>
      <Strip hill="far" fill={PALETTE.indigo[200]} trees="#B7C8FE" light="day" className="strip-low" />
      <Strip hill="mid" fill={PALETTE.indigo[400]} trees="#6C89F6" light="day" className="strip-low" />
      <Strip hill="near" fill={PALETTE.indigo[600]} trees={PALETTE.indigo[700]} light="day" />
      <Strip hill="ground" fill={PALETTE.paper[50]} light="day" />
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
export function Crest({ fill, hill = "near", light = "day", stretch = 330 }: { fill: string; hill?: "mid" | "near"; light?: Light; stretch?: number }) {
  return (
    <div aria-hidden className={cn("scenery scene pointer-events-none absolute inset-x-0 bottom-full overflow-hidden", hill === "mid" ? "h-[210px]" : "h-[170px]")} style={{ "--stretch": `${stretch}px` } as React.CSSProperties}>
      <Paint />
      <Strip hill={hill} fill={fill} trees={fill} light={light} className={hill === "mid" ? "strip-crest-mid" : "strip-crest-near"} />
    </div>
  );
}
