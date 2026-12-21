import { redirect } from "next/navigation";
import { getAccount } from "@/lib/profile";
import { AppNav } from "@/components/AppNav";
import { PricingCards } from "@/components/PricingCards";
import {
  BILLING_TITLE_ID,
  ExtendButtons,
  ManageBillingButton,
  PaymentReturn,
  TeamSeats,
} from "@/components/BillingClient";
import { TesterCodeEntry } from "@/components/TesterAccess";
import { PLANS, TEAM_SEATS, formatBillingDate, formatPrice } from "@/lib/plans";
import { ownPlan } from "@/lib/billing";
import { planStatus, planTitle, showsMonthlyPrice } from "@/lib/billing-ui";
import { isAdminConfigured, listTeamMembers } from "@/lib/billing-store";
import { isOurReference } from "@/lib/paystack";
import { displayPrice } from "@/lib/currency";
import { getPriceDisplay } from "@/lib/local-prices";
import { loginHref } from "@/components/auth-redirect";
import { Check } from "lucide-react";
import { Morning, Stars } from "@/components/scene/Landscape";
import { HatArt } from "@/components/scene/HatArt";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Billing", robots: { index: false, follow: false } };

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string; reference?: string; currency?: string }>;
}) {
  const sp = await searchParams;
  const reference = [sp.ref, sp.reference].find(isOurReference) ?? null;
  const account = await getAccount();
  // Back here after login, still confirming the payment.
  if (!account) redirect(loginHref(reference ? `/settings/billing?ref=${reference}` : "/settings/billing"));
  const { profile, row } = account;
  const { billing } = profile;
  const display = await getPriceDisplay(sp.currency);

  const plan = PLANS[profile.plan];
  const sub = billing.subscription;
  const prepaid = billing.prepaid;
  const ownsTeam = ownPlan(row, new Date()) === "team";
  // Listed after a Team plan ends too, so they can be removed: the emails
  // are kept, and get Team again if the owner renews it.
  const members = isAdminConfigured()
    ? (await listTeamMembers(profile.id).catch(() => [])).map((m) => m.email)
    : [];

  const status = planStatus(billing);
  // Tester access is free: no price, and buying stays possible but tucked away.
  // The question is about when all of it ends (Pro time can follow Team time).
  const tester = billing.source === "tester" && billing.tester ? (billing.tester.then ?? billing.tester) : null;
  const paying = showsMonthlyPrice(billing);
  const night = profile.plan !== "free";
  const cards = <PricingCards isAuthed currentPlan={profile.plan} billing={billing} display={display} />;

  return (
    <div className="min-h-screen">
      <AppNav plan={profile.plan} email={profile.email} billing={profile.billing} />
      <main id="main" className="relative -mt-[65px] pb-20 pt-[65px]">
        <Morning hue="indigo" low className="h-[340px]" />
        <div className="container relative max-w-5xl pt-8 sm:pt-12">
        {/* Focus lands here when the payment notice is dismissed (its button goes with it). */}
        <h1 id={BILLING_TITLE_ID} tabIndex={-1} className="font-display text-5xl font-bold leading-[1.02] outline-none">
          Billing
        </h1>

        {reference && <PaymentReturn key={reference} reference={reference} />}

        {/* A paid plan is a piece of the night sky, as the recommended one is on Pricing. */}
        <section
          className={cn("relative mt-7 rounded-3xl p-6 sm:p-8", night ? "on-night bg-card shadow-2xl shadow-indigo-900/30" : "paper-card")}
          data-testid="current-plan"
        >
          {night && (
            <>
              <div aria-hidden className="absolute inset-0 overflow-hidden rounded-3xl">
                {/* Along the top, right of the plan's name, clear of the small print. */}
                <Stars className="bottom-auto left-[45%] h-24" />
              </div>
              <HatArt className="scenery absolute -top-10 right-6 w-24 rotate-[14deg] drop-shadow-[0_10px_10px_rgb(16_23_95/0.35)] sm:-top-12 sm:right-10 sm:w-28" />
            </>
          )}
          <div className="relative">
          <p className="text-sm font-medium text-muted-foreground">Current plan</p>
          <div className={cn("mt-1 flex flex-wrap justify-between gap-x-8 gap-y-3", night ? "items-end" : "items-center")}>
            {/* min-w-0 and break-words: a Team owner's long email in "Seat on …'s team" wraps inside the card. */}
            <div className="min-w-0">
              <p className="font-display text-5xl font-bold leading-tight">{planTitle(billing)}</p>
              {status.map((line) => (
                <p key={line} className="break-words text-sm text-muted-foreground">
                  {line}
                </p>
              ))}
            </div>
            {paying && (
              <div className="sm:text-right">
                <p className="font-display text-3xl font-bold">
                  {displayPrice(display, plan.priceMonthly)}
                  <span className="ml-0.5 font-sans text-sm font-normal text-muted-foreground">/mo</span>
                </p>
                {!display.local && plan.priceMonthly > 0 && (
                  <p className="text-xs text-muted-foreground">Billed as {formatPrice(plan.priceMonthly)}</p>
                )}
              </div>
            )}
          </div>

          {night && (
            <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {plan.features.map((f) => (
                <li key={f} className="flex items-center gap-2">
                  <Check aria-hidden className="h-4 w-4 shrink-0 text-primary" /> {f}
                </li>
              ))}
            </ul>
          )}

          {sub?.pastDue && sub.live && (
            <div className="mt-5 rounded-xl bg-destructive/10 p-4 text-sm">
              <p className="font-medium text-destructive">
                {sub.active
                  ? `Payment failed. Update your card to keep ${PLANS[sub.plan].name}.`
                  : `Payment failed, so ${PLANS[sub.plan].name} is paused. Update your card to get it back.`}
              </p>
              <div className="mt-3">
                <ManageBillingButton label="Update card" variant="default" />
              </div>
            </div>
          )}

          {sub?.manageable || (billing.base.source === "prepaid" && prepaid) ? (
            <div className="mt-6 space-y-4 border-t border-border pt-6">
              {sub?.manageable && <ManageBillingButton />}
              {billing.base.source === "prepaid" && prepaid && <ExtendButtons plan={prepaid.plan} display={display} />}
            </div>
          ) : null}
          </div>
        </section>

        <TesterCodeEntry />

        {(ownsTeam || members.length > 0) && (
          <section className="mt-10">
            <TeamSeats ownerEmail={profile.email} initialMembers={members} seats={TEAM_SEATS} ended={!ownsTeam} />
          </section>
        )}

        {!sub?.active && !sub?.live && billing.base.source !== "prepaid" &&
          (tester ? (
            <details className="group mt-10 paper-card rounded-2xl" data-testid="tester-plans">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 font-medium [&::-webkit-details-marker]:hidden">
                Keep {PLANS[tester.plan].name} after {formatBillingDate(tester.until)}?
                <span aria-hidden className="text-xl leading-none text-primary transition-transform duration-base ease-in-out group-open:rotate-45 motion-reduce:transition-none">+</span>
              </summary>
              {/* Room above for the Most popular label, which sits over the card's edge. */}
              <div className="px-5 pb-6 pt-8">{cards}</div>
            </details>
          ) : (
            <>
              <h2 className="mt-14 font-display text-3xl font-bold">Upgrade</h2>
              <div className="mt-6">{cards}</div>
            </>
          ))}
        </div>
      </main>
    </div>
  );
}
