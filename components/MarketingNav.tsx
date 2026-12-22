"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "motion/react";
import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WizardWordmark } from "@/components/WizardLogo";
import { DUR, EASE_IN, EASE_OUT, SPRING_LAYOUT, STAGGER } from "@/components/motion/tokens";
import { isNavActive } from "@/components/nav-utils";
import { useLoginHref } from "@/components/LoginLink";
import { cn } from "@/lib/utils";
import { QuickFind, QuickFindButton } from "@/components/QuickFind";

export interface NavLink {
  href: string;
  label: string;
}

/**
 * The sticky header shared by the marketing pages and the signed-in area. Its
 * height never changes; scrolling only firms up the background. Below md the
 * links move into an overlay sheet that closes on Escape, outside tap and
 * navigation.
 */
export function NavShell({
  homeHref = "/",
  links,
  actions,
  mobileActions,
  mobileTop,
  night = false,
}: {
  homeHref?: string;
  links: NavLink[];
  /** Right side, md and up. */
  actions: React.ReactNode;
  /** Bottom of the mobile sheet. */
  mobileActions: React.ReactNode;
  /** Top of the mobile sheet, above the links. */
  mobileTop?: React.ReactNode;
  /** The page opens on the night sky, which runs up behind the header. */
  night?: boolean;
}) {
  const pathname = usePathname();
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const sheetId = useId();
  const headerRef = useRef<HTMLElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  /** The night sky (data-sky) still lies under the header. */
  const [overSky, setOverSky] = useState(night);

  useMotionValueEvent(scrollY, "change", (y) => {
    setScrolled(y > 12);
    if (!night) return;
    const sky = document.querySelector("[data-sky]");
    setOverSky(!!sky && sky.getBoundingClientRect().bottom > SKY_ENDS);
  });

  // Close on navigation and on Escape.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      menuButton.current?.focus();
    };
    // Tabbing out of the menu closes it, so focus never sits behind the backdrop.
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Node | null;
      if (t && !headerRef.current?.contains(t) && !sheetRef.current?.contains(t)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open]);

  // The page behind the open sheet stays put. The sheet closes on navigation,
  // and when the window grows past md, where it is hidden, so the lock goes with it.
  useEffect(() => {
    if (!open) return;
    const el = document.documentElement;
    const prev = el.style.overflow;
    el.style.overflow = "hidden";
    const wide = window.matchMedia("(min-width: 768px)");
    const onWide = () => wide.matches && setOpen(false);
    wide.addEventListener("change", onWide);
    return () => {
      el.style.overflow = prev;
      wide.removeEventListener("change", onWide);
    };
  }, [open]);

  const dark = overSky && !open;
  // Night and day never mix: as the page's paper edge passes under the bar,
  // everything on it changes in one step, with nothing half-way and faint.
  const wasDark = useRef(dark);
  useLayoutEffect(() => {
    if (wasDark.current === dark) return;
    wasDark.current = dark;
    const el = headerRef.current;
    if (!el) return;
    el.dataset.swap = "";
    const t = setTimeout(() => delete el.dataset.swap, 60);
    return () => clearTimeout(t);
  }, [dark]);

  return (
    <>
      <header
        ref={headerRef}
        className={cn(
          dark && "on-night",
          "sticky top-0 z-40 w-full border-b transition-[background-color,border-color,box-shadow] duration-200",
          open
            ? "border-border bg-background"
            : scrolled
            ? cn("glass-bar", dark && "glass-bar-night")
            : // At the top only scenery is beneath; blurring it every frame buys nothing.
            "border-transparent"
        )}
      >
        <div className="container flex h-16 items-center justify-between">
          <Link
            href={homeHref}
            className="flex h-11 items-center rounded-lg text-lg transition-transform duration-200 hover:scale-[1.03] motion-reduce:hover:scale-100"
            onClick={() => setOpen(false)}
          >
            <WizardWordmark />
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-1 text-sm md:flex" onMouseLeave={() => setHovered(null)}>
            {links.map((l) => {
              const active = isNavActive(pathname, l.href);
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  onMouseEnter={() => setHovered(l.href)}
                  className={cn(
                    "relative flex h-10 items-center rounded-full px-4 transition-colors pointer-coarse:h-11",
                    active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {hovered === l.href && (
                    <motion.span layoutId="nav-hover" className="absolute inset-0 bg-foreground/[0.08]" style={{ borderRadius: 9999 }} transition={SPRING_LAYOUT} />
                  )}
                  <span className="relative z-[1]">{l.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            <QuickFindButton className="mr-1" />
            {actions}
          </div>

          <div className="flex items-center gap-1 md:hidden">
          <QuickFindButton compact />
          <button
            ref={menuButton}
            type="button"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-accent md:hidden"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls={sheetId}
          >
            {/* The two icons turn past each other in place, so the button is never empty. */}
            <span className="relative block h-5 w-5">
              <AnimatePresence initial={false}>
                <motion.span
                  key={open ? "x" : "menu"}
                  initial={{ rotate: -90, opacity: 0 }}
                  animate={{ rotate: 0, opacity: 1, transition: { duration: DUR.fast, ease: EASE_OUT } }}
                  exit={{ rotate: 90, opacity: 0, transition: { duration: DUR.tap, ease: EASE_IN } }}
                  className="absolute inset-0"
                >
                  {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </motion.span>
              </AnimatePresence>
            </span>
          </button>
          </div>
        </div>
      </header>
      <QuickFind />

      {/* A sibling of the header: its backdrop-filter would trap a fixed child. */}
      <AnimatePresence>
        {open && (
          <motion.div key="sheet" ref={sheetRef} className="fixed inset-x-0 bottom-0 top-16 z-30 md:hidden">
            {/* No blur on phones: it dropped out before the fade finished. */}
            <motion.button
              type="button"
              tabIndex={-1}
              aria-hidden
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: DUR.base, ease: EASE_OUT } }}
              exit={{ opacity: 0, transition: { duration: DUR.fast, ease: EASE_IN } }}
              className="absolute inset-0 h-full w-full cursor-default bg-background/70 sm:bg-background/60 sm:backdrop-blur-sm"
              onClick={() => setOpen(false)}
            />
            {/* The panel is solid before its links appear, and the links are
                gone before it fades, so menu text never sits over page text. */}
            <motion.nav
              id={sheetId}
              aria-label="Menu"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0, transition: { duration: DUR.fast, ease: EASE_OUT } }}
              exit={{ opacity: 0, y: -8, transition: { duration: DUR.fast, ease: EASE_IN, delay: DUR.tap } }}
              // Scrolls on its own when taller than the screen (a landscape phone,
              // 400% zoom): the page behind is locked.
              className="relative max-h-full overflow-y-auto overscroll-contain border-b border-border bg-background shadow-xl shadow-primary/5"
              // Any link closes the sheet, also one to the page already open
              // (no navigation then), including those passed in from outside.
              // That link goes with the sheet, so focus returns to the button.
              onClick={(e) => {
                const a = (e.target as HTMLElement).closest("a");
                if (!a) return;
                setOpen(false);
                const to = new URL(a.href, window.location.href);
                if (to.pathname === window.location.pathname && to.search === window.location.search) menuButton.current?.focus();
              }}
            >
              <div className="container flex flex-col gap-1 py-4">
                {mobileTop}
                {links.map((l, i) => {
                  const active = isNavActive(pathname, l.href);
                  return (
                    <motion.div
                      key={l.href}
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0, transition: { duration: DUR.base, ease: EASE_OUT, delay: LINKS_AFTER + i * STAGGER } }}
                      exit={LINK_EXIT}
                    >
                      <Link
                        href={l.href}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        className={cn(
                          "flex h-11 items-center rounded-lg px-3 font-medium transition-colors duration-200 hover:bg-accent hover:duration-100",
                          active && "bg-accent text-accent-foreground"
                        )}
                      >
                        {l.label}
                      </Link>
                    </motion.div>
                  );
                })}
                <motion.div
                  className="mt-2"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: DUR.base, ease: EASE_OUT, delay: LINKS_AFTER + links.length * STAGGER } }}
                  exit={LINK_EXIT}
                >
                  {mobileActions}
                </motion.div>
              </div>
            </motion.nav>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/** Menu links start once the panel is mostly solid... */
