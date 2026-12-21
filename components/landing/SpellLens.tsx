"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { ArrowRight } from "lucide-react";
import { HatArt } from "@/components/scene/HatArt";
import { SPRING_LAYOUT } from "@/components/motion/primitives";
import { cn } from "@/lib/utils";

/*
 * The hero's picture: one invoice, and a glass lens that shows it after a
 * spell. Every size is in cqw, hundredths of the sheet's width, so the page,
 * and the copies of it inside the lens, line up at any size.
 */

/** The sheet's height, in hundredths of its width. */
const TALL = 126;
/** The lens, in the same units, and how much it magnifies. */
const LENS = 52;
const ZOOM = 1.14;
/** The rim bends the page further, as thick glass does. */
const RIM_ZOOM = 1.24;

type Look = "page" | "photo" | "excel" | "signed" | "redacted" | "french";

const SPELLS: { id: string; label: string; tool: string; name: string; base: Look; after: Look; at: [number, number] }[] = [
  { id: "excel", label: "Excel", tool: "pdf-to-excel", name: "PDF to Excel", base: "page", after: "excel", at: [78, 77] },
  { id: "sign", label: "Sign", tool: "sign-pdf", name: "Fill & Sign PDF", base: "page", after: "signed", at: [70, 107] },
  { id: "redact", label: "Redact", tool: "redact-pdf", name: "Redact PDF", base: "page", after: "redacted", at: [29, 40] },
  { id: "translate", label: "Translate", tool: "translate-pdf", name: "Translate PDF", base: "page", after: "french", at: [29, 71] },
  { id: "scan", label: "Scan", tool: "scan-to-pdf", name: "Scan to PDF", base: "photo", after: "page", at: [30, 36] },
];

const EN = {
  invoice: "Invoice",
  to: "Billed to",
  item: "Item",
  qty: "Qty",
  amount: "Amount",
  rows: [["Oak shelves", "2", "3 700"], ["Door repair", "1", "640"], ["Fitting, hours", "3", "960"]],
  total: "Total",
  pay: "Pay to account",
  sign: "Approved by",
};
const FR: typeof EN = {
  invoice: "Facture",
  to: "Facturé à",
  item: "Article",
  qty: "Qté",
  amount: "Montant",
  rows: [["Étagères en chêne", "2", "3 700"], ["Réparation de porte", "1", "640"], ["Pose, heures", "3", "960"]],
  total: "Total",
  pay: "Compte bancaire",
  sign: "Approuvé par",
};

/** A line of the page: placed and sized in cqw. */
function T({ x, y, size = 3.3, right, className, children }: { x?: number; y: number; size?: number; right?: number; className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn("absolute whitespace-nowrap leading-none", className)}
      style={{ top: `${y}cqw`, left: x === undefined ? undefined : `${x}cqw`, right: right === undefined ? undefined : `${right}cqw`, fontSize: `${size}cqw` }}
    >
      {children}
    </span>
  );
}
function Box({ x, y, w, h, className, children }: { x: number; y: number; w: number; h: number; className?: string; children?: React.ReactNode }) {
  return (
    <span className={cn("absolute", className)} style={{ left: `${x}cqw`, top: `${y}cqw`, width: `${w}cqw`, height: `${h}cqw` }}>
      {children}
    </span>
  );
}

