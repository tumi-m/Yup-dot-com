/**
 * What the pricing cards offer a signed-in customer, why a checkout is
 * refused, what the Billing page says about the plan, and how the payment
 * return page reads the verify response. Works from the billing summary,
 * without Node APIs, so the checkout route, the browser and the tests share
 * one set of rules.
 */
import { PLANS, formatBillingDate, type PaidPlanId } from "./plans";
import type { BillingSummary } from "./billing";
import { testerLabel, testerPlanName } from "./tester-access";
import type { PlanId } from "./types";

const RANK: Record<PlanId, number> = { free: 0, pro: 1, team: 2 };

type Billing = BillingSummary | null | undefined;

/** The plan the customer pays for themselves right now (not a Team seat). */
function ownPlanOf(billing: Billing): PlanId {
  let plan: PlanId = "free";
  if (billing?.subscription?.active) plan = billing.subscription.plan;
  const pre = billing?.prepaid;
  if (pre?.active && RANK[pre.plan] > RANK[plan]) plan = pre.plan;
  return plan;
}

/**
 * Why a monthly subscription to `plan` can't start now, or null when it can.
 * A live subscription would be charged beside the new one (a past-due one
 * too, after its access ended), a new plan would cut short a cancelled one
 * that is paid up, and a prepaid term would run out unused beside it, so
 * each has to end first. (Paying once instead carries a prepaid term's time
 * over.)
 */
export function subscribeBlock(plan: PaidPlanId, billing: Billing): string | null {
  const sub = billing?.subscription;
  const next = PLANS[plan].name;
  if (sub?.active || sub?.live) {
    const current = PLANS[sub.plan].name;
    if (sub.renews) {
      if (sub.plan !== plan) {
        return `To switch to ${next}, cancel ${current} under Manage subscription on the Billing page. Subscribe to ${next} once it ends.`;
      }
      return sub.pastDue
        ? `Your ${current} payment failed. Update your card on the Billing page.`
        : `You already subscribe to ${current}.`;
    }
    if (sub.status === "non-renewing" || sub.plan !== plan) {
      const ends = sub.periodEnd ? `ends ${formatBillingDate(sub.periodEnd)}` : "is still running";
      return `Your ${current} plan ${ends}. Subscribe ${sub.plan === plan ? "again" : `to ${next}`} after that.`;
    }
  }
  const pre = billing?.prepaid;
  if (pre?.active) {
    return `Your ${PLANS[pre.plan].name} plan is paid until ${formatBillingDate(pre.paidUntil)}. Subscribe to ${next} after that.`;
  }
  return null;
}

/** Why a prepaid term on `plan` can't be bought now, or null when it can. */
export function payOnceBlock(plan: PaidPlanId, billing: Billing): string | null {
  const own = ownPlanOf(billing);
  return RANK[own] > RANK[plan] ? `Your ${PLANS[own].name} plan already includes ${PLANS[plan].name}.` : null;
}

export interface CardOffer {
  /** The main button: current plan, part of a higher plan, subscribe, or a note instead. */
  main: "current" | "included" | "subscribe" | "blocked";
  /** The button label for "included" (and for "subscribe" when set), the note for "blocked". */
  text: string | null;
  payOnce: boolean;
  /** Shown with the pay-once links. */
  payOnceNote: string | null;
}

/**
 * The plan the pricing cards treat as current. Tester access is free and
 * ends on its own, so it never stands in the way of buying: the cards show
 * the plan without it.
 */
export function planOnCards(current: PlanId | undefined, billing: Billing): PlanId | undefined {
  return billing?.source === "tester" ? billing.base.plan : current;
}

/**
 * The Free card's button label for someone on a paid plan, or null when
 * Free is their plan or nobody is signed in. Free is part of what they
 * have: "Start free" there read as a way to switch down, and only opened
 * the dashboard.
 */
export function freeCardIncluded(current: PlanId | undefined, billing: Billing): string | null {
  const cur = planOnCards(current, billing);
  return cur && cur !== "free" ? `Included in ${PLANS[cur].name}` : null;
}

