/**
 * Billing rules, independent of Next.js, Supabase and the network so they can
 * be tested directly: who is on which plan right now, Paystack webhook
 * signatures, and how each Paystack event changes a customer's billing row.
 *
 * Access is decided at read time from dates stored on the profile, so an
 * expired prepaid term or a lapsed subscription stops granting a plan the
 * moment it ends — no scheduled job is needed. Tester access (free time from
 * a tester code, lib/tester-access.ts) is counted the same way, from its own
 * table, and never changes a billing column.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  CURRENCY,
  LOWEST_MONTHLY_PRICE,
  TEAM_MEMBER_LIMIT,
  PLANS,
  isPaidPlan,
  isPrepaidMonths,
  prepaidPrice,
  toSubunit,
  type PaidPlanId,
  type PrepaidMonths,
} from "./plans";
import { lastTesterTime, testerPlan, testerTimes, type TesterAccess, type TesterTime } from "./tester-access";
import type { PlanId } from "./types";

// ---------------------------------------------------------------------------
// Billing state
// ---------------------------------------------------------------------------

/** Paystack subscription statuses we store. */
export type SubscriptionStatus =
  | "active"
  | "non-renewing"
  | "attention"
  | "cancelled"
  | "complete";

/** The billing columns of `public.profiles`. Only the service role writes them. */
export interface BillingRow {
  id: string;
  email: string | null;
  subscription_plan: PaidPlanId | null;
  subscription_status: SubscriptionStatus | null;
  /** Paystack's next_payment_date: access runs to here. */
  current_period_end: string | null;
  prepaid_plan: PaidPlanId | null;
  paid_until: string | null;
  paystack_customer_code: string | null;
  paystack_subscription_code: string | null;
  paystack_email_token: string | null;
  /**
   * From public.subscription_starts (not a profile column): a hash of the
   * card authorization the latest signed first charge was paid with. Its
   * subscription.create must carry the same one.
   */
  start_authorization?: string | null;
  /**
   * From public.subscription_periods (not a profile column): the reference of
   * the charge that paid the current subscription period. Only a full refund
   * of that charge ends the period (applyRefund).
   */
  period_reference?: string | null;
  /** When that charge was recorded. */
  period_recorded_at?: string | null;
  /** From public.tester_access (not a profile column), when the user has a row there. */
  tester?: TesterAccess | null;
}

export const BILLING_COLUMNS = [
  "id",
  "email",
  "subscription_plan",
  "subscription_status",
  "current_period_end",
  "prepaid_plan",
  "paid_until",
  "paystack_customer_code",
  "paystack_subscription_code",
  "paystack_email_token",
] as const satisfies readonly (keyof BillingRow)[];

export type BillingPatch = Partial<Omit<BillingRow, "id" | "email">> & { plan?: PlanId };

/**
 * A renewal is charged on the period end date, and Paystack's webhook can
 * trail it. Active and past-due subscriptions keep access this long past the
 * end so a renewal in flight never locks anyone out. Cancelled ones end on
 * the date they were paid up to.
 */
export const RENEWAL_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

const RANK: Record<PlanId, number> = { free: 0, pro: 1, team: 2 };
const best = (a: PlanId, b: PlanId): PlanId => (RANK[b] > RANK[a] ? b : a);

const time = (iso: string | null | undefined) => {
  if (!iso) return NaN;
  return new Date(iso).getTime();
};

export function subscriptionActive(row: BillingRow | null, now: Date): boolean {
  if (!row || !isPaidPlan(row.subscription_plan)) return false;
  const end = time(row.current_period_end);
  if (Number.isNaN(end)) return false;
  switch (row.subscription_status) {
    case "active":
    case "attention":
      return end + RENEWAL_GRACE_MS > now.getTime();
    case "non-renewing":
    case "cancelled":
    case "complete":
      return end > now.getTime();
    default:
      return false;
  }
}

export function prepaidActive(row: BillingRow | null, now: Date): boolean {
  if (!row || !isPaidPlan(row.prepaid_plan)) return false;
  return time(row.paid_until) > now.getTime();
}

/** The plan a user pays for themselves: subscription or prepaid term. */
export function paidPlan(row: BillingRow | null, now: Date): PlanId {
  let plan: PlanId = "free";
  if (subscriptionActive(row, now)) plan = best(plan, row!.subscription_plan!);
  if (prepaidActive(row, now)) plan = best(plan, row!.prepaid_plan!);
  return plan;
}

/**
 * The user's own plan, ignoring team membership: what they pay for, or
 * tester access while it runs, whichever is higher (as own_plan() in
 * supabase/schema.sql). A Team tester can give seats, like a Team owner.
 */
export function ownPlan(row: BillingRow | null, now: Date): PlanId {
  return best(paidPlan(row, now), testerPlan(row?.tester, now) ?? "free");
}

export type PlanSource = "subscription" | "prepaid" | "team" | "tester" | null;

export interface Access {
  plan: PlanId;
  source: PlanSource;
  /** Set when the plan comes from someone else's Team. */
  teamOwnerId: string | null;
  /** The plan without tester access: what is left when it ends. */
  base: { plan: PlanId; source: Exclude<PlanSource, "tester"> };
}

/**
 * Effective plan for a user. `teamOwners` are the billing rows of every user
 * who listed this user's email as a Team member; they only count when the
 * email is verified (otherwise anyone could sign up as someone else's
 * address) and while the owner's own Team plan (paid or tester) is active.
 * Tester access counts while it runs, when it is higher than the rest; on a
 * tie the paid plan or seat is shown as the source.
 */
export function resolveAccess(
  input: { own: BillingRow | null; emailVerified: boolean; teamOwners: BillingRow[] },
  now: Date
): Access {
  const base = paidAccess(input, now);
  const tester = testerPlan(input.own?.tester, now);
  if (tester && RANK[tester] > RANK[base.plan]) {
    return { plan: tester, source: "tester", teamOwnerId: null, base };
  }
  return { ...base, base };
}

