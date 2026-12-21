"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ExternalLink, Loader2, Trash2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ENTER_T, EXIT_T, FADE_EXIT, InlineError, SPRING_LAYOUT, SuccessBadge } from "@/components/motion/primitives";
import { formatPrice, prepaidPrice, type PaidPlanId } from "@/lib/plans";
import { displayPrice, type PriceDisplay } from "@/lib/currency";
import { trackBeginCheckout, trackPurchase, type CheckoutChoice } from "@/lib/analytics";
import { paymentOutcome, paymentPlanName, waitForPayment, type PaymentOutcome } from "@/lib/billing-ui";
import { focusAfterRemove } from "@/components/list-focus";
import { loginHref } from "@/components/auth-redirect";
import { cn } from "@/lib/utils";

export type CheckoutRequest =
  | { plan: PaidPlanId; mode: "subscription" }
  | { plan: PaidPlanId; mode: "once"; months: 1 | 12 };

/**
 * The session ended while the page was open (signed out in another tab, or
 * it ran out), so the server answered "Log in first.", a dead end: log in,
 * then back to this page.
 */
function toLogin(): null {
  window.location.href = loginHref(window.location.pathname + window.location.search);
  return null;
}

/**
 * Back from Paystack, a browser can show this page as it was left (its
 * back-forward cache): the button that sent it there still spinning, and
 * every other one switched off. `reset` clears that when the page returns.
 */
export function useResetOnReturn(reset: () => void) {
  const latest = useRef(reset);
  latest.current = reset;
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) latest.current();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
}

/** Sends the browser to Paystack checkout. Resolves with an error message on failure. */
export async function startCheckout(body: CheckoutRequest): Promise<string | null> {
  trackBeginCheckout(body);
  try {
    const res = await fetch("/api/billing/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status === 401) return toLogin();
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) return data.error || "Checkout failed.";
    window.location.href = data.url;
    return null;
  } catch {
    return "You're offline. Check your connection.";
  }
}

/** Opens Paystack's page for updating the card or cancelling. */
export function ManageBillingButton({ label = "Manage subscription", variant = "outline" }: {
  label?: string;
  variant?: "outline" | "default";
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useResetOnReturn(() => setLoading(false));

  async function open() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/manage", { method: "POST" });
      if (res.status === 401) return void toLogin();
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || "Couldn't open subscription settings.");
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setLoading(false);
    }
  }

  return (
    <div>
      {/* aria-disabled, not disabled: a disabled button drops the focus it has. */}
      <Button variant={variant} onClick={open} aria-disabled={loading || undefined}>
        {loading ? <Loader2 className="motion-safe:animate-spin" /> : <ExternalLink />}
        {label}
      </Button>
      <AnimatePresence>{error && <InlineError key="error" compact message={error} className="mt-2 text-sm" />}</AnimatePresence>
    </div>
  );
}