const LINKS_AFTER = DUR.fast / 2;
/** The hills at the foot of the sky are paper: the header turns light as they reach it. */
const SKY_ENDS = 112;
/** ...and leave before it starts to fade. */
const LINK_EXIT = { opacity: 0, transition: { duration: DUR.tap, ease: EASE_IN } };

const LINKS: NavLink[] = [
  { href: "/tools", label: "Tools" },
  { href: "/pricing", label: "Pricing" },
];

export function MarketingNav({ isAuthed, loginHref: login, night }: {
  isAuthed: boolean;
  /** See NavShell. */
  night?: boolean;
  /** Where "Log in" goes: a page that should be returned to after logging in passes loginHref(itself). */
  loginHref?: string;
}) {
  // Back to Pricing or the tool, query and all; elsewhere on to the dashboard.
  const loginHref = useLoginHref(login);
  return (
    <NavShell
      night={night}
      links={LINKS}
      actions={
        isAuthed ? (
          <Button asChild size="sm" className="pointer-coarse:h-11">
            <Link href="/dashboard">Dashboard</Link>
          </Button>
        ) : (
          <>
            <Button asChild variant="ghost" size="sm" className="pointer-coarse:h-11">
              <Link href={loginHref}>Log in</Link>
            </Button>
            <Button asChild size="sm" className="pointer-coarse:h-11">
              <Link href="/tools">Start free</Link>
            </Button>
          </>
        )
      }
      mobileActions={
        isAuthed ? (
          <Button asChild className="h-11 w-full">
            <Link href="/dashboard">Dashboard</Link>
          </Button>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button asChild variant="outline" className="h-11">
              <Link href={loginHref}>Log in</Link>
            </Button>
            <Button asChild className="h-11">
              <Link href="/tools">Start free</Link>
            </Button>
          </div>
        )
      }
    />
  );
}
