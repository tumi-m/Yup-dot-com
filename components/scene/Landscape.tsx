"use client";

import { useAmbient } from "@/components/motion/primitives";
import { PALETTE } from "@/lib/palette";
import type { ToolHue } from "@/lib/tools";
import { cn } from "@/lib/utils";

/*
 * The product's scenery, cut from the palette's paper: a dusk sky round a low
 * sun for the home page and the sign-in pages, and a morning view in one hue
 * for the pages where the work gets done. All of it is decoration: hidden
 * from assistive technology, and left out of print and high contrast.
 */

/** Hill outlines in a 1440 by 200 box, far to near. */
const HILLS = [
  "M0 104C180 34 360 58 560 92S900 150 1080 82 1340 36 1440 66V200H0Z",
  "M0 128C160 158 300 164 480 122S800 58 980 112 1280 172 1440 112V200H0Z",
  "M0 158C220 106 420 116 640 154S1060 190 1220 150 1380 128 1440 138V200H0Z",
  "M0 178C260 198 460 150 760 172S1200 196 1440 164V200H0Z",
];

function Hill({ shape, fill, className, sink, height }: { shape: number; fill: string; className?: string; sink?: number; height: string }) {
  return (
    <div
      className={cn("absolute inset-0", sink !== undefined && "hill-sink")}
      style={sink === undefined ? undefined : ({ "--sink": `${sink}px` } as React.CSSProperties)}
    >
      <svg viewBox="0 0 1440 200" preserveAspectRatio="none" className={cn("hill", className)} style={{ height }}>
        <path d={HILLS[shape]} fill={fill} />
      </svg>
    </div>
  );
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
  size: i % 6 === 0 ? 9 + rand() * 7 : 1.6 + rand() * 1.8,
  /** Every sixth is drawn with four points, like the one on the hat. */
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
            <svg viewBox="0 0 20 20" className="h-full w-full">
              <path d="M10 0c.8 6 3.2 9.2 10 10-6.8.8-9.2 4-10 10-.8-6-3.2-9.2-10-10C6.8 9.2 9.2 6 10 0Z" fill="currentColor" />
            </svg>
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * Sheets of the dusk sky, widest first: [size as a share of the scene unit,
 * colour, shape, seconds a turn]. The widest are still: they cover most of
 * the screen, so turning them would cost the most and show the least.
 */
const RINGS: [number, string, string, number][] = [
  [2.05, "#1A2479", "47% 53% 51% 49% / 52% 48% 53% 47%", 0],
  [1.68, PALETTE.indigo[800], "52% 48% 46% 54% / 48% 53% 47% 52%", 0],
  [1.32, PALETTE.indigo[700], "48% 52% 54% 46% / 53% 47% 51% 49%", 0],
  [1.04, "#4358DC", "53% 47% 48% 52% / 47% 52% 48% 53%", 150],
  [0.7, PALETTE.coral[300], "47% 53% 52% 48% / 52% 48% 54% 46%", 120],
  [0.58, PALETTE.amber[200], "52% 48% 47% 53% / 47% 53% 49% 51%", 100],
  [0.46, PALETTE.amber[50], "49% 51% 52% 48% / 51% 49% 48% 52%", 90],
];

/** The sun and the sky round it. `className` places its centre, and can set the scene unit (--u). */
function Rings({ className }: { className: string }) {
  return (
    <div className={cn("absolute h-0 w-0 [--u:36rem] sm:[--u:44rem] lg:[--u:min(66vw,60rem)]", className)}>
      <div className="sun-set">
        <div className="sky-open">
          {RINGS.map(([size, color, shape, turn], i) => (
            <span
              key={size}
              className={cn("sky-ring", turn > 0 && "sky-ring-turn", i % 2 === 1 && "sky-ring-back")}
              style={{ width: `calc(var(--u) * ${size})`, background: color, borderRadius: shape, "--turn": `${turn}s` } as React.CSSProperties}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Dusk: rings of cut paper round the setting sun, stars at the top, and hills
 * along the bottom. `ground` ends in the page's own paper, so what follows
 * reads as the nearest hill.
 */
export function Dusk({ sun, stars = "h-1/2", ground = true, className }: {
  sun: string;
  /** How far down the stars reach, so none sits against small text. */
  stars?: string;
  ground?: boolean;
  className?: string;
}) {
  const ref = useAmbient<HTMLDivElement>();
  return (
    <div ref={ref} aria-hidden className={cn("scenery pointer-events-none absolute inset-0 overflow-hidden bg-indigo-900", className)}>
      <Rings className={sun} />
      <Stars className={cn("bottom-auto", stars)} />
      <Hill shape={0} fill="#5467D8" height="250px" sink={70} />
      <Hill shape={1} fill={PALETTE.indigo[700]} height="210px" sink={45} />
      <Hill shape={2} fill={PALETTE.indigo[900]} height="170px" sink={20} />
      {ground && <Hill shape={3} fill={PALETTE.paper[50]} height="150px" />}
    </div>
  );
}

/** Morning in one hue: a pale sun behind the title, hills under the work. */
export function Morning({ hue, low = false, className }: {
  hue: ToolHue | "stone";
  /** Shorter hills, for a page whose text runs down to them. */
  low?: boolean;
  className?: string;
}) {
  const c = PALETTE[hue];
  return (
    <div aria-hidden className={cn("scenery pointer-events-none absolute inset-x-0 top-0 h-[460px] overflow-hidden", className)} style={{ background: c[100] }}>
      <div className="absolute left-1/2 top-[130px] h-0 w-0">
        <span className="absolute h-[620px] w-[620px] -translate-x-1/2 -translate-y-1/2 rounded-[48%_52%_51%_49%/52%_48%_52%_48%]" style={{ background: `color-mix(in srgb, ${c[50]} 45%, ${c[100]})` }} />
        <span className="absolute h-[400px] w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-[52%_48%_48%_52%/48%_52%_49%_51%]" style={{ background: c[50] }} />
      </div>
      {!low && <Hill shape={0} fill={`color-mix(in srgb, ${c[200]} 60%, ${c[100]})`} height="210px" className="hill-soft" />}
      <Hill shape={1} fill={c[200]} height={low ? "110px" : "170px"} className="hill-soft" />
      <Hill shape={2} fill={`color-mix(in srgb, ${c[300]} 55%, ${c[200]})`} height={low ? "84px" : "120px"} className="hill-soft" />
      <Hill shape={3} fill={PALETTE.paper[50]} height={low ? "70px" : "110px"} className="hill-soft" />
    </div>
  );
}

/** Morning over every category at once, for the page that lists them all. */
export function MorningAll({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("scenery pointer-events-none absolute inset-x-0 top-0 overflow-hidden bg-indigo-100", className)}>
      <div className="absolute left-1/2 top-[110px] h-0 w-0">
        <span className="absolute h-[560px] w-[560px] -translate-x-1/2 -translate-y-1/2 rounded-[48%_52%_51%_49%/52%_48%_52%_48%] bg-indigo-50" />
      </div>
      <Hill shape={0} fill={PALETTE.sage[300]} height="190px" className="hill-soft" />
      <Hill shape={1} fill={PALETTE.amber[200]} height="165px" className="hill-soft" />
      <Hill shape={0} fill={PALETTE.coral[300]} height="120px" className="hill-soft -scale-x-100" />
      <Hill shape={1} fill={PALETTE.indigo[600]} height="96px" className="hill-soft -scale-x-100" />
      <Hill shape={3} fill={PALETTE.paper[50]} height="90px" className="hill-soft" />
    </div>
  );
}

/** The crest of the next section, drawn above its own top edge. */
export function Crest({ fill, shape = 2, className }: { fill: string; shape?: number; className?: string }) {
  return (
    <div aria-hidden className={cn("scenery pointer-events-none absolute inset-x-0 bottom-full h-[110px] overflow-hidden", className)}>
      <Hill shape={shape} fill={fill} height="110px" />
    </div>
  );
}