/** The invoice, as it is or as a spell leaves it. The names on it are made up. */
function Invoice({ look }: { look: Look }) {
  const t = look === "french" ? FR : EN;
  const excel = look === "excel";
  const redacted = look === "redacted";
  const mark = look === "french" ? "text-indigo-700" : "";
  return (
    <span
      className={cn(
        "absolute inset-0 block overflow-hidden rounded-[1.4cqw] text-graphite-900",
        look === "photo" ? "bg-[#E6D9BF] text-[#5d5345]" : "bg-white"
      )}
    >
      {excel && (
        // The sheet's own cells: rules every row and column, with their names.
        <span className="absolute inset-x-0 -top-[1cqw] bottom-0 bg-[repeating-linear-gradient(180deg,transparent_0_7.7cqw,#CADFC6_7.7cqw_8cqw)]" />
      )}
      <T x={9} y={13} size={6.6} className="font-display font-bold">Karoo Joinery</T>
      <T right={9} y={10} size={3.6} className={cn("font-semibold uppercase tracking-[0.12em] text-coral-700", mark, look === "photo" && "text-inherit")}>{t.invoice}</T>
      <T right={9} y={16} size={3.2} className="text-slate-700">No. 0231</T>

      <T x={9} y={28} size={3} className={cn("text-slate-700", mark)}>{t.to}</T>
      <T x={9} y={33} size={4.2} className="font-semibold">Naledi Mokoena</T>
      <T x={9} y={39.5} size={3.3}>14 Protea Street</T>
      <T x={9} y={44.5} size={3.3}>082 555 0147</T>
      {redacted && (
        <>
          <Box x={8} y={32} w={36} h={6} className="bg-graphite-900" />
          <Box x={8} y={38.8} w={29} h={4.6} className="bg-graphite-900" />
          <Box x={8} y={44} w={24} h={4.6} className="bg-graphite-900" />
          <Box x={8} y={106.5} w={29} h={5} className="bg-graphite-900" />
        </>
      )}

      {excel ? (
        <>
          <Box x={0} y={50} w={100} h={5} className="bg-graphite-100" />
          {["A", "B", "C"].map((c, i) => (
            <T key={c} x={[32, 63, 80][i]} y={51.2} size={2.7} className="text-slate-700">{c}</T>
          ))}
          <Box x={0} y={55} w={100} h={8} className="bg-sage-700" />
          <Box x={5.5} y={50} w={0.3} h={47} className="bg-sage-200" />
          <Box x={57} y={50} w={0.3} h={47} className="bg-sage-200" />
          <Box x={71} y={50} w={0.3} h={47} className="bg-sage-200" />
          {[1, 2, 3, 4, 5].map((n) => (
            <T key={n} x={2} y={49.7 + n * 8} size={2.5} className={n === 1 ? "text-white" : "text-slate-700"}>{n}</T>
          ))}
          <Box x={71} y={87} w={24} h={8} className="border-[0.6cqw] border-sage-600 bg-sage-100/80">
            <span className="absolute -bottom-[1cqw] -right-[1cqw] h-[1.8cqw] w-[1.8cqw] border border-white bg-sage-600" />
          </Box>
        </>
      ) : (
        <>
          <Box x={9} y={62.5} w={82} h={0.4} className="bg-graphite-900/70" />
          {[70.8, 78.8].map((y) => (
            <Box key={y} x={9} y={y} w={82} h={0.25} className="bg-graphite-900/15" />
          ))}
          <Box x={9} y={86.8} w={82} h={0.4} className="bg-graphite-900/70" />
        </>
      )}
      <T x={9} y={57.4} size={3} className={cn("font-semibold", mark, excel && "text-white")}>{t.item}</T>
      <T x={62} y={57.4} size={3} className={cn("font-semibold", mark, excel && "text-white")}>{t.qty}</T>
      <T right={9} y={57.4} size={3} className={cn("font-semibold", mark, excel && "text-white")}>{t.amount}</T>
      {t.rows.map(([item, qty, amount], i) => (
        <span key={item} className="tabular-nums">
          <T x={9} y={65.4 + i * 8} size={3.6} className={mark}>{item}</T>
          <T x={63.5} y={65.4 + i * 8} size={3.6}>{qty}</T>
          <T right={9} y={65.4 + i * 8} size={3.6}>{excel ? amount : `R${amount}`}</T>
        </span>
      ))}
      <T x={9} y={89.4} size={4} className={cn("font-bold", mark)}>{t.total}</T>
      <T right={9} y={89.4} size={4} className="font-bold tabular-nums">{excel ? "5 300" : "R5 300"}</T>

      <T x={9} y={102.5} size={3} className={cn("text-slate-700", mark)}>{t.pay}</T>
      <T x={9} y={107.5} size={3.3} className="tabular-nums">62 0418 7735</T>
      <T x={56} y={114.5} size={3} className={cn("text-slate-700", mark)}>{t.sign}</T>
      <Box x={56} y={112} w={35} h={0.35} className="bg-graphite-900/60" />
      {look === "signed" && (
        <svg viewBox="0 0 140 56" className="absolute overflow-visible" style={{ left: "54cqw", top: "97cqw", width: "39cqw" }}>
          <path
            className="ink-path"
            pathLength={1}
            fill="none"
            stroke="#3245AC"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 44C14 26 20 10 25 7c4 0 1 22 0 34 5-14 14-32 20-33 4 1-4 25-2 33 2 6 9-8 13-13 3-3 7-2 6 3-1 6-8 11-10 7-1-6 8-13 13-9-2 5-4 13 1 12 6-3 13-30 17-34 5 0-9 27-7 33 3 4 9-11 14-11 3 2-6 10-1 12 6 0 9-11 14-11 2 3-4 10 1 11 6-1 12-8 24-12"
          />
        </svg>
      )}
      {look === "photo" && (
        <>
          {/* A phone photo: warm light, a shadow, a crease and a coffee ring. */}
          <span className="absolute inset-0 bg-[linear-gradient(118deg,rgb(60_44_20/0.42),transparent_46%,rgb(90_60_10/0.18))]" />
          <span className="absolute inset-x-0 top-[61cqw] h-[2cqw] bg-[linear-gradient(180deg,rgb(60_44_20/0.28),rgb(255_255_255/0.35))]" />
          <span className="absolute left-[58cqw] top-[22cqw] h-[24cqw] w-[24cqw] rounded-[49%_51%_52%_48%] border-[1.2cqw] border-[#8a5a2b]/45" />
        </>
      )}
    </span>
  );
}