/** What a paid plan's card offers someone on `current` (undefined when signed out). */
export function cardOffer(plan: PaidPlanId, current: PlanId | undefined, billing: Billing): CardOffer {
  const cur = planOnCards(current, billing) ?? "free";
  if (plan === cur) return { main: "current", text: null, payOnce: false, payOnceNote: null };
  if (RANK[plan] < RANK[cur]) {
    return { main: "included", text: `Included in ${PLANS[cur].name}`, payOnce: false, payOnceNote: null };
  }
  const block = subscribeBlock(plan, billing);
  const pre = billing?.prepaid;
  const tester = billing?.tester?.active ? billing.tester : null;
  const notes = [
    pre?.active && pre.plan !== plan ? `Your ${PLANS[pre.plan].name} time left carries over.` : null,
    renewalNote(plan, billing),
    tester ? "Paid time starts when you pay." : null,
  ].filter(Boolean);
  return {
    main: block ? "blocked" : "subscribe",
    text: block ?? (tester?.plan === plan ? `Subscribe to ${PLANS[plan].name}` : null),
    payOnce: !payOnceBlock(plan, billing),
    payOnceNote: notes.length ? notes.join(" ") : null,
  };
}

/** Paying once for `plan` doesn't stop a subscription to another plan: say it's still charged. */
function renewalNote(plan: PaidPlanId, billing: Billing): string | null {
  const sub = billing?.subscription;
  if (!sub?.live || !sub.renews || sub.plan === plan) return null;
  const name = PLANS[sub.plan].name;
  const when = sub.periodEnd && !sub.pastDue ? ` on ${formatBillingDate(sub.periodEnd)}` : "";
  return `Your ${name} subscription still renews${when}. Cancel it under Manage subscription.`;
}

/**
 * The lines under the plan name on the Billing page. A renewing
 * subscription is listed even when another plan is in use, so the next
 * charge is never hidden, and so is a prepaid term running beside a
 * subscription or a Team seat, so paid time is never hidden either.
 */
export function planStatus(billing: BillingSummary): string[] {
  const tester = billing.tester;
  if (billing.source === "tester" && tester) {
    // What comes when it ends (what is paid for, or Pro tester time after
    // Team), then the paid plan's own lines.
    const { base } = billing;
    const paid = base.source === "team" ? "your Team seat" : base.plan !== "free" ? PLANS[base.plan].name : null;
    const next = paid ?? (tester.then ? `${testerLabel(tester.then)}, then Free` : "Free");
    const lines = [
      `Until ${formatBillingDate(tester.until)}, then ${next}`,
      ...paidStatus({ ...billing, plan: base.plan, source: base.source }),
    ];
    if (paid && tester.then) lines.push(testerLabel(tester.then));
    return lines;
  }
  const lines = paidStatus(billing);
  if (tester?.active) {
    lines.push(testerLabel(tester));
    if (tester.then) lines.push(testerLabel(tester.then));
  } else if (tester && billing.source === null) {
    lines.push(`${testerPlanName(tester.plan)} ended ${formatBillingDate(tester.until)}`);
  }
  return lines;
}

/**
 * Whether the Billing page shows the plan's monthly price: for a monthly
 * subscription, and Free's R0. A prepaid term was paid once (a year is ten
 * months' price), a Team seat and tester time cost nothing, so "R49/mo" beside
 * them was wrong.
 */
export function showsMonthlyPrice(billing: BillingSummary): boolean {
  return billing.source === "subscription" || billing.source === null;
}

/** The plan's name on the Billing page: "Pro", or "Pro (tester)" while tester access gives it. */
export function planTitle(billing: BillingSummary): string {
  return billing.source === "tester" ? testerPlanName(billing.plan as PaidPlanId) : PLANS[billing.plan].name;
}

/** The plan badge in the signed-in header: "Pro", or "Pro (tester)" and "until 17 Nov 2026". */
export function planBadge(plan: PlanId, billing: Billing): { name: string; until: string | null } {
  if (billing?.source === "tester" && billing.tester && plan !== "free") {
    return { name: testerPlanName(plan), until: `until ${formatBillingDate(billing.tester.until)}` };
  }
  return { name: PLANS[plan].name, until: null };
}

