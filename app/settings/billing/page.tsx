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
import { Halo, Morning, Stars } from "@/components/scene/Landscape";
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
        <Morning hue="indigo" low stretch={250} className="h-[420px] sm:h-[400px]" />
        <div className="container relative max-w-5xl pt-8 sm:pt-12">
        {/* Focus lands here when the payment notice is dismissed (its button goes with it). */}
        <h1 id={BILLING_TITLE_ID} tabIndex={-1} className="font-display text-5xl font-bold leading-[1.02] outline-none">
          Billing
        </h1>

        {reference && <PaymentReturn key={reference} reference={reference} />}

        {/* A paid plan is a piece of the night sky, as the recommended one is on Pricing. */}
        <section
          className={cn(
            "relative mt-7 rounded-3xl p-6 sm:p-9",
            night ? "on-night bg-card shadow-[inset_1px_1px_0_rgb(255_255_255/0.2),1px_2px_3px_rgb(6_9_52/0.3),16px_24px_38px_-12px_rgb(6_9_52/0.42)]" : "paper-card"
          )}
          data-testid="current-plan"
        >
          {night && (
            <>
              <div aria-hidden className="absolute inset-0 overflow-hidden rounded-3xl">
                <Stars className="bottom-auto left-[46%] right-[22rem] h-28 max-md:hidden" />
                {/* The sun and the hat, as on the front page: what the plan looks like. */}
                <Halo className="max-[359px]:hidden right-[4.9rem] top-[5.1rem] [--u:8.2rem] sm:right-[11rem] sm:top-1/2 sm:[--u:17.5rem]" />
              </div>
              <HatArt shadow className="max-[359px]:hidden scenery absolute right-[2.9rem] top-[3.2rem] w-[4rem] sm:right-[6.7rem] sm:top-1/2 sm:w-[8.6rem] sm:-translate-y-[54%]" />
            </>
          )}
          <div className={cn("relative", night && "sm:min-h-[14.5rem] sm:pr-[21rem]")}>
          <p className="text-sm font-medium text-muted-foreground">Current plan</p>
          {/* Not a wrapping column: that is as wide as its longest word, and a long email pushed the page sideways. */}
          <div className={cn("mt-1 flex gap-x-8 gap-y-3", night ? "flex-col" : "flex-wrap items-center justify-between")}>
            {/* min-w-0 and break-words: a Team owner's long email in "Seat on …'s team" wraps inside the card. */}
            <div className={cn("min-w-0", night && "max-sm:min-[360px]:pr-28")}>
              <p className="font-display text-5xl font-bold leading-tight sm:text-6xl sm:leading-[1.05]">{planTitle(billing)}</p>
            </div>
            {(paying || status.length > 0) && (
              <div className={cn("flex min-w-0 max-w-full flex-wrap items-baseline gap-x-4 gap-y-1",
                // Stretched, not sized to its words, so a long line wraps.
                night ? "max-sm:flex-col max-sm:flex-nowrap max-sm:items-stretch" : "sm:text-right")}>
                {paying && (
                  <p className="font-display text-3xl font-bold">
                    {displayPrice(display, plan.priceMonthly)}
                    <span className="ml-0.5 font-sans text-sm font-normal text-muted-foreground">/mo</span>
                  </p>
                )}
                <div className="min-w-0">
                  {status.map((line) => (
                    <p key={line} className="break-words text-sm text-muted-foreground">
                      {line}
                    </p>
                  ))}
                  {paying && !display.local && plan.priceMonthly > 0 && (
                    <p className="text-xs text-muted-foreground">Billed as {formatPrice(plan.priceMonthly)}</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {night && (
            <ul className="mt-6 grid gap-x-6 gap-y-2.5 text-sm lg:grid-cols-2">
              {plan.features.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> {f}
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
            <div className="mt-7 space-y-4">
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
