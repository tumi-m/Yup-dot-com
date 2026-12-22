import { cache } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  BILLING_COLUMNS,
  paidPlan,
  resolveAccess,
  summarize,
  type BillingRow,
} from "@/lib/billing";
import { isAdminConfigured, supabaseBillingStore, teamOwnersFor } from "@/lib/billing-store";
import { refreshOverdue } from "@/lib/billing-refresh";
import { fetchSubscription, paystackConfigFromEnv } from "@/lib/paystack";
import { parseTesterAccess, type TesterAccess } from "@/lib/tester-access";
import type { Profile } from "@/lib/types";

const COLUMNS = ["full_name", "created_at", ...BILLING_COLUMNS].join(",");

type Row = BillingRow & { full_name: string | null; created_at: string };

export interface Account {
  user: User;
  profile: Profile;
  /** Raw billing columns of the user's own row. */
  row: BillingRow;
}

// The project hasn't run the tester access migration yet: say so once.
let testerTableMissing = false;

/**
 * The user's tester access, read as the user (RLS lets them read only their
 * own row). Null when there is none, or when it can't be read: no tester
 * time is ever assumed.
 */
async function readTesterAccess(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
): Promise<TesterAccess | null> {
  const { data, error } = await supabase.from("tester_access").select("team_until, pro_until").eq("user_id", userId).maybeSingle();
  if (error) {
    if (!testerTableMissing) {
      testerTableMissing = true;
      console.error("Tester access unavailable. Run supabase/migrations/20261019000000_tester_access.sql.", error.message);
    }
    return null;
  }
  return parseTesterAccess(data);
}

/** The account is there but couldn't be read: not the same as signed out, or as Free. */
export class AccountUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountUnavailableError";
  }
}

/** The row as Paystack has it, when its renewal's webhook seems to have been lost. */
async function current(row: BillingRow): Promise<BillingRow> {
  const paystack = paystackConfigFromEnv();
  if (!paystack || !isAdminConfigured()) return row;
  return refreshOverdue(row, {
    subscription: (code) => fetchSubscription(paystack, code),
    save: (id, patch, seen) => supabaseBillingStore().updateRow(id, patch, { seen }),
  });
}

/**
 * The signed-in user with their profile, creating the profile on first
 * access. `profile.plan` is the plan in force right now: it is resolved from
 * the subscription and prepaid dates, tester access and Team membership on
 * every read, so expiry needs no scheduled job. Null when signed out or when
 * Supabase is not configured. Throws AccountUnavailableError when the
 * database can't be read, so a paying customer is never taken for Free.
 */
export const getAccount = cache(async (): Promise<Account | null> => {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const testerRead = readTesterAccess(supabase, user.id).catch(() => null);
  let { data, error } = await supabase.from("profiles").select(COLUMNS).eq("id", user.id).maybeSingle();
  if (!data && !error) {
    // Normally created by a trigger on sign-up; this covers older accounts.
    // The browser role may only set these two columns: plan, email and
    // billing columns are filled in by the database. The row is read back
    // from the insert itself: repeating the GET above in the same render
    // would return Next's memoized (empty) response.
    ({ data } = await supabase
      .from("profiles")
      .insert({ id: user.id, full_name: (user.user_metadata?.full_name as string) ?? null })
      .select(COLUMNS)
      .maybeSingle());
    if (!data) {
      // Lost a race with a concurrent first request: read it, by a different URL.
      ({ data, error } = await supabase.from("profiles").select(COLUMNS).eq("id", user.id).limit(1).maybeSingle());
    }
  }
  if (error) {
    console.error("Account: couldn't read the profile.", error.message);
    throw new AccountUnavailableError(error.message);
  }
  if (!data) return null;
  const read = data as unknown as Row;
  const row = { ...read, ...(await current(read)), tester: await testerRead };

  const now = new Date();
  const emailVerified = !!user.email_confirmed_at && !!user.email;
  let teamOwners: BillingRow[] = [];
  // A Team seat outlasts tester time, so it is looked up whatever the tester plan.
  if (emailVerified && paidPlan(row, now) !== "team" && isAdminConfigured()) {
    teamOwners = await teamOwnersFor(user.email!)
      .then((owners) => Promise.all(owners.map(current)))
      .catch((err) => {
        console.error("Account: couldn't look up Team seats.", err instanceof Error ? err.message : err);
        return [];
      });
  }
  const access = resolveAccess({ own: row, emailVerified, teamOwners }, now);
  const teamOwnerEmail = access.teamOwnerId
    ? (teamOwners.find((o) => o.id === access.teamOwnerId)?.email ?? null)
    : null;

  const profile: Profile = {
    id: row.id,
    email: row.email ?? user.email ?? "",
    full_name: row.full_name,
    plan: access.plan,
    created_at: row.created_at,
    billing: summarize(row, access, now, teamOwnerEmail),
  };
  return { user, profile, row };
});

/** See getAccount(). */
export async function getProfile(): Promise<Profile | null> {
  return (await getAccount())?.profile ?? null;
}
