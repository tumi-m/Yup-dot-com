/**
 * Asks Paystack about a subscription whose period is over but that still
 * looks as if it renews. Normally the renewal's webhook has moved the period
 * on by then. If it never came (a wrong webhook URL, a long outage), someone
 * Paystack charged would drop to Free when the grace period ends, and one
 * that ended would block subscribing again for good. No scheduled job: it
 * happens when the account is next used.
 */
import type { BillingPatch, BillingRow } from "./billing";

/** Time a renewal's own webhook gets first. */
const WAIT_MS = 60 * 60 * 1000;
/** An account isn't asked about more often than this. */
const AGAIN_MS = 10 * 60 * 1000;
/** The most a page waits for the answer. */
const TIMEOUT_MS = 4_000;

export interface RefreshDeps {
  subscription: (code: string) => Promise<Record<string, unknown>>;
  /** Saves the change if the row is still as it was read. */
  save: (userId: string, patch: BillingPatch, seen: BillingRow) => Promise<void>;
  timeoutMs?: number;
}

const asked = new Map<string, number>();

/** Tests: forget who was asked about. */
export function resetRefresh() {
  asked.clear();
}

export function overdue(row: BillingRow, now: Date): boolean {
  if (row.subscription_status !== "active" && row.subscription_status !== "attention") return false;
  if (!row.paystack_subscription_code || !row.current_period_end) return false;
  return new Date(row.current_period_end).getTime() + WAIT_MS < now.getTime();
}

/** What Paystack's answer changes, or null for nothing. */
export function refreshPatch(row: BillingRow, sub: Record<string, unknown>, now: Date): BillingPatch | null {
  if (sub.subscription_code !== undefined && sub.subscription_code !== row.paystack_subscription_code) return null;
  const { status } = sub;
  if (status === "active") {
    // Paid up to its next charge. A date that has passed means that charge is still being tried.
    const next = typeof sub.next_payment_date === "string" ? new Date(sub.next_payment_date).getTime() : NaN;
    return next > now.getTime() ? { subscription_status: "active", current_period_end: new Date(next).toISOString() } : null;
  }
  if (status === "attention" || status === "non-renewing" || status === "cancelled" || status === "complete") {
    return status === row.subscription_status ? null : { subscription_status: status };
  }
  return null;
}

/** The row as Paystack has it now. The same row when it isn't overdue, or Paystack or the database can't say. */
export async function refreshOverdue(row: BillingRow, deps: RefreshDeps, now = new Date()): Promise<BillingRow> {
  if (!overdue(row, now)) return row;
  if (now.getTime() - (asked.get(row.id) ?? -Infinity) < AGAIN_MS) return row;
  if (asked.size > 5000) asked.clear();
  asked.set(row.id, now.getTime());
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("no answer in time")), deps.timeoutMs ?? TIMEOUT_MS);
    });
    const patch = refreshPatch(row, await Promise.race([deps.subscription(row.paystack_subscription_code!), late]), now);
    if (!patch) return row;
    await deps.save(row.id, patch, row);
    console.error(`Billing: account ${row.id} was behind Paystack (its webhook never came); now ${patch.subscription_status}. Check the webhook URL in Paystack.`);
    const { plan: _plan, ...columns } = patch;
    return { ...row, ...columns };
  } catch (err) {
    console.error("Billing: couldn't check an overdue subscription with Paystack", err instanceof Error ? err.message : err);
    return row;
  } finally {
    clearTimeout(timer);
  }
}
