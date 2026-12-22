import { handlePaystackEvent, verifyPaystackSignature } from "@/lib/billing";
import { isAdminConfigured, supabaseBillingStore } from "@/lib/billing-store";
import { json } from "@/lib/billing-route";
import { disableSubscription, fetchSubscription, listRefunds, planForCode, verifyTransaction } from "@/lib/paystack";

export const dynamic = "force-dynamic";
// Under CLAIM_MS (lib/billing-store.ts): an event is only taken over once this has stopped.
export const maxDuration = 60;

/**
 * Paystack webhook. Set https://<domain>/api/billing/webhook as the Webhook
 * URL in the Paystack dashboard. Requests are authenticated by an
 * HMAC-SHA512 of the raw body with the secret key. A non-2xx response makes
 * Paystack retry, so failures to record return 500, and an event that can't
 * apply yet (a subscription.create before its first charge, or another event
 * before its subscription.create) 503; anything we deliberately ignore
 * returns 200. A refund.processed takes the refunded time away (applyRefund).
 */
export async function POST(request: Request) {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret || !isAdminConfigured()) return json({ error: "Webhook not configured." }, 503);

  const raw = Buffer.from(await request.arrayBuffer());
  if (!verifyPaystackSignature(raw, request.headers.get("x-paystack-signature"), secret)) {
    return json({ error: "Invalid signature." }, 401);
  }

  let event: { event?: unknown; data?: unknown };
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }

  try {
    const paystack = { secretKey: secret };
    const result = await handlePaystackEvent(event, raw, {
      store: supabaseBillingStore(),
      planForCode: (c) => planForCode(c),
      checkoutSecret: secret,
      // Refunds look the payment up, a second subscription is stopped, and a
      // failed invoice is checked against the subscription as it stands now.
      paystack: {
        transaction: (reference) => verifyTransaction(paystack, reference),
        disableSubscription: (code, token) => disableSubscription(paystack, code, token),
        subscription: (code) => fetchSubscription(paystack, code),
        refunds: (reference) => listRefunds(paystack, reference),
      },
    });
    if (result.status === "retry") {
      console.info("paystack event deferred", event.event, result.reason);
      return json({ error: "Not processed yet." }, 503);
    }
    if (result.status === "ignored") console.info("paystack event ignored", event.event, result.reason);
    return json({ received: true, status: result.status });
  } catch (err) {
    console.error("paystack event failed", event.event, err);
    return json({ error: "Not processed." }, 500);
  }
}