/** Buy more prepaid time on the current plan. */
export function ExtendButtons({ plan, display }: { plan: PaidPlanId; display?: PriceDisplay }) {
  const [loading, setLoading] = useState<1 | 12 | null>(null);
  const [error, setError] = useState<string | null>(null);
  useResetOnReturn(() => setLoading(null));

  async function extend(months: 1 | 12) {
    if (loading !== null) return;
    setLoading(months);
    setError(null);
    const err = await startCheckout({ plan, mode: "once", months });
    if (err) {
      setError(err);
      setLoading(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {([1, 12] as const).map((m) => (
          <Button
            key={m}
            variant={m === 12 ? "default" : "outline"}
            // A long local price (Rp 1.810.900) wraps on a narrow phone instead of leaving the card.
            className="h-auto min-h-10 max-w-full whitespace-normal py-2"
            aria-disabled={loading !== null || undefined}
            onClick={() => extend(m)}
          >
            {loading === m && <Loader2 className="motion-safe:animate-spin" />}
            Extend {m === 1 ? "1 month" : "1 year"} · {displayPrice(display, prepaidPrice(plan, m))}
          </Button>
        ))}
        <span className="text-xs text-muted-foreground">
          1 year = 2 months free
          {display && !display.local && ` · billed as ${formatPrice(prepaidPrice(plan, 1))} / ${formatPrice(prepaidPrice(plan, 12))}`}
        </span>
      </div>
      <AnimatePresence>{error && <InlineError key="error" compact message={error} className="mt-2 text-sm" />}</AnimatePresence>
    </div>
  );
}

type VerifyState = "checking" | "pending" | Exclude<PaymentOutcome, "retry">;

/** The Billing page's heading. */
export const BILLING_TITLE_ID = "billing-title";

/**
 * Shown on return from Paystack (?ref=…). Confirms the payment server-side,
 * says which plan is in use now, then refreshes the page so it shows there.
 */
export function PaymentReturn({ reference }: { reference: string }) {
  const router = useRouter();
  const [state, setState] = useState<VerifyState>("checking");
  const [planName, setPlanName] = useState<string | null>(null);

  useEffect(() => {
    // Each run checks on its own; cleanup stops only this run's checks.
    let cancelled = false;
    let purchase: (CheckoutChoice & { amount?: number }) | null = null;
    let plan: string | null = null;
    async function verify(): Promise<PaymentOutcome> {
      try {
        const res = await fetch(`/api/billing/verify?reference=${encodeURIComponent(reference)}`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        const outcome = paymentOutcome(res.status, data.status);
        if (outcome === "success") {
          purchase = data.purchase ?? null;
          plan = paymentPlanName(data.plan);
        }
        return outcome;
      } catch {
        return "retry"; // offline: try again
      }
    }
    // Waits while the tab is hidden, then checks as soon as it's back.
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        setTimeout(function wake() {
          if (cancelled || !document.hidden) return resolve();
          document.addEventListener("visibilitychange", wake, { once: true });
        }, ms);
      });
    waitForPayment(verify, { sleep, stopped: () => cancelled, onPending: () => setState("pending") }).then((outcome) => {
      if (!outcome) return;
      if (outcome === "success" && purchase) trackPurchase(reference, purchase, purchase.amount);
      setPlanName(plan);
      setState(outcome);
      if (outcome === "success") router.refresh();
    });
    return () => {
      cancelled = true;
    };
  }, [reference, router]);

  function dismiss() {
    // The notice and its button go: focus the page's heading, not the top of the page.
    document.getElementById(BILLING_TITLE_ID)?.focus({ preventScroll: true });
    router.replace("/settings/billing", { scroll: false });
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={state}
        initial={{ opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={FADE_EXIT}
        transition={ENTER_T}
        role="status"
        className="paper-card relative mt-7 flex items-center gap-4 rounded-2xl p-5"
      >
        {state === "checking" && (
          <>
            <Loader2 className="h-6 w-6 text-primary motion-safe:animate-spin" />
            <p className="font-medium">Confirming payment…</p>
          </>
        )}
        {state === "success" && (
          <>
            <SuccessBadge size={48} className="mx-0" />
            <div>
              <p className="font-display text-xl font-bold">Payment received</p>
              {planName && <p className="text-sm text-muted-foreground">You&apos;re on {planName}.</p>}
            </div>
          </>
        )}
        {state === "pending" && (
          <p className="font-medium">Payment is still processing. This page updates once it clears.</p>
        )}
        {state === "failed" && (
          <p className="font-medium">Payment didn&apos;t go through. You weren&apos;t charged.</p>
        )}
        {state === "other-account" && (
          <p className="font-medium">
            This payment belongs to a different account. Log in with the account you paid from.
          </p>
        )}
        {state === "second-subscription" && (
          <p className="font-medium">
            You already have this subscription, so this second payment wasn&apos;t used and won&apos;t renew.{" "}
            <Link href="/contact" className="underline underline-offset-2 hover:text-primary">
              Contact us
            </Link>{" "}
            for a refund, with reference <span className="break-all font-mono text-sm">{reference}</span>.
          </p>
        )}
        {(state === "not-applied" || state === "unknown") && (
          <p className="font-medium">
            {state === "not-applied"
              ? "We received your payment but couldn't apply it."
              : "We couldn't confirm this payment. If you were charged,"}{" "}
            <Link href="/contact" className="underline underline-offset-2 hover:text-primary">
              {state === "not-applied" ? "Contact us" : "contact us"}
            </Link>{" "}
            with reference <span className="break-all font-mono text-sm">{reference}</span>.
          </p>
        )}
        {state !== "checking" && (
          <button
            onClick={dismiss}
            aria-label="Dismiss"
            className="-my-2 -mr-2 ml-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </motion.div>
    </AnimatePresence>
  );
}

/** Seat colours in turn, so neighbours at the table differ. */
const SEATS = ["bg-indigo-600", "bg-coral-600", "bg-sage-600", "bg-amber-600", "bg-sky-600"];

/** A person at the table: the first letter of their email. */
function Initial({ email, index }: { email: string; index: number }) {
  return (
    <span
      aria-hidden
      className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold uppercase text-white", SEATS[index % SEATS.length])}
    >
      {email.charAt(0)}
    </span>
  );
}

/** Team owner's seat manager. */
export function TeamSeats({
  ownerEmail,
  initialMembers,
  seats,
  ended = false,
}: {
  ownerEmail: string;
  initialMembers: string[];
  seats: number;
  /** The Team plan has ended: emails can be removed, not added. */
  ended?: boolean;
}) {
  const [members, setMembers] = useState(initialMembers);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const used = members.length + 1;
  const full = used >= seats;
  const listRef = useRef<HTMLUListElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  /** After a member is removed: the next member's Remove, or "email" when none is left. */
  const focusAfter = useRef<string | null>(null);

  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    const el =
      target === "email"
        ? emailRef.current
        : listRef.current?.querySelector<HTMLElement>(`[data-member="${CSS.escape(target)}"]`);
    el?.focus({ preventScroll: true });
  }, [members]);

  async function send(method: "POST" | "DELETE", value: string) {
    if (busy) return;
    // Removing a member takes its row and button away: focus moves on to the next one.
    const hadFocus = method === "DELETE" && !!listRef.current?.contains(document.activeElement);
    setBusy(method === "POST" ? "add" : value);
    setError(null);
    try {
      const res = await fetch("/api/billing/team", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value }),
      });
      // Signed out since the page opened: log in, then back here.
      if (res.status === 401) return void toLogin();
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't update seats.");
      const next = (data.members as { email: string }[]).map((m) => m.email);
      if (hadFocus) {
        const target = focusAfterRemove(members, value);
        focusAfter.current = target && next.includes(target) ? target : "email";
      }
      setMembers(next);
      if (method === "POST") setEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="font-display text-3xl font-bold">Team</h2>
        {!ended && (
          <div className="flex items-center gap-3">
            {/* The seats round the table: taken, then free. */}
            <span aria-hidden className="flex gap-1">
              {Array.from({ length: seats }, (_, i) => {
                const who = i === 0 ? ownerEmail : members[i - 1];
                return who ? (
                  <Initial key={i} email={who} index={i} />
                ) : (
                  <span key={i} className="h-8 w-8 rounded-full border-2 border-dashed border-foreground/30" />
                );
              })}
            </span>
            <p className="text-sm font-medium text-muted-foreground" data-testid="seat-usage">
              {used} of {seats} seats
            </p>
          </div>
        )}
      </div>
      <ul ref={listRef} className="paper-card relative mt-5 divide-y divide-border overflow-hidden rounded-2xl">
        {/* Long emails wrap, so Remove stays inside the card on a phone. */}
        <li className="flex min-h-14 items-center gap-3 px-4 py-2.5 text-sm">
          <Initial email={ownerEmail} index={0} />
          <span className="min-w-0 flex-1 break-all font-medium">{ownerEmail}</span>
          <span className="shrink-0 text-muted-foreground">Owner</span>
        </li>
        <AnimatePresence initial={false} mode="popLayout">
          {members.map((m, i) => (
            <motion.li
              key={m}
              layout="position"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: 24, transition: EXIT_T }}
              transition={{ ...ENTER_T, layout: SPRING_LAYOUT }}
              className="flex min-h-14 items-center gap-3 py-2.5 pl-4 pr-2 text-sm"
            >
              <Initial email={m} index={i + 1} />
              <span className="min-w-0 flex-1 break-all font-medium">{m}</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                aria-label={`Remove ${m}`}
                data-member={m}
                // aria-disabled, not disabled: a disabled button drops the focus it has.
                aria-disabled={busy !== null}
                onClick={() => send("DELETE", m)}
              >
                {busy === m ? <Loader2 className="motion-safe:animate-spin" /> : <Trash2 />}
              </Button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {!full && !ended && (
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (email.trim()) send("POST", email.trim());
          }}
        >
          <Input
            ref={emailRef}
            className="h-11 bg-card"
            type="email"
            required
            placeholder="colleague@company.co.za"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              // An answer about the last email isn't about this one.
              setError(null);
            }}
            aria-label="Member email"
            aria-describedby={error ? "team-error" : undefined}
          />
          {/* aria-disabled, not disabled: a disabled button drops the focus it has. */}
          <Button type="submit" className="h-11 px-5" aria-disabled={busy !== null || undefined}>
            {busy === "add" ? <Loader2 className="motion-safe:animate-spin" /> : <UserPlus />}
            Add
          </Button>
        </form>
      )}
      <div id="team-error">
        <AnimatePresence>{error && <InlineError key="error" compact message={error} className="mt-2 text-sm" />}</AnimatePresence>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {ended
          ? "Your Team plan has ended. These emails get Team again if you renew it, so remove any you no longer want."
          : "Ask them to log in with this email."}
      </p>
    </div>
  );
}