/** One of the lens's copies of the page, enlarged about the point under its middle. */
function Through({ look, x, y, zoom, className }: { look: Look; x: ReturnType<typeof useSpring>; y: ReturnType<typeof useSpring>; zoom: number; className?: string }) {
  const tx = useTransform(x, (v) => LENS / 2 - zoom * v);
  const ty = useTransform(y, (v) => LENS / 2 - zoom * v);
  const transform = useMotionTemplate`translate(${tx}cqw, ${ty}cqw) scale(${zoom})`;
  return (
    <span className={cn("absolute inset-0 block overflow-hidden rounded-full", className)}>
      <motion.span className="absolute left-0 top-0 block origin-top-left" style={{ width: "100cqw", height: `${TALL}cqw`, transform }}>
        <Invoice look={look} />
      </motion.span>
    </span>
  );
}

const LENS_SPRING = { stiffness: 90, damping: 19, mass: 1 } as const;
/** How long each spell is shown before the next, the first time through. */
const SHOW_MS = 4200;

/**
 * Shows each spell once, then rests on the first. The lens follows a mouse
 * over the page and can be dragged by a finger; choosing a spell, or taking
 * the lens, stops the tour.
 */
export function SpellLens({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  const [stopped, setStopped] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const spell = SPELLS[index];

  const cx = useMotionValue(SPELLS[0].at[0]);
  const cy = useMotionValue(SPELLS[0].at[1]);
  const x = useSpring(cx, LENS_SPRING);
  const y = useSpring(cy, LENS_SPRING);
  const left = useTransform(x, (v) => v - LENS / 2);
  const top = useTransform(y, (v) => v - LENS / 2);
  const lens = useMotionTemplate`translate(${left}cqw, ${top}cqw)`;

  function moveTo([nx, ny]: readonly [number, number]) {
    cx.set(nx);
    cy.set(ny);
    if (reduce) {
      x.jump(nx);
      y.jump(ny);
    }
  }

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
      cx.set(SPELLS[next].at[0]);
      cy.set(SPELLS[next].at[1]);
    }, SHOW_MS);
    return () => clearTimeout(id);
  }, [reduce, held, stopped, step, index, cx, cy]);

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
    <div className={cn("mx-auto w-full max-w-[17.5rem] sm:max-w-[21rem] lg:max-w-[24rem]", className)}>
      <div className="relative">
        {/* The pile the invoice sits on. */}
        <span aria-hidden className="absolute inset-0 rotate-[5deg] rounded-md bg-[#E9E4D8] shadow-xl shadow-indigo-900/25" />
        <span aria-hidden className="absolute inset-0 -rotate-[3.5deg] rounded-md bg-stone-50 shadow-lg shadow-indigo-900/20" />

        <div
          ref={sheet}
          aria-hidden
          className="relative [container-type:inline-size]"
          onPointerEnter={(e) => e.pointerType === "mouse" && setHeld(true)}
          onPointerMove={(e) => e.pointerType === "mouse" && follow(e)}
          onPointerLeave={(e) => {
            if (e.pointerType !== "mouse") return;
            setHeld(false);
            moveTo(spell.at);
          }}
        >
          <div className="relative rounded-md shadow-2xl shadow-indigo-900/40" style={{ height: `${TALL}cqw` }}>
            <Invoice look="page" />
            <span className={cn("absolute inset-0 transition-opacity duration-slow", spell.base === "photo" ? "opacity-100" : "opacity-0")}>
              <Invoice look="photo" />
            </span>
          </div>

          <motion.div
            className="absolute left-0 top-0 cursor-grab touch-none rounded-full active:cursor-grabbing"
            style={{ width: `${LENS}cqw`, height: `${LENS}cqw`, transform: lens }}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse") return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setStopped(true);
            }}
            onPointerMove={(e) => {
              if (e.pointerType !== "mouse" && e.currentTarget.hasPointerCapture(e.pointerId)) follow(e);
            }}
          >
            <span className="absolute inset-0 rounded-full shadow-[0_18px_36px_-10px_rgb(16_23_95/0.55),0_3px_8px_rgb(16_23_95/0.25)]" />
            <Through key={`${spell.id}-rim`} look={spell.after} x={x} y={y} zoom={RIM_ZOOM} />
            <Through
              key={spell.id}
              look={spell.after}
              x={x}
              y={y}
              zoom={ZOOM}
              className="[mask-image:radial-gradient(closest-side,#000_90%,transparent_95%)]"
            />
            {/* The glass: a bright rim, light caught above, colour split at the edge. */}
            <span className="absolute inset-0 rounded-full bg-[radial-gradient(closest-side,transparent_84%,rgb(126_154_255/0.22)_94%,rgb(236_126_101/0.3)_98%,rgb(252_208_144/0.5))]" />
            <span className="absolute inset-0 rounded-full shadow-[inset_0_0_0_0.5cqw_rgb(255_255_255/0.95),inset_0_1.6cqw_2.4cqw_rgb(255_255_255/0.75),inset_0_-2cqw_3.6cqw_rgb(58_79_209/0.18)]" />
            <span className="absolute left-[18%] top-[5.5%] h-[11%] w-[40%] -rotate-[25deg] rounded-[50%] bg-[linear-gradient(180deg,rgb(255_255_255/0.7),rgb(255_255_255/0.05))]" />
          </motion.div>
        </div>

        <div aria-hidden className="pointer-events-none absolute -left-[19%] -top-[24%] w-[43%] -rotate-[19deg]">
          <div className="origin-bottom drop-shadow-[0_10px_10px_rgb(16_23_95/0.35)] motion-safe:animate-wobble-slow">
            <HatArt className="block w-full" />
          </div>
        </div>
      </div>

      <div className="relative -mx-6 mt-8 flex flex-col items-center gap-2 sm:-mx-10">
        <div role="group" aria-label="See the page after a spell" className="glass-night flex max-w-full rounded-full p-1">
          {SPELLS.map((s, i) => {
            const on = i === index;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setStopped(true);
                  setIndex(i);
                  moveTo(s.at);
                }}
                className={cn(
                  "relative flex h-11 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[13px] font-semibold transition-colors duration-200 max-[359px]:px-2 sm:px-4 sm:text-sm",
                  on ? "text-indigo-900" : "text-white hover:text-amber-200"
                )}
              >
                {on && (
                  <motion.span
                    layoutId="spell-pip"
                    className="absolute inset-0 bg-amber-200"
                    style={{ borderRadius: 9999 }}
                    transition={reduce ? { duration: 0 } : SPRING_LAYOUT}
                  />
                )}
                <span className="relative">{s.label}</span>
              </button>
            );
          })}
        </div>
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