function paidAccess(
  input: { own: BillingRow | null; emailVerified: boolean; teamOwners: BillingRow[] },
  now: Date
): { plan: PlanId; source: Exclude<PlanSource, "tester">; teamOwnerId: string | null } {
  const { own } = input;
  const sub = subscriptionActive(own, now) ? own!.subscription_plan! : "free";
  const pre = prepaidActive(own, now) ? own!.prepaid_plan! : "free";
  const mine = best(sub, pre);
  if (mine === "team") {
    return { plan: "team", source: RANK[sub] >= RANK[pre] ? "subscription" : "prepaid", teamOwnerId: null };
  }
  if (input.emailVerified) {
    const owner = input.teamOwners.find((o) => o.id !== own?.id && ownPlan(o, now) === "team");
    if (owner) return { plan: "team", source: "team", teamOwnerId: owner.id };
  }
  if (mine === "free") return { plan: "free", source: null, teamOwnerId: null };
  return { plan: mine, source: RANK[sub] >= RANK[pre] ? "subscription" : "prepaid", teamOwnerId: null };
}

/** What the billing page needs to know, serialisable for client components. */
export interface BillingSummary {
  plan: PlanId;
  source: PlanSource;
  subscription: {
    plan: PaidPlanId;
    status: SubscriptionStatus;
    periodEnd: string | null;
    active: boolean;
    /** Paystack may still charge it, even after access ended (see hasLiveSubscription). */
    live: boolean;
    pastDue: boolean;
    renews: boolean;
    manageable: boolean;
  } | null;
  prepaid: { plan: PaidPlanId; paidUntil: string; active: boolean } | null;
  teamOwnerEmail: string | null;
  /**
   * Free time from tester codes. While it runs: the tester time now and
   * any Pro time that follows Team time (`then`). Once it has all ended:
   * the part that ended last, with `active` false.
   */
  tester: (TesterTime & { active: boolean; then: TesterTime | null }) | null;
  /** The plan without tester access: what is left when it ends. */
  base: Access["base"];
}

export function summarize(
  row: BillingRow | null,
  access: Access,
  now: Date,
  teamOwnerEmail: string | null = null
): BillingSummary {
  const subActive = subscriptionActive(row, now);
  const live = hasLiveSubscription(row, now);
  const subscription =
    row && isPaidPlan(row.subscription_plan) && row.subscription_status
      ? {
          plan: row.subscription_plan,
          status: row.subscription_status,
          periodEnd: row.current_period_end,
          active: subActive,
          live,
          pastDue: row.subscription_status === "attention",
          renews: row.subscription_status === "active" || row.subscription_status === "attention",
          manageable: !!row.paystack_subscription_code && (subActive || live),
        }
      : null;
  const prepaid =
    row && isPaidPlan(row.prepaid_plan) && row.paid_until
      ? { plan: row.prepaid_plan, paidUntil: row.paid_until, active: prepaidActive(row, now) }
      : null;
  const [current, then = null] = testerTimes(row?.tester, now);
  const ended = current ? null : lastTesterTime(row?.tester);
  const tester = current
    ? { ...current, active: true, then }
    : ended
      ? { ...ended, active: false, then: null }
      : null;
  return { plan: access.plan, source: access.source, subscription, prepaid, teamOwnerEmail, tester, base: access.base };
}

export const FREE_SUMMARY: BillingSummary = {
  plan: "free",
  source: null,
  subscription: null,
  prepaid: null,
  teamOwnerEmail: null,
  tester: null,
  base: { plan: "free", source: null },
};

/**
 * Whether Paystack may still charge the subscription. A new subscription
 * checkout is refused while it is (Paystack would run two side by side),
 * and it stays manageable. Paystack charges an active or past-due
 * ("attention") subscription again on its next payment date until it is
 * cancelled, so that holds after the grace period too, once its code is
 * known. A non-renewing one is live until its end date.
 */
export function hasLiveSubscription(row: BillingRow | null, now: Date): boolean {
  if (!row?.subscription_status || !isPaidPlan(row.subscription_plan)) return false;
  const st = row.subscription_status;
  if ((st === "active" || st === "attention") && row.paystack_subscription_code) return true;
  return subscriptionActive(row, now) && st !== "cancelled" && st !== "complete";
}

/** Calendar months in UTC, clamping the day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

// ---------------------------------------------------------------------------
// Team seats
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const e = email.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

export type SeatError = "invalid" | "self" | "duplicate" | "full" | "not-team";

/** Validates adding a member to a Team owner's list. */
export function checkNewMember(
  input: { ownerPlan: PlanId; ownerEmail: string | null; members: string[]; email: unknown }
): { ok: true; email: string } | { ok: false; error: SeatError } {
  if (input.ownerPlan !== "team") return { ok: false, error: "not-team" };
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, error: "invalid" };
  if (input.ownerEmail && email === input.ownerEmail.toLowerCase()) return { ok: false, error: "self" };
  if (input.members.includes(email)) return { ok: false, error: "duplicate" };
  if (input.members.length >= TEAM_MEMBER_LIMIT) return { ok: false, error: "full" };
  return { ok: true, email };
}

export const SEAT_ERRORS: Record<SeatError, string> = {
  invalid: "Enter a valid email.",
  self: "You already have a seat.",
  duplicate: "Already on your team.",
  full: "All seats are taken.",
  "not-team": "Seats come with the Team plan.",
};

// ---------------------------------------------------------------------------
// Paystack webhooks
// ---------------------------------------------------------------------------

/**
 * Paystack signs the raw request body with HMAC-SHA512 keyed by the secret
 * key and sends the hex digest in `x-paystack-signature`.
 */
