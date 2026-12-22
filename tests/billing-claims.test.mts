// A payment is never lost between being claimed and applied. An event used
// to be recorded as processed before the plan was written, so a server that
// stopped there, or lost the database, left a customer who had paid on Free
// for good: every retry was a "duplicate". Runs the real store over an
// in-memory stand-in for the Supabase client, with and without the migration
// that adds pending_since and apply_billing (tests/rls checks the SQL itself).
import { checkoutMetadata, applyCharge, confirmCharge, handlePaystackEvent, ownPlan, type BillingRow, type EventDeps } from "../lib/billing.ts";
import { CLAIM_MS, supabaseBillingStore } from "../lib/billing-store.ts";
import { overdue, refreshOverdue, refreshPatch, resetRefresh } from "../lib/billing-refresh.ts";
import { LOWEST_MONTHLY_PRICE, PLANS, toSubunit } from "../lib/plans.ts";
import { paymentOutcome } from "../lib/billing-ui.ts";

let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== "" ? ` (${JSON.stringify(detail)})` : ""}`);
  if (!ok) failed++;
}
console.error = () => {};
console.info = () => {};

const U = "5b0c8a8e-7d3f-4c55-9d6a-1f0e2a3b4c5d";
const KEY = "sk_test";
const ref = (c: string) => "pw_" + c.repeat(24);
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const realNow = Date.now;
let clock = Date.parse("2026-11-01T08:00:00Z");
Date.now = () => clock;

/** `down` answers like an unreachable database, `hang` never answers (the server is killed). */
function database(migrated: boolean) {
  const T: Record<string, Any[]> = {
    profiles: [{
      id: U, email: "u@x.co", subscription_plan: null, subscription_status: null, current_period_end: null, prepaid_plan: null,
      paid_until: null, paystack_customer_code: null, paystack_subscription_code: null, paystack_email_token: null,
    }],
    billing_events: [], subscription_starts: [], subscription_periods: [], duplicate_subscription_starts: [],
  };
  const pk: Record<string, string> = { billing_events: "id", profiles: "id", duplicate_subscription_starts: "reference" };
  const h = { down: (_t: string, _op: string) => false, hang: (_t: string, _op: string) => false };
  const DOWN = { data: null, error: { message: "TypeError: fetch failed", code: "" } };
  const upsert = (t: string, v: Any) => {
    const key = pk[t] ?? "user_id";
    const old = T[t].find((r) => r[key] === v[key]);
    if (old) Object.assign(old, v);
    else T[t].push({ ...v });
  };
  const from = (t: string) => {
    const key = pk[t] ?? "user_id";
    let op = "select", v: Any, one = false;
    const f: ((r: Any) => boolean)[] = [];
    const q: Any = {
      select() { return q; }, order() { return q; }, limit() { return q; }, maybeSingle() { one = true; return q; },
      insert(x: Any) { op = "insert"; v = x; return q; }, upsert(x: Any) { op = "upsert"; v = x; return q; },
      update(x: Any) { op = "update"; v = x; return q; }, delete() { op = "delete"; return q; },
      eq(c: string, x: Any) { f.push((r) => r[c] === x); return q; }, is(c: string, x: Any) { f.push((r) => (r[c] ?? null) === x); return q; },
      in(c: string, xs: Any[]) { f.push((r) => xs.includes(r[c])); return q; }, gte() { return q; },
      lt(c: string, x: string) { f.push((r) => r[c] != null && r[c] < x); return q; },
      then(ok: Any, no: Any) {
        return (async () => {
          await null;
          if (h.hang(t, op)) return new Promise(() => {});
          if (h.down(t, op)) return DOWN;
          if (!migrated && v && "pending_since" in v) return { data: null, error: { code: "PGRST204", message: "no column" } };
          const m = T[t].filter((r) => f.every((g) => g(r)));
          if (op === "insert") {
            if (T[t].some((r) => r[key] === v[key])) return { data: null, error: { code: "23505" } };
            T[t].push(migrated && t === "billing_events" ? { pending_since: null, ...v } : { ...v });
          }
          if (op === "upsert") upsert(t, v);
          if (op === "update") m.forEach((r) => Object.assign(r, v));
          if (op === "delete") T[t] = T[t].filter((r) => !m.includes(r));
          return { data: one ? (m[0] ? { ...m[0] } : null) : m.map((r) => ({ ...r })), error: null };
        })().then(ok, no);
      },
    };
    return q;
  };
  const rpc = async (fn: string, a: Any) => {
    if (h.hang("rpc", fn)) return new Promise(() => {});
    if (h.down("rpc", fn)) return DOWN;
    if (!migrated) return { data: null, error: { code: "PGRST202", message: "no function" } };
    const r = T.profiles.find((x) => x.id === a.p_user);
    if (a.p_seen && Object.entries(a.p_seen).some(([k, x]) => (r[k] ?? null) !== (x ?? null))) return { data: false, error: null };
    const at = new Date(clock).toISOString();
    if (a.p_period) upsert("subscription_periods", { user_id: a.p_user, reference: a.p_period, updated_at: at });
    if (a.p_set_card) upsert("subscription_starts", { user_id: a.p_user, authorization_hash: a.p_card, updated_at: at });
    Object.assign(r, a.p_patch);
    T.billing_events.forEach((e) => { if (a.p_finish.includes(e.id)) e.pending_since = null; });
    return { data: true, error: null };
  };
  return { T, h, from, rpc, row: () => T.profiles[0] as BillingRow };
}
type Db = ReturnType<typeof database>;

const txs = new Map<string, Any>();
const stopped: string[] = [];
const deps = (d: Db): EventDeps => ({
  store: supabaseBillingStore(d), planForCode: (c) => (c === "PLN_pro" ? "pro" : c === "PLN_team" ? "team" : null),
  checkoutSecret: KEY, now: () => new Date(clock),
  paystack: { transaction: async (r) => txs.get(r), disableSubscription: async (c) => void stopped.push(c), refunds: async () => [] },
});
async function send(d: Db, event: string, data: unknown): Promise<string> {
  const raw = JSON.stringify({ event, data });
  try {
    const r = await handlePaystackEvent(JSON.parse(raw), raw, deps(d));
    return r.status;
  } catch {
    return "500";
  }
}
function charge(reference: string, mode: "once" | "subscription" | "renewal", amount = toSubunit(PLANS.pro.priceMonthly)) {
  const tx = {
    id: 1, status: "success", reference, amount, currency: "ZAR", paid_at: new Date(clock).toISOString(),
    customer: { customer_code: "CUS_1" }, authorization: { authorization_code: "AUTH" },
    ...(mode === "once" ? {} : { plan: "PLN_pro" }),
    metadata: mode === "renewal" ? null
      : checkoutMetadata(reference, mode === "once" ? { user_id: U, plan: "pro", mode, months: 1 } : { user_id: U, plan: "pro", mode }, KEY),
  };
  txs.set(reference, tx);
  return tx;
}
const create = (code: string, next: string) => ({
  subscription_code: code, email_token: "tok", status: "active", next_payment_date: next,
  plan: { plan_code: "PLN_pro" }, customer: { customer_code: "CUS_1" }, authorization: { authorization_code: "AUTH" },
});
const refund = (reference: string) => ({ transaction_reference: reference, amount: 4900, currency: "ZAR", status: "processed" });
const plan = (d: Db) => ownPlan(d.row(), new Date(clock));
const none = () => false;
const start = () => { clock = Date.parse("2026-11-01T08:00:00Z"); stopped.length = 0; };

// ---------- the ordinary path, with and without the migration ----------
for (const migrated of [true, false]) {
  start();
  const d = database(migrated);
  const name = migrated ? "migrated" : "before the migration is run";
  const first = await send(d, "charge.success", charge(ref("a"), "once"));
  const until = d.row().paid_until;
  const again = await send(d, "charge.success", txs.get(ref("a")));
  check(`${name}: a payment is applied once`, first === "applied" && again === "duplicate" && plan(d) === "pro" && d.row().paid_until === until, { first, again });
  check(`${name}: and refreshing the return page later adds nothing`, await (async () => {
    clock += CLAIM_MS * 3;
    const r = await confirmCharge(txs.get(ref("a")), U, "free", deps(d));
    return r.status === "success" && d.row().paid_until === until;
  })());
}
{
  // Recorded by the version before this one, after the migration ran: no pending_since, so applied.
  start();
  const d = database(true);
  d.T.billing_events.push({ id: `charge:${ref("9")}`, type: "charge.success", pending_since: null });
  clock += CLAIM_MS * 10;
  check("an event recorded by the old version stays applied", (await send(d, "charge.success", charge(ref("9"), "once"))) === "duplicate" && plan(d) === "free");
}

// ---------- cut off after the claim ----------
{
  start();
  const d = database(true);
  d.h.down = (t, op) => !(t === "billing_events" && op === "insert");
  const first = await send(d, "charge.success", charge(ref("b"), "once"));
  d.h.down = none;
  const soon = await send(d, "charge.success", txs.get(ref("b")));
  check("database lost after the claim: the first retry waits", first === "500" && soon === "retry" && plan(d) === "free", { first, soon });
  const page = await confirmCharge(txs.get(ref("b")), U, "free", deps(d));
  check("and the return page says pending, not paid", page.status === "pending", page);
  clock += CLAIM_MS + 1000;
  const later = await send(d, "charge.success", txs.get(ref("b")));
  check("a later retry applies the payment, once", later === "applied" && plan(d) === "pro" && (await send(d, "charge.success", txs.get(ref("b")))) === "duplicate", later);
}
{
  start();
  const d = database(true);
  d.h.hang = (t, op) => t === "rpc" && op === "apply_billing";
  await Promise.race([send(d, "charge.success", charge(ref("c"), "subscription")), new Promise((r) => setTimeout(r, 30))]);
  d.h.hang = none;
  clock += CLAIM_MS + 1000;
  const retry = await send(d, "charge.success", txs.get(ref("c")));
  check("server killed while saving a first subscription charge: the retry starts it", retry === "applied" && plan(d) === "pro" &&
    d.T.duplicate_subscription_starts.length === 0, { retry, kept: d.T.duplicate_subscription_starts });
}
{
  // Two retries after the time is up: one takes the event over.
  start();
  const d = database(true);
  d.T.billing_events.push({ id: `charge:${ref("d")}`, type: "charge.success", pending_since: new Date(clock).toISOString() });
  clock += CLAIM_MS + 1000;
  const tx = charge(ref("d"), "once");
  const both = await Promise.all([send(d, "charge.success", tx), send(d, "charge.success", tx)]);
  check("two retries at once: only one takes it over", both.filter((s) => s === "applied").length === 1 &&
    d.row().paid_until === "2026-12-01T08:02:01.000Z", { both, until: d.row().paid_until });
}

// ---------- two payments at once ----------
{
  start();
  const d = database(true);
  const both = [charge(ref("1"), "once"), charge(ref("2"), "once")];
  const first = await Promise.all(both.map((t) => send(d, "charge.success", t)));
  // Paystack sends again what got a 500.
  const again = await Promise.all(both.map((t) => send(d, "charge.success", t)));
  check("two months paid for at the same moment are both added", d.row().paid_until === "2027-01-01T08:00:00.000Z", { first, again, until: d.row().paid_until });
}

// ---------- refunds ----------
for (const migrated of [true, false]) {
  start();
  const d = database(migrated);
  const tx = charge(ref("e"), "subscription");
  d.h.down = (t, op) => t === "duplicate_subscription_starts" && op === "upsert";
  const first = await send(d, "refund.processed", refund(ref("e")));
  d.h.down = none;
  const retry = await send(d, "refund.processed", refund(ref("e")));
  const late = await send(d, "charge.success", tx);
  await send(d, "subscription.create", create("SUB_e", "2026-12-01T08:00:00Z"));
  check(`refunded before its charge, with a failure between (${migrated ? "migrated" : "not migrated"}): its subscription is still stopped`,
    first === "500" && retry === "ignored" && late === "duplicate" && stopped.join() === "SUB_e" && plan(d) === "free", { first, retry, late, stopped });
}
{
  start();
  const d = database(true);
  await send(d, "charge.success", charge(ref("f"), "subscription"));
  await send(d, "subscription.create", create("SUB_f", "2026-12-01T08:00:00Z"));
  clock = Date.parse("2026-12-01T08:05:00Z");
  await send(d, "invoice.update", {
    paid: true, status: "success", customer: { customer_code: "CUS_1" },
    subscription: { subscription_code: "SUB_f", status: "active", next_payment_date: "2027-01-01T08:00:00Z" },
  });
  await send(d, "charge.success", charge("renewal_1", "renewal"));
  await send(d, "charge.success", charge("renewal_twice", "renewal"));
  check("a renewal whose invoice came first is the charge that paid the period; a second one that day isn't",
    d.T.subscription_periods[0].reference === "renewal_1", d.T.subscription_periods);
  check("so refunding the extra charge changes nothing", (await send(d, "refund.processed", refund("renewal_twice"))) === "ignored" && plan(d) === "pro");
  const full = await send(d, "refund.processed", refund("renewal_1"));
  check("and refunding the renewal ends access and stops the subscription", full === "applied" && plan(d) === "free" && stopped.join() === "SUB_f", { full, stopped });
}

// ---------- price changes ----------
{
  start();
  const d = database(true);
  await send(d, "charge.success", charge(ref("7"), "subscription"));
  await send(d, "subscription.create", create("SUB_7", "2026-12-01T08:00:00Z"));
  const price = PLANS.pro.priceMonthly;
  PLANS.pro.priceMonthly = price + 10;
  clock = Date.parse("2026-12-01T08:05:00Z");
  const old = await send(d, "charge.success", charge("renewal_old_price", "renewal", toSubunit(price)));
  check("after a price rise, a renewal at the old price still renews", old === "applied" && d.row().current_period_end! > "2026-12-31", { old, end: d.row().current_period_end });
  check("a new subscription must be at the new price", (await applyCharge(charge(ref("8"), "subscription", toSubunit(price)), deps(d))).status === "ignored");
  PLANS.pro.priceMonthly = price;
  check("a renewal under any price ever sold isn't one", (await send(d, "charge.success", charge("renewal_cheap", "renewal", 100))) === "ignored");
  check("the lowest prices are no higher than today's", (["pro", "team"] as const).every((p) => LOWEST_MONTHLY_PRICE[p] <= PLANS[p].priceMonthly));
}

// ---------- webhooks that never came ----------
{
  const now = new Date("2026-12-05T08:00:00Z");
  const row: BillingRow = {
    id: U, email: "u@x.co", subscription_plan: "pro", subscription_status: "active", current_period_end: "2026-12-01T08:00:00Z", prepaid_plan: null,
    paid_until: null, paystack_customer_code: "CUS_1", paystack_subscription_code: "SUB_1", paystack_email_token: "t",
  };
  const run = async (sub: Any, over: Partial<BillingRow> = {}, at = now) => {
    resetRefresh();
    let calls = 0;
    const saved: Any[] = [];
    const out = await refreshOverdue({ ...row, ...over }, {
      subscription: async () => { calls++; if (sub instanceof Error) throw sub; return sub; }, save: async (_id, p) => void saved.push(p), timeoutMs: 30,
    }, at);
    return { out, calls, saved };
  };
  check("without its renewal's webhook, the customer would be on Free", ownPlan(row, now) === "free");
  const renewed = await run({ status: "active", next_payment_date: "2027-01-01T08:00:00Z" });
  check("Paystack says it renewed: Pro again, and saved", ownPlan(renewed.out, now) === "pro" && renewed.saved.length === 1, renewed);
  const ended = await run({ status: "cancelled" });
  check("Paystack says it ended: they can subscribe again", ended.out.subscription_status === "cancelled" && ownPlan(ended.out, now) === "free");
  check("still being charged: nothing changes", (await run({ status: "active", next_payment_date: "2026-12-01T08:00:00Z" })).saved.length === 0);
  const down = await run(new Error("unreachable"));
  check("Paystack unreachable: the row as it was", down.out.current_period_end === row.current_period_end && down.saved.length === 0);
  resetRefresh();
  const from = performance.now();
  const slow = await refreshOverdue(row, { subscription: () => new Promise(() => {}), save: async () => {}, timeoutMs: 30 }, now);
  check("Paystack never answers: the page doesn't wait on it", slow === row && performance.now() - from < 1000);
  let calls = 0;
  const ask = () => refreshOverdue(row, { subscription: async () => { calls++; return {}; }, save: async () => {} }, now);
  resetRefresh();
  await ask();
  await ask();
  check("asked once in ten minutes, not on every page", calls === 1, calls);
  check("not asked while the period runs, just after it, or without a subscription", (await run({}, { current_period_end: "2026-12-20T00:00:00Z" })).calls === 0 &&
    (await run({}, {}, new Date("2026-12-01T08:30:00Z"))).calls === 0 && !overdue({ ...row, paystack_subscription_code: null }, now) &&
    !overdue({ ...row, subscription_status: "cancelled" }, now));
  check("another subscription's answer is ignored", refreshPatch(row, { subscription_code: "SUB_other", status: "cancelled" }, now) === null);
}

check("the return page asks again when the account can't be read", paymentOutcome(503, undefined) === "retry" && paymentOutcome(500, undefined) === "unknown");

Date.now = realNow;
if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll billing claim checks passed.");