function paidStatus(billing: BillingSummary): string[] {
  const { subscription: sub, prepaid } = billing;
  if (billing.source === "subscription" && sub) {
    const label = sub.pastDue ? "Payment due" : sub.renews ? "Renews" : "Ends";
    const lines = sub.periodEnd ? [`${label} ${formatBillingDate(sub.periodEnd)}`] : [];
    if (prepaid?.active) lines.push(`${PLANS[prepaid.plan].name} paid until ${formatBillingDate(prepaid.paidUntil)}`);
    return lines;
  }
  const lines: string[] = [];
  if (billing.source === "prepaid" && prepaid) {
    lines.push(`Paid until ${formatBillingDate(prepaid.paidUntil)}`);
  } else if (billing.source === "team") {
    lines.push(billing.teamOwnerEmail ? `Seat on ${billing.teamOwnerEmail}'s team` : "Team seat");
    if (prepaid?.active) lines.push(`${PLANS[prepaid.plan].name} paid until ${formatBillingDate(prepaid.paidUntil)}`);
  } else if (prepaid && !prepaid.active) {
    lines.push(`${PLANS[prepaid.plan].name} ended ${formatBillingDate(prepaid.paidUntil)}`);
  }
  if (sub?.active && sub.renews && sub.periodEnd) {
    lines.push(`${PLANS[sub.plan].name} subscription ${sub.pastDue ? "payment due" : "renews"} ${formatBillingDate(sub.periodEnd)}`);
  }
  return lines;
}

/** How long a subscription checkout link is handed out again instead of a new one. */
export const CHECKOUT_REUSE_MS = 30 * 60 * 1000;

/**
 * Whether the account's last checkout link answers this request: the same
 * plan and term, made under CHECKOUT_REUSE_MS ago, on Paystack's checkout.
 */
export function reusableCheckout(
  pending: { request: string; url: string; reference: string; created_at: string } | null | undefined,
  request: string,
  now: Date
): boolean {
  if (!pending || pending.request !== request) return false;
  const age = now.getTime() - new Date(pending.created_at).getTime();
  return age >= 0 && age < CHECKOUT_REUSE_MS && /^https:\/\//.test(pending.url) && /^pw_[0-9a-f]{24}$/.test(pending.reference);
}

/**
 * Whether Paystack's status for a kept checkout says it can still be used:
 * not paid on and not declined ("abandoned" until someone pays, "ongoing"
 * while they do). Anything else, an unknown answer too, gets a new link.
 */
export function checkoutStillOpen(status: unknown): boolean {
  return status === "abandoned" || status === "ongoing";
}

export type PaymentOutcome = "success" | "failed" | "other-account" | "not-applied" | "second-subscription" | "retry" | "unknown";

/**
 * Reads a /api/billing/verify response. "failed" (nothing was charged) only
 * when Paystack says so; anything unexpected is "unknown", not "failed".
 */
export function paymentOutcome(httpStatus: number, status: unknown): PaymentOutcome {
  switch (status) {
    case "success":
    case "other-account":
    case "not-applied":
    case "second-subscription":
      return status;
    case "failed":
    case "abandoned":
    case "reversed":
      return "failed";
    case "ongoing":
    case "pending":
    case "processing":
    case "queued":
      return "retry";
  }
  // 503: the account can't be read just now, which says nothing about the payment.
  return httpStatus === 202 || httpStatus === 503 ? "retry" : "unknown";
}

/** The name of the plan a successful verify response says is in use, or null. */
export function paymentPlanName(plan: unknown): string | null {
  return plan === "free" || plan === "pro" || plan === "team" ? PLANS[plan].name : null;
}

/** Fast tries before the return page says the payment is still processing. */
const PENDING_AFTER = 8;

/** The wait before asking again, after `tries` answers of "still processing". */
export function verifyDelay(tries: number): number {
  return tries < PENDING_AFTER ? 2000 : Math.min(60_000, 15_000 * 2 ** (tries - PENDING_AFTER));
}

/**
 * Asks `verify` until the payment has an outcome: every 2 s at first, then
 * less often, up to once a minute, for as long as the page is open. A slow
 * EFT can take minutes. Null when stopped first.
 */
export async function waitForPayment(
  verify: () => Promise<PaymentOutcome>,
  { sleep, stopped, onPending }: { sleep: (ms: number) => Promise<void>; stopped: () => boolean; onPending: () => void }
): Promise<Exclude<PaymentOutcome, "retry"> | null> {
  for (let tries = 1; !stopped(); tries++) {
    const outcome = await verify();
    if (stopped()) break;
    if (outcome !== "retry") return outcome;
    if (tries === PENDING_AFTER) onPending();
    await sleep(verifyDelay(tries));
  }
  return null;
}
