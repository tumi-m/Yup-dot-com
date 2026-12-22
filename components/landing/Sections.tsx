"use client";

import Link from "next/link";
import { LayoutGroup, motion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TOOLS } from "@/lib/tools";
import { Reveal, RESIZE_T, STAGGER_HERO, WordReveal } from "@/components/motion/primitives";
import { Crest, Dusk, Halo, Stars } from "@/components/scene/Landscape";
import { HatArt } from "@/components/scene/HatArt";
import { SpellLens } from "./SpellLens";
import { HeroJourney } from "./HeroJourney";
import type { Tier } from "@/lib/limits";
import { RotatingWord } from "./RotatingWord";

const LINE_1 = "Cast spells on";

const FOLLOW_T = { layout: RESIZE_T } as const;

/**
 * Groups the hero with what comes after it on the page, so when the journey
 * panel resizes, the content below glides with it (transform only) instead of
 * jumping or re-laying out every frame.
 */
export function HeroFlow({ children }: { children: React.ReactNode }) {
  return <LayoutGroup>{children}</LayoutGroup>;
}

/** Content below the hero: follows the journey's resize. */
export function AfterHero({ children }: { children: React.ReactNode }) {
  return (
    <motion.div layout="position" transition={FOLLOW_T}>
      {children}
    </motion.div>
  );
}

export function Hero({ isAuthed, tier = "guest" }: { isAuthed: boolean; tier?: Tier }) {
  return (
    // Slides up under the header, which stays clear until the page scrolls.
    <section data-sky className="on-night relative isolate -mt-[65px] overflow-hidden bg-indigo-900 pt-[65px]">
      <LayoutGroup>
      {/* The sun sits behind the invoice: from the bottom on phones, where the
          journey above it changes height, and from the top beside it on wide screens. */}
      <Dusk className="-z-10 md:max-xl:[--stretch:175px]" stars="h-9 lg:h-24" sun="bottom-[25rem] left-1/2 sm:bottom-[28rem] lg:bottom-auto lg:left-[calc(50%+min(24.5vw,22rem))] lg:top-[25.2rem] [@media(min-width:1024px)_and_(max-height:820px)]:top-[21.4rem] min-[1800px]:top-[28.6rem] min-[1800px]:[--u:72rem]" />
      {/* items-start: the headline stays put while the journey changes height. */}
      <div className="container relative grid grid-cols-1 items-start gap-24 pb-24 pt-14 short:pt-6 sm:gap-20 lg:grid-cols-[1.05fr_1fr] lg:gap-12 lg:pb-28 lg:pt-20 [@media(min-width:1024px)_and_(max-height:820px)]:pt-12">
        <div className="min-w-0 text-center lg:pt-6 lg:text-left">
          {/* Under 390px the size follows the screen, so the first line stays
              one line and the longest rotating word still fits its mask. */}
          <h1 className="text-balance font-display text-[3.25rem] font-bold leading-[1.02] max-[389px]:text-[12.9vw] sm:text-7xl xl:text-[5.25rem] min-[1800px]:text-[6.5rem] short:!text-4xl">
            <WordReveal text={LINE_1} />{" "}
            <span className="sr-only">your PDFs, slides and videos.</span>
            {/* The page's largest text: painted from the first frame and only
                moved, never clipped or faded in. It rises after the words
                above it, so the headline reads in order. */}
            <span aria-hidden className="block">
              <span
                className="block whitespace-nowrap motion-safe:animate-rise-mask"
                style={{ animationDelay: `${LINE_1.split(" ").length * STAGGER_HERO}s` }}
              >
                {/* The same box as the word beside it, so the two share a baseline. */}
                <span className="inline-block pb-[0.12em] align-bottom text-amber-200">your&nbsp;</span>
                <RotatingWord words={["PDFs.", "slides.", "videos."]} className="text-amber-200" />
              </span>
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-md text-balance text-lg text-indigo-100 short:mt-3 lg:mx-0 min-[1800px]:max-w-xl min-[1800px]:text-2xl">
            Edit and convert PDFs and slides. Save videos as MP4 or MP3.
          </p>

          <div className="mt-9 short:mt-5">
            <HeroJourney tier={tier} />
          </div>

          {/* The links under the journey glide with it as it resizes. */}
          <motion.div
            layout="position"
            transition={FOLLOW_T}
            className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm lg:justify-start"
          >
            <Link
              href="/tools"
              className="glass-night group inline-flex min-h-11 items-center gap-1.5 rounded-full px-5 font-semibold text-white transition-colors duration-200 hover:text-amber-200"
            >
              Browse all {TOOLS.length} tools
              <ArrowRight className="h-4 w-4 transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:duration-150" />
            </Link>
            {isAuthed && (
              <Link
                href="/dashboard"
                className="inline-flex min-h-11 items-center rounded-lg font-semibold text-white hover:text-amber-200"
              >
                Open your library
              </Link>
            )}
          </motion.div>
        </div>

        {/* Below the journey on phones, so it follows the resize too. */}
        <motion.div layout="position" transition={FOLLOW_T} className="min-w-0 lg:pt-8">
          <SpellLens />
        </motion.div>
      </div>
      </LayoutGroup>
    </section>
  );
}

/** The page's last word: night has fallen on the same hills. */
export function FinalCta() {
  return (
    <section className="on-night card-stock relative -mb-40 mt-44 bg-indigo-800 pb-48 pt-16 text-center">
      <Crest fill="#202E84" hill="mid" stretch={-420} />
      <Stars />
      <div className="container relative">
        <Reveal>
          <div className="relative mx-auto w-44 sm:w-52">
            <Halo className="left-1/2 top-[46%]" />
            <div className="relative origin-bottom motion-safe:animate-wobble-slow">
              <HatArt shadow />
            </div>
          </div>
          <h2 className="relative mt-24 text-balance font-display text-5xl font-bold leading-[1.02] sm:text-6xl">
            Ready to work some magic?
          </h2>
          <Button asChild size="lg" className="mt-9 h-14 rounded-full px-9 text-lg font-semibold">
            <a
              href="#start"
              onClick={(e) => {
                const start = document.getElementById("start");
                if (!start) return;
                e.preventDefault();
                const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                start.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
                start.querySelector<HTMLElement>("button, input")?.focus({ preventScroll: true });
              }}
            >
              Get started <ArrowRight />
            </a>
          </Button>
        </Reveal>
      </div>
    </section>
  );
}