export function signPaystackBody(rawBody: string | Uint8Array, secret: string): string {
  return createHmac("sha512", secret).update(rawBody).digest("hex");
}

export function verifyPaystackSignature(
  rawBody: string | Uint8Array,
  signature: string | null | undefined,
  secret: string | null | undefined
): boolean {
  if (!signature || !secret) return false;
  const expected = Buffer.from(signPaystackBody(rawBody, secret), "hex");
  if (!/^[0-9a-f]+$/i.test(signature.trim())) return false;
  const given = Buffer.from(signature.trim(), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Where billing state lives. Supabase in production, an in-memory fake in tests. */
export interface BillingStore {
  /**
   * Takes an event on. False when it was applied already; "busy" when
   * another request has it and hasn't finished (one that stopped part way
   * loses it after a while). Whoever takes it finishes it (updateRow's
   * `finish`, or finishEvents) or releases it.
   */
  claimEvent(key: string, type: string): Promise<boolean | "busy">;
  /** Marks events as dealt with when nothing on the account changes. */
  finishEvents?(keys: string[]): Promise<void>;
  /** Undoes a claim after a failure so Paystack's retry is processed. */
  releaseEvent(key: string): Promise<void>;
  getRow(userId: string): Promise<BillingRow | null>;
  findUserId(by: { customerCode?: string; subscriptionCode?: string }): Promise<string | null>;
  /**
   * Saves a change and marks the events it comes from as applied, together.
   * Throws, changing nothing, when the row is no longer as `seen` says.
   */
  updateRow(userId: string, patch: BillingPatch, opts?: { finish?: string[]; seen?: BillingRow }): Promise<void>;
  /**
   * Keeps a subscription start whose subscription must not renew: a second
   * one paid while the first was live (for the owner to refund), or one
   * refunded before its subscription was created.
   */
  recordDuplicateStart?(start: DuplicateStart): Promise<void>;
  /**
   * The oldest kept start for this account and plan, kept since `since`,
   * whose subscription isn't stopped yet. Older ones count as closed.
   */
  findDuplicateStart?(userId: string, plan: PaidPlanId, since: Date): Promise<string | null>;
  /** Whether a reference is a kept second start (its refund changes nothing). */
  isDuplicateStart?(reference: string): Promise<boolean>;
  /** Notes the subscription stopped for a kept second start. */
  resolveDuplicateStart?(reference: string, subscriptionCode: string): Promise<void>;
}

/** A second subscription's first charge (see applyCharge). */
export interface DuplicateStart {
  reference: string;
  userId: string;
  plan: PaidPlanId;
  /** Hash of the card it was paid with (cardOf). */
  card: string | null;
  /** In cents. */
  amount: number;
  /** "second": paid beside a live subscription, to refund. "refunded": refunded already. */
  reason?: "second" | "refunded";
}

/** What the webhook asks Paystack itself. */
export interface PaystackActions {
  /** A transaction as Paystack's verify answers it. */
  transaction(reference: string): Promise<Json>;
  /** Stops a subscription renewing. Stopping one that's stopped already succeeds. */
  disableSubscription(code: string, emailToken: string): Promise<void>;
  /** A subscription as Paystack has it now (status, next_payment_date). */
  subscription?(code: string): Promise<Json>;
  /** The refunds made on a transaction so far. */
  refunds?(reference: string): Promise<Json[]>;
}

export interface EventDeps {
  store: BillingStore;
  /** Maps a Paystack plan code (PLN_…) to our plan. */
  planForCode: (code: string | null | undefined) => PaidPlanId | null;
  /** The Paystack secret key: checks the signature checkout puts on its metadata. */
  checkoutSecret: string;
  /** Refunds look the payment up, and second subscriptions are stopped. Without it they wait (503). */
  paystack?: PaystackActions;
  now?: () => Date;
}

export type EventResult =
  | { status: "applied"; userId: string; key: string }
  | { status: "duplicate"; key: string }
  | { status: "ignored"; reason: string }
  /** Not yet: answer non-2xx so Paystack delivers it again later. */
  | { status: "retry"; reason: string };

/** Paystack returns metadata as an object, or as the string it was sent as. */
export function parseMetadata(meta: unknown): Record<string, unknown> {
  if (typeof meta === "string") {
    try {
      const v = JSON.parse(meta);
      return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return meta && typeof meta === "object" ? (meta as Record<string, unknown>) : {};
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function planCodeOf(tx: Json): string | null {
  if (typeof tx.plan === "string" && tx.plan) return tx.plan;
  if (tx.plan && typeof tx.plan.plan_code === "string") return tx.plan.plan_code;
  if (tx.plan_object && typeof tx.plan_object.plan_code === "string") return tx.plan_object.plan_code;
  return null;
}

const iso = (d: Date) => d.toISOString();
const later = (a: string | null, b: string | null) =>
  !a ? b : !b ? a : time(a) >= time(b) ? a : b;

/** Metadata we attach at checkout. */
export interface CheckoutMetadata {
  user_id: string;
  plan: PaidPlanId;
  mode: "subscription" | "once";
  months?: PrepaidMonths;
}

/*
 * A Paystack-signed charge only says Paystack took a payment. Whoever starts
 * a payment chooses its email and metadata, and Paystack keeps one customer
 * per email, so neither says the payment came from our checkout or is for
 * the account it names. Checkout signs what it sold (who, which plan, which
 * term) together with the payment's reference, under a key derived from the
 * Paystack secret, and only a charge carrying that signature starts or
 * changes a plan. Any other charge can only renew a subscription the
 * customer's row already holds.
 */
const checkoutKey = (secret: string) => createHmac("sha256", secret).update("pdf-wizard/checkout/v1").digest();

function signCheckout(reference: string, meta: CheckoutMetadata, secret: string): string {
  const fields = [reference, meta.user_id, meta.mode, meta.plan, meta.mode === "once" ? String(meta.months) : ""];
  return createHmac("sha256", checkoutKey(secret)).update(fields.join("|")).digest("hex");
}

/** The metadata checkout sends to Paystack, with its signature. */
export function checkoutMetadata(reference: string, meta: CheckoutMetadata, secret: string) {
  return { ...meta, sig: signCheckout(reference, meta, secret) };
}

/** What our checkout sold for this reference, or null when the charge didn't come from it. */
function signedCheckout(reference: string, meta: Record<string, unknown>, secret: string): CheckoutMetadata | null {
  if (!secret || typeof meta.sig !== "string" || !/^[0-9a-f]{64}$/.test(meta.sig)) return null;
  if (typeof meta.user_id !== "string" || !UUID_RE.test(meta.user_id) || !isPaidPlan(meta.plan)) return null;
  let sold: CheckoutMetadata;
  if (meta.mode === "once") {
    const months = Number(meta.months);
    if (!isPrepaidMonths(months)) return null;
    sold = { user_id: meta.user_id, plan: meta.plan, mode: "once", months };
  } else if (meta.mode === "subscription") {
    sold = { user_id: meta.user_id, plan: meta.plan, mode: "subscription" };
  } else {
    return null;
  }
  const expected = Buffer.from(signCheckout(reference, sold, secret), "hex");
  return timingSafeEqual(Buffer.from(meta.sig, "hex"), expected) ? sold : null;
}

/**
 * Applies a successful charge — from the `charge.success` webhook or from
 * verifying the reference on return from checkout. Both paths share the
 * idempotency key `charge:<reference>`, so a payment is applied once however
 * many times it is reported.
 */
export async function applyCharge(tx: Json, deps: EventDeps): Promise<EventResult> {
  const now = deps.now?.() ?? new Date();
  if (!tx || tx.status !== "success") return { status: "ignored", reason: "not successful" };
  if (typeof tx.reference !== "string" || !tx.reference) return { status: "ignored", reason: "no reference" };
  if (tx.currency && tx.currency !== CURRENCY) return { status: "ignored", reason: "currency" };

  const meta = parseMetadata(tx.metadata);
  const sold = signedCheckout(tx.reference, meta, deps.checkoutSecret);
  const customerCode: string | null = tx.customer?.customer_code ?? null;
  const amount = Number(tx.amount);

  let kind: { mode: "once"; plan: PaidPlanId; months: PrepaidMonths } | { mode: "subscription"; plan: PaidPlanId };
  if (sold?.mode === "once") {
    const months = sold.months!;
    if (amount !== toSubunit(prepaidPrice(sold.plan, months))) return { status: "ignored", reason: "amount mismatch" };
    kind = { mode: "once", plan: sold.plan, months };
  } else if (meta.mode === "once") {
    // A once-off payment our checkout didn't start: there's nothing it could renew.
    return { status: "ignored", reason: "not our checkout" };
  } else {
    const plan = deps.planForCode(planCodeOf(tx));
    if (!plan) return { status: "ignored", reason: "no known plan" };
    if (sold && sold.plan !== plan) return { status: "ignored", reason: "plan mismatch" };
    // A renewal is charged at the price its subscription started on, which
    // may be lower than today's.
    if (!(amount >= toSubunit(sold ? PLANS[plan].priceMonthly : LOWEST_MONTHLY_PRICE[plan]))) {
      console.error(`Billing: a paid ${plan} charge wasn't applied: ${tx.reference} is for ${amount} cents, under the price.`);
      return { status: "ignored", reason: "amount mismatch" };
    }
    kind = { mode: "subscription", plan };
  }

  // Our checkout names the account. Anything else is a renewal, found by the
  // customer it charged, whatever its metadata says.
  const userId = sold?.user_id ?? (customerCode ? await deps.store.findUserId({ customerCode }) : null);
  if (!userId) return { status: "ignored", reason: "unknown customer" };

  const key = `charge:${tx.reference}`;
  const claim = await deps.store.claimEvent(key, "charge.success");
  if (claim === "busy") return { status: "retry", reason: BUSY };
  if (!claim) return { status: "duplicate", key };
  let startKey: string | null = null;
  let startClaimed = false;
  try {
    const row = await deps.store.getRow(userId);
    if (!row) throw new Error(`No profile for ${userId}`);
    // A second subscription checkout (another tab, say) paid while the
    // first is live: checkout refuses one now, so this was started before
    // the first was paid. Applying it would leave two subscriptions charging
    // every month. It is kept for the owner to refund, and its subscription
    // is stopped when its subscription.create comes. The event stays claimed.
    // Two first charges at the same moment both read a row with nothing
    // live: only one may start, the other is a second start. Keyed by the
    // state they saw, so a later start (after this one ends) gets its own key.
    startKey = sold?.mode === "subscription"
      ? `start:${userId}:${row.subscription_status ?? "none"}:${row.current_period_end ?? "none"}:${row.paystack_subscription_code ?? "none"}`
      : null;
    // Only a claim this call made is given up if it fails below: the
    // other charge's claim is what keeps this one from starting beside it.
    if (sold?.mode === "subscription" && !hasLiveSubscription(row, now)) {
      const start = await deps.store.claimEvent(startKey!, "subscription.start");
      if (start === "busy") {
        // Whether this one is the second depends on how the other ends.
        await deps.store.releaseEvent(key);
        return { status: "retry", reason: BUSY };
      }
      startClaimed = start;
    }
    if (sold?.mode === "subscription" && !startClaimed) {
      await deps.store.recordDuplicateStart?.({ reference: tx.reference, userId, plan: kind.plan, card: cardOf(tx), amount, reason: "second" });
      console.error(
        `Billing: a second ${kind.plan} subscription was paid while one is live (account ${userId}). ` +
          `Its charge ${tx.reference} wasn't applied: refund it in Paystack. Its subscription is stopped when Paystack creates it.`
      );
      await deps.store.finishEvents?.([key]);
      return { status: "ignored", reason: DUPLICATE_START };
    }
    // A renewal is for the subscription the row already holds, on its plan.
    // It only moves the period on: someone paying with this customer's email
    // for another plan changes nothing here. A row still waiting for its
    // subscription.create also renews from a charge paid with its first
    // charge's card, so a create that came without that card never ends
    // access that is still being paid for.
    const card = cardOf(tx);
    const renews = !!row.paystack_subscription_code || (waitingForCode(row) && card !== null && card === row.start_authorization);
    if (!sold && (row.subscription_plan !== kind.plan || !renews)) {
      await deps.store.releaseEvent(key);
      return { status: "ignored", reason: "no subscription to renew" };
    }
    const patch: BillingPatch = { plan: kind.plan };
    if (sold && customerCode && customerCode !== row.paystack_customer_code) {
      // Paystack keeps one customer per email. One that another account holds
      // (an email given up and signed up with again) stays with that account.
      const holder = await deps.store.findUserId({ customerCode });
      if (!holder || holder === userId) patch.paystack_customer_code = customerCode;
    }

    if (kind.mode === "once") {
      // The new term starts after the time left on the current one. On a
      // different plan that time is converted at the price ratio, so a
      // change of plan never loses paid time.
      let base = now;
      if (prepaidActive(row, now)) {
        const left = time(row.paid_until) - now.getTime();
        const rate = PLANS[row.prepaid_plan!].priceMonthly / PLANS[kind.plan].priceMonthly;
        base = new Date(now.getTime() + Math.floor(left * rate));
      }
      patch.prepaid_plan = kind.plan;
      patch.paid_until = iso(addMonths(base, kind.months));
    } else {
      const paidAt = tx.paid_at ? new Date(tx.paid_at) : now;
      const end = iso(addMonths(Number.isNaN(paidAt.getTime()) ? now : paidAt, 1));
      const firstCharge = sold !== null;
      if (firstCharge) {
        patch.subscription_plan = kind.plan;
        // Only a subscription.create paid with this card takes up the code.
        patch.start_authorization = card;
      }
      // A new subscription renews a month after its first charge, whatever
      // an older, ended one ran to.
      patch.current_period_end = firstCharge ? end : later(row.current_period_end, end);
      // The charge that paid this period: a first charge, or a renewal that
      // moves the period on by more than a week, or was paid more than a
      // week after the charge recorded (its invoice.update can come first,
      // and has then moved the period already). A second charge the same
      // month (charged twice) leaves the one that paid it.
      const week = 7 * 24 * 60 * 60 * 1000;
      const moved = time(patch.current_period_end) - time(row.current_period_end);
      const since = paidAt.getTime() - time(row.period_recorded_at);
      if (firstCharge || Number.isNaN(moved) || moved > week || since > week) patch.period_reference = tx.reference;
      const st = row.subscription_status;
      if (firstCharge || st === null || st === "active" || st === "attention") {
        patch.subscription_status = "active";
      }
      // A new subscription after one that ended: its code comes with its
      // subscription.create. The old code must not be managed meanwhile, or
      // make an early event for the new one look stale.
      if (firstCharge && st !== null && st !== "active" && st !== "attention" && row.paystack_subscription_code) {
        patch.paystack_subscription_code = null;
        patch.paystack_email_token = null;
      }
    }
    await deps.store.updateRow(userId, patch, { finish: startClaimed ? [key, startKey!] : [key], seen: row });
    return { status: "applied", userId, key };
  } catch (err) {
    await deps.store.releaseEvent(key);
    if (startKey && startClaimed) await deps.store.releaseEvent(startKey);
    throw err;
  }
}

/** How long a kept start waits for its subscription.create: Paystack retries a webhook for about 72 hours. */
export const KEPT_START_WINDOW_MS = 72 * 60 * 60 * 1000;

/** Another request is applying the same event: ask again. */
const BUSY = "being applied by another request";

/** applyCharge's reason for a second subscription's first charge, kept for a refund. */
export const DUPLICATE_START = "second subscription: kept for a refund";

/**
 * The return from checkout: applies the charge unless the webhook already
 * has, and says which plan is in use now (`before` is the plan in use
 * before, which counts a Team seat). On a duplicate, the other path holds
 * the charge and may still be writing it: until the row grants the plan
 * bought, the answer is "pending", so the page asks again rather than
 * showing the old plan.
 */
export async function confirmCharge(
  tx: Json,
  userId: string,
  before: PlanId,
  deps: EventDeps
): Promise<{ status: "success"; plan: PlanId } | { status: "pending" } | { status: "ignored"; reason: string }> {
  const result = await applyCharge(tx, deps);
  if (result.status === "ignored") return result;
  if (result.status === "retry") return { status: "pending" };
  // The webhook kept it as a second subscription's start: not "Payment received".
  if (result.status === "duplicate" && typeof tx.reference === "string" && (await deps.store.isDuplicateStart?.(tx.reference))) {
    return { status: "ignored", reason: DUPLICATE_START };
  }
  const now = deps.now?.() ?? new Date();
  const own = ownPlan(await deps.store.getRow(userId), now);
  if (result.status === "duplicate") {
    // applyCharge checked the metadata and plan before its claim.
    const meta = parseMetadata(tx.metadata);
    const once = meta.mode === "once";
    const bought = (once ? meta.plan : deps.planForCode(planCodeOf(tx))) as PaidPlanId;
    // Once the term it paid for is over, the row no longer shows it.
    const paidAt = time(tx.paid_at);
    const over = addMonths(Number.isNaN(paidAt) ? now : new Date(paidAt), once ? Number(meta.months) : 1).getTime() <= now.getTime();
    if (RANK[own] < RANK[bought] && !over) return { status: "pending" };
  }
  return { status: "success", plan: best(before, own) };
}

const sha256 = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");

/**
 * The card authorization a charge or subscription was paid with, hashed: the
 * code itself can charge the card again with the secret key, so it isn't kept.
 */
function cardOf(tx: Json): string | null {
  const code = tx?.authorization?.authorization_code;
  return typeof code === "string" && code ? sha256(code) : null;
}

/**
 * Applies one verified webhook delivery. Paystack retries until it gets a
 * 200, and may deliver an event more than once, so every event is recorded
 * under a key and a repeat is a no-op.
 */
export async function handlePaystackEvent(
  event: { event?: unknown; data?: unknown },
  rawBody: string | Uint8Array,
  deps: EventDeps
): Promise<EventResult> {
  const type = typeof event?.event === "string" ? event.event : "";
  const data = (event?.data && typeof event.data === "object" ? event.data : {}) as Json;

  if (type === "charge.success") return applyCharge(data, deps);
  if (type === "refund.processed") return applyRefund(data, deps);

  const handlers: Record<string, () => Promise<{
    code: string | null;
    userId: string | null;
    plan?: PaidPlanId | null;
    patch: (row: BillingRow) => BillingPatch | null;
  }>> = {
    "subscription.create": async () => {
      const code: string | null = data.subscription_code ?? null;
      const plan = deps.planForCode(data.plan?.plan_code);
      const userId = await findCustomer(deps.store, data.customer, code);
      return {
        code,
        userId,
        plan,
        patch: (row) => {
          if (!plan || !code) return null;
          // A retried create can come after a later event for the same
          // subscription (a cancel, say): what that stored is newer.
          const known = row.paystack_subscription_code === code;
          return {
            plan,
            subscription_plan: plan,
            subscription_status: (known && row.subscription_status) || (statusOf(data.status) ?? "active"),
            paystack_subscription_code: code,
            paystack_email_token: data.email_token ?? row.paystack_email_token,
            paystack_customer_code: row.paystack_customer_code ?? data.customer?.customer_code ?? null,
            current_period_end: known
              ? later(row.current_period_end, data.next_payment_date ?? null)
              : (data.next_payment_date ?? row.current_period_end),
          };
        },
      };
    },
    "subscription.not_renew": async () => subscriptionChange(data, deps.store, () => ({ subscription_status: "non-renewing" })),
    "subscription.disable": async () =>
      subscriptionChange(data, deps.store, () => ({
        subscription_status: statusOf(data.status) === "complete" ? "complete" : "cancelled",
      })),
    "invoice.payment_failed": async () => {
      const failing = await stillFailing(data.subscription, deps);
      return subscriptionChange(data.subscription ?? {}, deps.store, () => (failing ? { subscription_status: "attention" } : null), data.customer);
    },
    "invoice.update": async () => {
      const unpaid = !(data.paid === true || data.status === "success") && data.subscription?.status === "attention";
      const failing = unpaid && (await stillFailing(data.subscription, deps));
      return subscriptionChange(data.subscription ?? {}, deps.store, (row) => {
        const sub = data.subscription ?? {};
        if (data.paid === true || data.status === "success") {
          return {
            subscription_status: row.subscription_status === "attention" ? "active" : row.subscription_status,
            current_period_end: later(row.current_period_end, sub.next_payment_date ?? null),
          };
        }
        if (failing) return { subscription_status: "attention" };
        return null;
      }, data.customer);
    },
  };

  const handler = handlers[type];
  if (!handler) return { status: "ignored", reason: `unhandled ${type || "event"}` };

  const { code, userId, plan, patch } = await handler();
  if (!code) return { status: "ignored", reason: "no subscription code" };
  const create = type === "subscription.create";
  if (create && !plan) return { status: "ignored", reason: "no known plan" };
  // A create can come before the first charge that records its customer.
  if (!userId) return create ? { status: "retry", reason: "no first charge yet" } : { status: "ignored", reason: "unknown customer" };

  const key = `${type}:${sha256(rawBody)}`;
  const claim = await deps.store.claimEvent(key, type);
  if (claim === "busy") return { status: "retry", reason: BUSY };
  if (!claim) return { status: "duplicate", key };
  try {
    const row = await deps.store.getRow(userId);
    if (!row) throw new Error(`No profile for ${userId}`);
    const known = row.paystack_subscription_code;
    if (known !== code) {
      const card = create ? cardOf(data) : null;
      const now = deps.now?.() ?? new Date();
      // A kept start's subscription (a second one paid beside this account's,
      // or one refunded before it was created): stopped, so it never renews.
      // Matched by this account's customer and the plan, whatever the card:
      // the only harm in stopping one on this customer is to whoever pays it.
      if (create && plan && !(waitingForCode(row) && plan === row.subscription_plan && card !== null && card === row.start_authorization)) {
        // Only starts kept within Paystack's retry window: one whose create
        // never came must not stop a subscription started months later.
        const kept = await deps.store.findDuplicateStart?.(userId, plan, new Date(now.getTime() - KEPT_START_WINDOW_MS));
        if (kept) return await stopSecondSubscription(data, code, kept, key, deps);
      }
      const refused = unboundSubscription(create, row, plan ?? null, card, now);
      if (refused) {
        await deps.store.releaseEvent(key);
        return refused;
      }
    }
    const p = patch(row);
    if (!p) {
      await deps.store.releaseEvent(key);
      return { status: "ignored", reason: "nothing to change" };
    }
    await deps.store.updateRow(userId, p, { finish: [key], seen: row });
    return { status: "applied", userId, key };
  } catch (err) {
    await deps.store.releaseEvent(key);
    throw err;
  }
}

/** Stops a second start's subscription in Paystack, and notes it. */
async function stopSecondSubscription(data: Json, code: string, reference: string, key: string, deps: EventDeps): Promise<EventResult> {
  const token = typeof data.email_token === "string" ? data.email_token : null;
  if (!deps.paystack || !token) {
    await deps.store.releaseEvent(key);
    return { status: "retry", reason: "second subscription: can't stop it yet" };
  }
  try {
    await deps.paystack.disableSubscription(code, token);
    await deps.store.resolveDuplicateStart?.(reference, code);
    await deps.store.finishEvents?.([key]);
  } catch (err) {
    await deps.store.releaseEvent(key);
    throw err;
  }
  console.error(`Billing: stopped subscription ${code} (kept start ${reference}) so it never renews. See duplicate_subscription_starts for whether it still needs a refund.`);
  return { status: "ignored", reason: "second subscription: stopped" };
}

/**
 * A refund Paystack made (refund.processed). The refund policy gives money
 * back for a first payment unused, a charge made twice or after cancelling,
 * or a paid feature that failed; whatever the reason, refunded time isn't
 * kept. A full refund of a term paid once takes that term off (converted at
 * the price ratio when the time was carried onto another plan, never before
 * now). A full refund of the charge that paid the current subscription
 * period ends it now, and stops the subscription in Paystack so it isn't
 * charged again. A refund of an earlier charge, of a second start that was
 * never applied, or a partial one changes no access. Applied once per
 * payment (`refund:<reference>`).
 */
export async function applyRefund(data: Json, deps: EventDeps): Promise<EventResult> {
  const now = deps.now?.() ?? new Date();
  const reference = typeof data.transaction_reference === "string" ? data.transaction_reference : null;
  if (!reference) return { status: "ignored", reason: "no reference" };
  if (data.status && data.status !== "processed") return { status: "ignored", reason: "refund not processed" };
  if (data.currency && data.currency !== CURRENCY) return { status: "ignored", reason: "currency" };
  if (!deps.paystack) return { status: "retry", reason: "can't look the payment up" };

  // The refund names only the payment: Paystack says what it was.
  const tx = await deps.paystack.transaction(reference);
  const paid = Number(tx.amount);
  // Several partial refunds can add up to the whole payment. Paystack's
  // refund list isn't filtered by transaction (only pages and dates), so it
  // may hold every customer's latest refunds: only those naming this payment
  // (by reference, or by the verified transaction's id) count. None matching
  // (say, on a page not fetched): this refund alone.
  let refunded = Number(data.amount) || 0;
  if (deps.paystack.refunds) {
    try {
      const all = await deps.paystack.refunds(reference);
      const txId = typeof tx.id === "number" || typeof tx.id === "string" ? String(tx.id) : null;
      const total = (Array.isArray(all) ? all : [])
        .filter((r) => r?.transaction_reference === reference || (txId !== null && r?.transaction != null && String(r.transaction) === txId))
        .filter((r) => r.status === "processed")
        .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
      refunded = Math.max(refunded, total);
    } catch (err) {
      console.error("paystack refunds lookup failed; going by this refund alone", reference, err instanceof Error ? err.message : err);
    }
  }
  if (!(paid > 0) || !(refunded >= paid)) {
    console.info("paystack refund: partial, access unchanged", reference, refunded, paid);
    return { status: "ignored", reason: "partial refund: access unchanged" };
  }
  const meta = parseMetadata(tx.metadata);
  const sold = signedCheckout(reference, meta, deps.checkoutSecret);
  const customerCode: string | null = tx.customer?.customer_code ?? null;
  const userId = sold?.user_id ?? (customerCode ? await deps.store.findUserId({ customerCode }) : null);
  if (!userId) return { status: "ignored", reason: "unknown customer" };
  if (await deps.store.isDuplicateStart?.(reference)) return { status: "ignored", reason: "second subscription refunded: access unchanged" };

  const key = `refund:${reference}`;
  const claim = await deps.store.claimEvent(key, "refund.processed");
  if (claim === "busy") return { status: "retry", reason: BUSY };
  if (!claim) return { status: "duplicate", key };
  const chargeKey = `charge:${reference}`;
  let chargeClaimed = false;
  try {
    // Refunded before its charge was applied (that webhook still on its
    // way): taking the charge's key means it never will be.
    const charge = await deps.store.claimEvent(chargeKey, "charge.success");
    if (charge === "busy") {
      await deps.store.releaseEvent(key);
      return { status: "retry", reason: BUSY };
    }
    chargeClaimed = charge;
    if (chargeClaimed) {
      // A subscription's first charge: its subscription, created later, is stopped.
      if (sold?.mode === "subscription") {
        await deps.store.recordDuplicateStart?.({ reference, userId, plan: sold.plan, card: cardOf(tx), amount: paid, reason: "refunded" });
        // The create finds the account by its customer, as the charge would have recorded it.
        if (customerCode && !(await deps.store.findUserId({ customerCode }))) {
          await deps.store.updateRow(userId, { paystack_customer_code: customerCode });
        }
      }
      await deps.store.finishEvents?.([key, chargeKey]);
      return { status: "ignored", reason: "refunded before it was applied: it won't be" };
    }
    const row = await deps.store.getRow(userId);
    if (!row) throw new Error(`No profile for ${userId}`);
    let patch: BillingPatch | null = null;
    let stop: { code: string; token: string } | null = null;
    if (sold?.mode === "once") {
      if (isPaidPlan(row.prepaid_plan) && row.paid_until) {
        const until = time(row.paid_until);
        const term = until - addMonths(new Date(until), -sold.months!).getTime();
        const rate = PLANS[sold.plan].priceMonthly / PLANS[row.prepaid_plan].priceMonthly;
        patch = { paid_until: iso(new Date(Math.max(now.getTime(), until - Math.floor(term * rate)))) };
      }
    } else if (meta.mode !== "once") {
      const plan = sold?.plan ?? deps.planForCode(planCodeOf(tx));
      // Only the charge recorded as paying the current period (applyCharge)
      // ends it: a renewal doesn't say which subscription it came from, so a
      // second charge the same month, or any other, changes no access.
      const current = !!plan && plan === row.subscription_plan && !!row.period_reference && row.period_reference === reference;
      if (current) {
        patch = { current_period_end: iso(now), subscription_status: "cancelled" };
        // One that won't renew (cancelled already) isn't charged again: nothing to stop.
        const renews = row.subscription_status === "active" || row.subscription_status === "attention";
        if (renews && row.paystack_subscription_code && row.paystack_email_token) {
          stop = { code: row.paystack_subscription_code, token: row.paystack_email_token };
        } else if (renews && !row.paystack_subscription_code && sold) {
          // Its subscription isn't created yet: stop it when it is.
          await deps.store.recordDuplicateStart?.({ reference, userId, plan: sold.plan, card: cardOf(tx), amount: paid, reason: "refunded" });
        }
      }
    }
    if (!patch) {
      console.info("paystack refund: not the charge paying for what the account has now, access unchanged; change it by hand if you mean to", reference);
      await deps.store.finishEvents?.([key]);
      return { status: "ignored", reason: "refund of another charge: access unchanged" };
    }
    if (stop) await deps.paystack.disableSubscription(stop.code, stop.token);
    await deps.store.updateRow(userId, patch, { finish: [key], seen: row });
    return { status: "applied", userId, key };
  } catch (err) {
    await deps.store.releaseEvent(key);
    // Kept, it would make the retry take the charge for one applied before.
    if (chargeClaimed) await deps.store.releaseEvent(chargeKey);
    throw err;
  }
}

/**
 * Whether a subscription a failed invoice names is still past due. Paystack
 * retries a webhook for days, so a failure can arrive after the renewal went
 * through (the card was updated), and would tell a paying customer their
 * payment failed. So Paystack is asked how the subscription stands now; when
 * it can't be asked, or doesn't say, the failure counts, as a real one must.
 */
async function stillFailing(sub: Json | undefined, deps: EventDeps): Promise<boolean> {
  const code = typeof sub?.subscription_code === "string" ? sub.subscription_code : null;
  if (!code || !deps.paystack?.subscription) return true;
  try {
    const now = await deps.paystack.subscription(code);
    const status = statusOf(now?.status);
    return status === null || status === "attention";
  } catch (err) {
    console.error("paystack subscription lookup failed; counting the failure", code, err instanceof Error ? err.message : err);
    return true;
  }
}

function statusOf(s: unknown): SubscriptionStatus | null {
  return s === "active" || s === "non-renewing" || s === "attention" || s === "cancelled" || s === "complete"
    ? s
    : null;
}

/**
 * Whether an event for a subscription code the row doesn't hold may change
 * it: null when it may, else why not. Paystack keeps one customer per email,
 * so anyone paying with this customer's email gets events that look like
 * theirs. Only the subscription our checkout started is taken up: the row's
 * signed first charge set its plan and left it waiting for a code, and only
 * a create for that plan, paid with the same card, brings the code. The plan
 * and customer alone don't say whose it is: anyone can start one on this
 * customer, before or after our checkout, and Paystack keeps sending a create
 * answered 503. Events for an older, replaced subscription don't touch the
 * current one.
 */
function unboundSubscription(
  create: boolean,
  row: BillingRow,
  plan: PaidPlanId | null,
  card: string | null,
  now: Date
): EventResult | null {
  const waiting = waitingForCode(row);
  if (!create) {
    // A cancel or invoice carries no plan to check, and may be for an older
    // or someone else's subscription. While a create is awaited it is sent
    // again: it applies once the create has stored its code, or is ignored
    // as stale if the code turns out to be another.
    if (waiting) return { status: "retry", reason: "waiting for its subscription.create" };
    return { status: "ignored", reason: row.paystack_subscription_code ? "stale subscription" : "no subscription waiting" };
  }
  if (waiting && plan === row.subscription_plan) {
    if (card !== null && card === row.start_authorization) return null;
    // Paystack's create carries the card it charges (data.authorization). A
    // distinct reason, so the account's own create, if it ever came without
    // it, can be found in the logs and its code stored by hand. Sent again:
    // it may be a second checkout's, whose charge is still on its way.
    return { status: "retry", reason: "not paid with its first charge's card" };
  }
  // While this account has a subscription, any other create on its customer
  // may be a second checkout's (any card) whose first charge hasn't come
  // yet: it is sent again, and stopped once that charge is kept. One that
  // never turns out to be is dropped by Paystack after its retries.
  if (waiting || hasLiveSubscription(row, now)) return { status: "retry", reason: "not this account's subscription, unless a second start's charge is still coming" };
  // No first charge here is waiting for a code: it may still be on its way.
  return { status: "retry", reason: "no first charge waiting for it" };
}

/** A signed first charge set the row's plan and it has no subscription code yet. */
function waitingForCode(row: BillingRow): boolean {
  return !row.paystack_subscription_code && isPaidPlan(row.subscription_plan) &&
    (row.subscription_status === "active" || row.subscription_status === "attention");
}

/** By subscription code, then customer code. Never by email: anyone can pay with someone's email. */
async function findCustomer(store: BillingStore, customer: Json | undefined, subscriptionCode: string | null) {
  if (subscriptionCode) {
    const id = await store.findUserId({ subscriptionCode });
    if (id) return id;
  }
  return customer?.customer_code ? store.findUserId({ customerCode: customer.customer_code }) : null;
}

async function subscriptionChange(
  sub: Json,
  store: BillingStore,
  patch: (row: BillingRow) => BillingPatch | null,
  customer?: Json
) {
  const code: string | null = sub.subscription_code ?? null;
  const userId = code ? await findCustomer(store, customer ?? sub.customer, code) : null;
  return { code, userId, patch };
}
