"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { PLAN_LIST, formatBillingDate, formatPrice, isPaidPlan, prepaidPrice } from "@/lib/plans";
import { displayPrice, type PriceDisplay } from "@/lib/currency";
import { cardOffer, freeCardIncluded, planOnCards } from "@/lib/billing-ui";
import type { BillingSummary } from "@/lib/billing";
import { startCheckout, useResetOnReturn, type CheckoutRequest } from "@/components/BillingClient";
import { Button } from "@/components/ui/button";
import { AnimatePresence } from "motion/react";
import { InlineError, STAGGER_HERO, staggerDelay, useAmbient } from "@/components/motion/primitives";
import { cn } from "@/lib/utils";
import type { PlanId } from "@/lib/types";
import { pricingReturn, signupHref } from "@/components/auth-redirect";

const loadingKey = (r: CheckoutRequest) => `${r.plan}:${r.mode === "once" ? r.months : "subscription"}`;

export function PricingCards({
  isAuthed,
  currentPlan,
  billing,
  display,
}: {
  isAuthed: boolean;
  currentPlan?: PlanId;
  /** The signed-in customer's subscription and prepaid term, if any. */
  billing?: BillingSummary;
  /** Local-currency strings; rand when absent. Checkout always bills rand. */
  display?: PriceDisplay;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState<string | null>(null);
  /** A failed checkout, shown in the card whose button was pressed. */
  const [error, setError] = useState<{ plan: PlanId; message: string } | null>(null);
  useResetOnReturn(() => setLoading(null));
  // The turning ring on the recommended plan stops while it is offscreen.
  const ring = useAmbient<HTMLDivElement>();
  // On tester access with nothing paid, Free is what comes once all of it
  // has ended: say when.
  const fallsBackOn =
    billing?.source === "tester" && billing.tester && billing.base.plan === "free"
      ? formatBillingDate((billing.tester.then ?? billing.tester).until)
      : null;

  async function choose(plan: PlanId, req?: CheckoutRequest) {
    setError(null);
    const pressed = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // The free plan needs no account at all — send people straight to the tools.
    if (plan === "free") {
      router.push(isAuthed ? "/dashboard" : "/tools");
      return;
    }
    if (!isAuthed) {
      // Back to this page as it is, with a chosen currency (?currency=EUR) kept.
      router.push(signupHref(pricingReturn(window.location.search)));
      return;
    }
    const body = req ?? { plan, mode: "subscription" };
    const key = loadingKey(body);
    setLoading(key);
    const err = await startCheckout(body);
    if (err) {
      setError({ plan, message: err });
      setLoading(null);
      // The button was disabled while loading, which dropped focus; give it back.
      requestAnimationFrame(() => pressed?.isConnected && pressed.focus());
    }
  }

  return (
    <div>
      {/* One column below lg: three columns at tablet width squeeze every
          feature onto two lines. */}
      <div className="mx-auto grid max-w-md items-stretch gap-6 lg:max-w-none lg:grid-cols-3">
        {PLAN_LIST.map((plan, i) => {
          // Tester access is free and ends by itself: it never makes a plan "current" here.
          const isCurrent = planOnCards(currentPlan, billing) === plan.id;
          const offer = isPaidPlan(plan.id) ? cardOffer(plan.id, currentPlan, billing) : null;
          const inPaid = plan.id === "free" && isAuthed ? freeCardIncluded(currentPlan, billing) : null;
          return (
            // Transform only, so the prices paint at once. A page can hold the
            // cards back (--enter-after) until its heading has started rising.
            // The recommended card stands taller: a stretched grid item grows by
            // its negative margins (the card's own would only squeeze it).
            <div key={plan.id} className={cn("motion-safe:animate-rise-soft", plan.highlighted && "lg:-my-3")} style={{ animationDelay: `calc(var(--enter-after, 0s) + ${staggerDelay(i, STAGGER_HERO)}s)` }}>
              <div
                ref={plan.highlighted ? ring : undefined}
                className={cn(
                  "relative flex h-full flex-col rounded-3xl border bg-card p-8 transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:duration-150 motion-reduce:transform-none",
                  plan.highlighted
                    ? "border-transparent shadow-2xl shadow-primary/20 lg:py-11"
                    : "border-border hover:shadow-lg"
                )}
              >
                {plan.highlighted && (
                  <>
                    {/* Gradient border: a painted layer turns behind a 1px mask. */}
                    <span aria-hidden className="pricing-ring" />
                    <span className="absolute -top-3 left-8 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground shadow-md shadow-primary/30">
                      Most popular
                    </span>
                  </>
                )}
                <h2 className="text-xl font-semibold">{plan.name}</h2>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-4xl font-bold">{displayPrice(display, plan.priceMonthly)}</span>
                  <span className="text-muted-foreground">/mo</span>
                </div>
                {/* Reserved in every card so the feature lists line up. */}
                {display && !display.local && (
                  <p className="mt-1 min-h-4 text-xs leading-4 text-muted-foreground">
                    {plan.priceMonthly > 0 ? `Billed as ${formatPrice(plan.priceMonthly)}` : null}
                  </p>
                )}

                <ul className="mt-6 flex-1 space-y-3 text-sm">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>

                {offer?.main === "blocked" ? (
                  // A subscription can't start yet: say what to do instead.
                  <p className="mt-8 flex min-h-11 items-center justify-center rounded-lg bg-muted px-4 py-2 text-center text-sm text-muted-foreground">
                    {offer.text}
                  </p>
                ) : (
                  <Button
                    className="mt-8 h-11 shrink-0"
                    variant={plan.highlighted ? "default" : "outline"}
                    disabled={isCurrent || offer?.main === "included" || !!inPaid || loading !== null}
                    onClick={() => choose(plan.id)}
                  >
                    {loading === `${plan.id}:subscription` && <Loader2 className="animate-spin" />}
                    {isCurrent
                      ? fallsBackOn ? `From ${fallsBackOn}` : "Current plan"
                      : offer?.main === "included" || (offer?.main === "subscribe" && offer.text)
                        ? offer.text
                        : plan.id === "free"
                          ? inPaid ?? "Start free"
                          : `Upgrade to ${plan.name}`}
                  </Button>
                )}
                {/* Kept in every card (empty on Free) so the buttons line up.
                    Where a card is too narrow for one line (phones, and the
                    three columns) the label takes a line and the two options
                    share the next, half each, rather than "1 year" wrapping alone. */}
                <div className="mt-2 grid min-h-11 grid-cols-2 items-center gap-x-1 text-xs text-muted-foreground sm:flex sm:flex-wrap sm:justify-center lg:grid lg:min-h-[3.75rem]">
                  {offer?.payOnce && (
                    <>
                      <span className="col-span-2 whitespace-nowrap text-center">Pay once:</span>
                      {([1, 12] as const).map((months) => {
                        const req: CheckoutRequest = { plan: plan.id as "pro" | "team", mode: "once", months };
                        return (
                          <button
                            key={months}
                            type="button"
                            disabled={loading !== null}
                            onClick={() => choose(plan.id, req)}
                            title={display && !display.local ? `Billed as ${formatPrice(prepaidPrice(req.plan, months))}` : undefined}
                            className="inline-flex min-h-11 flex-wrap items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1 font-medium text-foreground underline-offset-2 transition-colors hover:bg-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:px-2"
                          >
                            {loading === loadingKey(req) && <Loader2 className="h-3 w-3 motion-safe:animate-spin" />}
                            {months === 1 ? "1 month" : "1 year"} {displayPrice(display, prepaidPrice(req.plan, months))}
                            {months === 12 && (
                              <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                2 months free
                              </span>
                            )}
                          </button>
                        );
                      })}
                      {offer.payOnceNote && <span className="col-span-2 w-full text-center">{offer.payOnceNote}</span>}
                    </>
                  )}
                </div>
                <AnimatePresence>
                  {error?.plan === plan.id && <InlineError key="error" message={error.message} className="mt-2" />}
                </AnimatePresence>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-6 text-center text-xs text-muted-foreground">
        Monthly plans renew by card until cancelled.{" "}
        <Link href="/refunds" className="inline-flex min-h-11 items-center rounded font-medium text-foreground underline underline-offset-2 hover:text-primary">
          Refund policy
        </Link>
      </p>
    </div>
  );
}
