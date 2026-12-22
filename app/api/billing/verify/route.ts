import { DUPLICATE_START, confirmCharge, parseMetadata } from "@/lib/billing";
import { supabaseBillingStore } from "@/lib/billing-store";
import { billingContext, json } from "@/lib/billing-route";
import { isOurReference, planForCode, verifyTransaction } from "@/lib/paystack";
import { isPaidPlan, isPrepaidMonths } from "@/lib/plans";

export const dynamic = "force-dynamic";
// Under CLAIM_MS (lib/billing-store.ts): an event is only taken over once this has stopped.
export const maxDuration = 60;

/**
 * Called when the customer returns from checkout. Confirms the payment with
 * Paystack server-side and applies it right away, rather than waiting for
 * the webhook. Applying is idempotent: the webhook and this route share the
 * reference as their key.
 */
export async function GET(request: Request) {
  const ctx = await billingContext();
  if (ctx instanceof Response) return ctx;
  const { account, paystack } = ctx;

  const reference = new URL(request.url).searchParams.get("reference");
  if (!isOurReference(reference)) return json({ error: "Unknown payment." }, 400);

  let tx: Record<string, unknown>;
  try {
    tx = await verifyTransaction(paystack, reference);
  } catch {
    return json({ status: "pending" }, 202);
  }
  if (parseMetadata(tx.metadata).user_id !== account.user.id) {
    // Paid from another account (a shared device, say): the return page
    // must not claim nothing was charged.
    return json({ status: "other-account" }, 404);
  }
  if (tx.status !== "success") {
    // abandoned, failed, ongoing, pending…
    return json({ status: typeof tx.status === "string" ? tx.status : "pending" });
  }

  try {
    const result = await confirmCharge(tx, account.user.id, account.profile.plan, {
      store: supabaseBillingStore(),
      planForCode: (c) => planForCode(c),
      checkoutSecret: paystack.secretKey,
    });
    // A second subscription, paid while the first is live: kept for a refund.
    if (result.status === "ignored" && result.reason === DUPLICATE_START) return json({ status: "second-subscription" }, 409);
    if (result.status === "ignored") {
      // Paystack took the money but it doesn't match a plan we sell.
      console.error("payment not applied", reference, result.reason);
      return json({ status: "not-applied" }, 422);
    }
    // The webhook has the payment and is still recording it.
    if (result.status === "pending") return json({ status: "pending" }, 202);
    return json({ status: "success", plan: result.plan, purchase: purchaseSummary(tx) });
  } catch (err) {
    console.error("apply payment failed", err);
    return json({ status: "pending" }, 202);
  }
}

/**
 * What was bought, for the analytics purchase event on the return page:
 * plan, monthly or prepaid term, and the rand amount charged. Null when the
 * metadata isn't ours.
 */
function purchaseSummary(tx: Record<string, unknown>) {
  const meta = parseMetadata(tx.metadata);
  if (!isPaidPlan(meta.plan)) return null;
  const amount = Number(tx.amount) / 100;
  const base = { plan: meta.plan, amount: Number.isFinite(amount) ? amount : undefined };
  if (meta.mode === "once") {
    const months = Number(meta.months);
    return isPrepaidMonths(months) ? { ...base, mode: "once" as const, months } : null;
  }
  return { ...base, mode: "subscription" as const };
}
