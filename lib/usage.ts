/**
 * Usage counters: daily / monthly / per-minute allowances for AI answers,
 * edits, media downloads and link imports.
 *
 * Production: one row per (subject, bucket, window, period) in Supabase,
 * incremented atomically by public.consume_usage() (supabase/schema.sql),
 * which only the service role may call. Counts survive cold starts and are
 * shared by every server instance.
 *
 * Without a service-role key (local dev, tests), or if the database call
 * fails, counts fall back to this process's memory: per instance, but never
 * a hard failure.
 *
 * Subjects: "u:<user id>" for accounts, "ip:<salted SHA-256>" for guests.
 * Raw IP addresses are never stored.
 */
import "server-only";
import { createHash } from "node:crypto";
import { LIMITS, type Tier } from "./limits";

export type UsageWindow = "minute" | "day" | "month";

export interface UsageStore {
  /** Counts one use; returns uses left in the period, or -1 when the limit is reached (nothing counted). */
  consume(subject: string, bucket: string, limit: number, window: UsageWindow): Promise<number>;
  /** Gives back one use in the current period. */
  refund(subject: string, bucket: string, window: UsageWindow): Promise<void>;
  /** Uses so far in the current period. */
  count(subject: string, bucket: string, window: UsageWindow): Promise<number>;
}

/* ------------------------------------------------------------------ */
/* Periods                                                             */
/* ------------------------------------------------------------------ */

/** Start of the current UTC period (matches date_trunc(window, now() at time zone 'utc')). */
export function periodStart(window: UsageWindow, now = Date.now()): number {
  const d = new Date(now);
  if (window === "minute") return Math.floor(now / 60_000) * 60_000;
  if (window === "day") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

/* ------------------------------------------------------------------ */
/* In-memory store                                                     */
/* ------------------------------------------------------------------ */

export function memoryUsageStore(clock: () => number = Date.now): UsageStore {
  const counts = new Map<string, number>();
  let lastPrune = 0;
  const id = (s: string, b: string, w: UsageWindow) => `${w}|${periodStart(w, clock())}|${s}|${b}`;
  const prune = () => {
    const now = clock();
    if (now - lastPrune < 60_000) return;
    lastPrune = now;
    for (const k of counts.keys()) {
      const [w, start] = k.split("|");
      if (Number(start) !== periodStart(w as UsageWindow, now)) counts.delete(k);
    }
  };
  return {
    async consume(subject, bucket, limit, window) {
      prune();
      const k = id(subject, bucket, window);
      const used = counts.get(k) ?? 0;
      if (used >= limit) return -1;
      counts.set(k, used + 1);
      return limit - used - 1;
    },
    async refund(subject, bucket, window) {
      const k = id(subject, bucket, window);
      const used = counts.get(k) ?? 0;
      if (used > 1) counts.set(k, used - 1);
      else counts.delete(k);
    },
    async count(subject, bucket, window) {
      return counts.get(id(subject, bucket, window)) ?? 0;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Supabase store                                                      */
/* ------------------------------------------------------------------ */

/** The part of a supabase-js client this module uses. */
export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
}

/** Postgres int max: an "unlimited" allowance still has to fit the column. */
const MAX_LIMIT = 2_147_483_647;

export function supabaseUsageStore(client: RpcClient): UsageStore {
  const call = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message ?? "database error"}`);
    return Number(data);
  };
  return {
    async consume(subject, bucket, limit, window) {
      const n = await call("consume_usage", {
        p_key: subject,
        p_bucket: bucket,
        p_limit: Math.max(0, Math.min(MAX_LIMIT, Math.floor(limit))),
        p_window: window,
      });
      if (!Number.isFinite(n)) throw new Error("consume_usage: bad result");
      return n;
    },
    async refund(subject, bucket, window) {
      await call("refund_usage", { p_key: subject, p_bucket: bucket, p_window: window });
    },
    async count(subject, bucket, window) {
      const n = await call("usage_count", { p_key: subject, p_bucket: bucket, p_window: window });
      return Number.isFinite(n) ? n : 0;
    },
  };
}

/** The longest a request waits for one count. */
const STORE_TIMEOUT_MS = 3_000;
/** How long a database that didn't answer in time is left alone. */
const STORE_REST_MS = 15_000;

/**
 * Uses `primary`, and the memory store whenever a call to it fails or takes
 * too long. One request counts several times over, so after a timeout the
 * rest go straight to memory for a while instead of each waiting again. (A
 * count that timed out may still land: the most that costs is one use.)
 */
export function withFallback(
  primary: UsageStore,
  fallback: UsageStore,
  { timeoutMs = STORE_TIMEOUT_MS, restMs = STORE_REST_MS, clock = Date.now }: { timeoutMs?: number; restMs?: number; clock?: () => number } = {}
): UsageStore {
  let warned = false;
  let restUntil = 0;
  const inTime = <T>(work: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        restUntil = clock() + restMs;
        reject(new Error(`no answer in ${timeoutMs} ms`));
      }, timeoutMs);
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  };
  const guard = async <T>(run: (s: UsageStore) => Promise<T>): Promise<T> => {
    if (clock() < restUntil) return run(fallback);
    try {
      const result = await inTime(run(primary));
      // Back again: the next outage is worth a line in the log too.
      warned = false;
      return result;
    } catch (err) {
      if (!warned) {
        warned = true;
        console.error(
          "Usage counters unavailable, counting in memory. If this keeps up, check that supabase/migrations/20261005000000_usage_counters.sql has run.",
          err instanceof Error ? err.message : err
        );
      }
      return run(fallback);
    }
  };
  return {
    consume: (s, b, l, w) => guard((st) => st.consume(s, b, l, w)),
    refund: (s, b, w) => guard((st) => st.refund(s, b, w)),
    count: (s, b, w) => guard((st) => st.count(s, b, w)),
  };
}

const memory = memoryUsageStore();
let store: UsageStore | null = null;

function createDefaultStore(): UsageStore {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return memory;
  try {
    // Lazily, so the service key never reaches a client bundle.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createClient } = require("@supabase/supabase-js");
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    return withFallback(supabaseUsageStore(admin), memory);
  } catch (err) {
    console.error("Usage counters: Supabase client unavailable.", err instanceof Error ? err.message : err);
    return memory;
  }
}

export function usageStore(): UsageStore {
  return (store ??= createDefaultStore());
}

/** Tests: replace the store (null restores the default). */
export function setUsageStore(next: UsageStore | null) {
  store = next;
}

/* ------------------------------------------------------------------ */
/* Subjects                                                            */
/* ------------------------------------------------------------------ */

/** The address every request counts as when none can be trusted. */
export const UNKNOWN_IP = "unknown";

/**
 * TRUSTED_PROXY_HOPS: how many proxies in front of the app (outside Vercel)
 * each append the address they saw to X-Forwarded-For. 0 when unset or not a
 * small whole number.
 */
export function trustedProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.TRUSTED_PROXY_HOPS?.trim() ?? "";
  if (!/^\d{1,2}$/.test(raw)) return 0;
  return Math.min(Number(raw), 20);
}

let warnedNoProxy = false;

/**
 * The client's address, taken only from a hop the deployment trusts. Never
 * the leftmost X-Forwarded-For entry: proxies append to that header, so its
 * first entry is whatever the client sent, and trusting it would let anyone
 * pick a new address for every request and never reach a per-address limit.
 *
 * - On Vercel (VERCEL is set), the edge writes x-real-ip from the connection
 *   it accepted and replaces any copy a client sent.
 * - Elsewhere, with TRUSTED_PROXY_HOPS=N, the client is the Nth entry from
 *   the right of X-Forwarded-For: each of the N proxies appended the address
 *   it saw, and anything further left came from the client.
 * - With neither, no header is trusted. `next start` and `next dev` pass a
 *   client's X-Forwarded-For on untouched (they fill it in from the socket
 *   only when it is missing), so every request counts as one address. Limits
 *   per account still apply to signed-in people.
 */
export function clientIp(request: Request, env: NodeJS.ProcessEnv = process.env): string {
  const headers = request.headers;
  if (env.VERCEL) {
    const vercel = headers.get("x-vercel-forwarded-for")?.split(",").pop()?.trim();
    return headers.get("x-real-ip")?.trim() || vercel || UNKNOWN_IP;
  }
  const hops = trustedProxyHops(env);
  if (hops === 0) {
    if (!warnedNoProxy && env.NODE_ENV === "production") {
      warnedNoProxy = true;
      console.warn(
        "Usage limits: not on Vercel and TRUSTED_PROXY_HOPS is not set, so guests' addresses can't be trusted and all of them share one allowance. Set it to the number of proxies in front of the app."
      );
    }
    return UNKNOWN_IP;
  }
  const chain = (headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return chain[Math.max(0, chain.length - hops)] || UNKNOWN_IP;
}

function ipSalt(env: NodeJS.ProcessEnv = process.env): string {
  if (env.USAGE_HASH_SALT) return env.USAGE_HASH_SALT;
  // A secret the deployment already has, so the hash can't be reversed by
  // hashing every IPv4 address with a public constant.
  const secret = env.SUPABASE_SERVICE_ROLE_KEY || env.MEDIA_SIGNING_SECRET || "";
  return createHash("sha256").update(`pdf-wizard/usage-ip/v1|${secret}`).digest("hex");
}

/**
 * IPv6 clients usually own a whole /64, so count the prefix, not the address.
 * IPv4 (including IPv4-mapped IPv6) is used as is.
 */
export function normalizeIp(ip: string): string {
  let s = ip.trim().toLowerCase();
  if (s.startsWith("[")) s = s.slice(1, s.indexOf("]") > 0 ? s.indexOf("]") : undefined);
  const zone = s.indexOf("%");
  if (zone >= 0) s = s.slice(0, zone);
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped) return mapped[1];
  if (!s.includes(":") || /^\d+\.\d+\.\d+\.\d+:\d+$/.test(s)) return s.replace(/:\d+$/, "");
  const [head, tail = ""] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = s.includes("::") && tail ? tail.split(":") : [];
  const groups = s.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return s;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

export function hashIp(ip: string, salt = ipSalt()): string {
  return createHash("sha256").update(`${salt}|${normalizeIp(ip)}`).digest("hex");
}

/** Who a request counts against: the account, or the guest's hashed IP (see clientIp). */
export function usageSubject(request: Request, user: { id: string } | null, salt?: string, env: NodeJS.ProcessEnv = process.env): string {
  return user ? `u:${user.id}` : `ip:${hashIp(clientIp(request, env), salt)}`;
}

/* ------------------------------------------------------------------ */
/* AI answers                                                          */
/* ------------------------------------------------------------------ */

export interface AiPolicy {
  /** Answers per UTC day; 0 means none (a guest must sign in). */
  day: number;
  /** Answers per UTC month, or null for no monthly cap. */
  month: number | null;
  /** Requests per minute. */
  burst: number;
  /** Answers per day across the whole site. */
  global: number;
  /** Unanswered questions a day that are given back; past that they cost an answer. */
  unanswered: number;
}

const AI_MONTH_DEFAULT: Record<Tier, number | null> = { guest: null, free: null, pro: 600, team: null };

function envInt(env: NodeJS.ProcessEnv, name: string): number | undefined {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
}

/**
 * AI allowances. Every number can be overridden: AI_LIMIT_<TIER>_DAY,
 * AI_LIMIT_<TIER>_MONTH (0 = no monthly cap), AI_LIMIT_<TIER>_UNANSWERED
 * (defaults to the day allowance), AI_BURST_PER_MINUTE,
 * AI_GLOBAL_DAILY_LIMIT. AI_GUEST_DAILY_LIMIT (older name) still sets the
 * guest allowance; 0 requires an account.
 */
export function aiPolicy(tier: Tier, env: NodeJS.ProcessEnv = process.env): AiPolicy {
  const T = tier.toUpperCase();
  const day =
    envInt(env, `AI_LIMIT_${T}_DAY`) ??
    (tier === "guest" ? envInt(env, "AI_GUEST_DAILY_LIMIT") : undefined) ??
    LIMITS[tier].aiAnswersPerDay;
  const monthEnv = envInt(env, `AI_LIMIT_${T}_MONTH`);
  const month = monthEnv === undefined ? AI_MONTH_DEFAULT[tier] : monthEnv === 0 ? null : monthEnv;
  return {
    day,
    month,
    burst: Math.max(1, envInt(env, "AI_BURST_PER_MINUTE") ?? 6),
    global: envInt(env, "AI_GLOBAL_DAILY_LIMIT") ?? 3000,
    unanswered: envInt(env, `AI_LIMIT_${T}_UNANSWERED`) ?? day,
  };
}

export const AI_BUSY_MESSAGE = "The assistant is busy today. Try again tomorrow.";
export const AI_BURST_MESSAGE = "Too many questions at once. Try again in a minute.";
const GLOBAL_SUBJECT = "site";

export type AiClaim =
  | { ok: true; remaining: number; refund: (opts?: { unsent?: boolean }) => Promise<void> }
  | { ok: false; status: number; error: string; upgrade?: boolean; reason?: string };

/**
 * Claims one AI answer: the caller's day (and month), then the per-minute
 * burst, then the site-wide day. A refused claim leaves every count as it
 * was (the burst counts only answers that passed the daily check).
 *
 * `refund` is for an answer that was never delivered. It gives back the
 * caller's day (and month), but only for the first `unanswered` a day; past
 * that a stopped or empty answer costs one. The site-wide count stays,
 * because the model still ran, unless `unsent` says the request never
 * reached it. The burst always stays. So one caller adds at most day +
 * unanswered a day to the site-wide count, which is the cap everyone shares:
 * a guest IP 6 of the default 3000.
 */
export async function claimAiAnswer(subject: string, tier: Tier, opts: { env?: NodeJS.ProcessEnv; store?: UsageStore } = {}): Promise<AiClaim> {
  const s = opts.store ?? usageStore();
  const policy = aiPolicy(tier, opts.env);
  const upgrade = tier !== "pro" && tier !== "team";
  const spent = { ok: false as const, status: 429, error: "You've used today's AI answers.", upgrade, reason: "ai" };
  if (policy.day <= 0) {
    return tier === "guest" ? { ok: false, status: 401, error: "Log in to use Chat with PDF." } : spent;
  }

  const taken: UsageWindow[] = [];
  const giveBack = async () => {
    for (const w of taken) await s.refund(subject, "ai", w);
  };

  const day = await s.consume(subject, "ai", policy.day, "day");
  if (day < 0) return spent;
  taken.push("day");

  let month: number | null = null;
  if (policy.month !== null) {
    month = await s.consume(subject, "ai", policy.month, "month");
    if (month < 0) {
      await giveBack();
      return { ok: false, status: 429, error: "You've used this month's AI answers.", upgrade, reason: "ai" };
    }
    taken.push("month");
  }

  if ((await s.consume(subject, "ai", policy.burst, "minute")) < 0) {
    await giveBack();
    return { ok: false, status: 429, error: AI_BURST_MESSAGE, reason: "burst" };
  }
  taken.push("minute");

  if ((await s.consume(GLOBAL_SUBJECT, "ai", policy.global, "day")) < 0) {
    await giveBack();
    return { ok: false, status: 503, error: AI_BUSY_MESSAGE, reason: "busy" };
  }

  let refunded = false;
  return {
    ok: true,
    remaining: month === null ? day : Math.min(day, month),
    refund: async ({ unsent = false } = {}) => {
      if (refunded) return;
      refunded = true;
      if (unsent) await s.refund(GLOBAL_SUBJECT, "ai", "day");
      else if ((await s.consume(subject, "ai-unanswered", policy.unanswered, "day")) < 0) return;
      for (const w of taken) if (w !== "minute") await s.refund(subject, "ai", w);
    },
  };
}

/** Answers left today (and this month, when capped) without spending one. */
export async function aiRemaining(subject: string, tier: Tier, opts: { env?: NodeJS.ProcessEnv; store?: UsageStore } = {}): Promise<number> {
  const s = opts.store ?? usageStore();
  const policy = aiPolicy(tier, opts.env);
  let left = Math.max(0, policy.day - (await s.count(subject, "ai", "day")));
  if (policy.month !== null) left = Math.min(left, Math.max(0, policy.month - (await s.count(subject, "ai", "month"))));
  return left;
}

/* ------------------------------------------------------------------ */
/* Translation (Translate PDF)                                         */
/* ------------------------------------------------------------------ */

export interface TranslatePolicy {
  /** Characters a UTC day; 0 means none (a guest must sign in). */
  day: number;
  /** Requests a minute. */
  burst: number;
  /** Requests a day across the whole site. */
  global: number;
  /** Requests a day that delivered nothing and are given back; past that they cost what they asked for. */
  unanswered: number;
}

/**
 * Translation allowances. Every number can be overridden:
 * TRANSLATE_LIMIT_<TIER>_DAY (characters), TRANSLATE_LIMIT_<TIER>_UNANSWERED,
 * TRANSLATE_BURST_PER_MINUTE, TRANSLATE_GLOBAL_DAILY_LIMIT (requests, each
 * at most MAX_BATCH_CHARS characters).
 */
export function translatePolicy(tier: Tier, env: NodeJS.ProcessEnv = process.env): TranslatePolicy {
  const T = tier.toUpperCase();
  return {
    day: envInt(env, `TRANSLATE_LIMIT_${T}_DAY`) ?? LIMITS[tier].translateCharsPerDay,
    burst: Math.max(1, envInt(env, "TRANSLATE_BURST_PER_MINUTE") ?? 30),
    global: envInt(env, "TRANSLATE_GLOBAL_DAILY_LIMIT") ?? 3000,
    unanswered: envInt(env, `TRANSLATE_LIMIT_${T}_UNANSWERED`) ?? 10,
  };
}

export const TRANSLATE_BUSY_MESSAGE = "Translation is busy today. Try again tomorrow.";
export const TRANSLATE_BURST_MESSAGE = "Too many requests at once. Try again in a minute.";
export const TRANSLATE_SPENT_MESSAGE = "You've used today's translation allowance.";

export type TranslateClaim =
  | { ok: true; remaining: number; refund: (opts?: { unsent?: boolean; delivered?: number }) => Promise<void> }
  | { ok: false; status: number; error: string; upgrade?: boolean; reason?: string };

/**
 * Claims one translation request of `chars` characters, counted in blocks
 * of `unit` (rounded up): the caller's day, then the per-minute burst, then
 * the site-wide day (in requests). The store counts one at a time, so the
 * blocks are taken one by one; a refused claim gives back what it took.
 *
 * `refund` is for a request that delivered less than it asked for (it
 * failed, was stopped, or the model left passages out): it gives back the
 * day's blocks beyond the whole blocks of the `delivered` characters, so
 * asking again for the rest never costs more than the first request did.
 * Only the first `unanswered` such requests a day get anything back. The
 * site-wide count stays (the model ran) unless `unsent` says the request
 * never reached it; the burst always stays. As claimAiAnswer.
 */
export async function claimTranslation(
  subject: string,
  tier: Tier,
  chars: number,
  unit: number,
  opts: { env?: NodeJS.ProcessEnv; store?: UsageStore } = {}
): Promise<TranslateClaim> {
  const s = opts.store ?? usageStore();
  const policy = translatePolicy(tier, opts.env);
  const upgrade = tier !== "pro" && tier !== "team";
  const limit = Math.floor(policy.day / unit);
  if (limit <= 0) {
    return tier === "guest"
      ? { ok: false, status: 401, error: "Log in to translate documents." }
      : { ok: false, status: 429, error: TRANSLATE_SPENT_MESSAGE, upgrade, reason: "translate" };
  }
  const units = Math.max(1, Math.ceil(chars / unit));
  let taken = 0;
  const giveBack = async () => {
    for (; taken > 0; taken--) await s.refund(subject, "translate", "day");
  };

  let left = limit;
  for (let i = 0; i < units; i++) {
    const n = await s.consume(subject, "translate", limit, "day");
    if (n < 0) {
      await giveBack();
      return { ok: false, status: 429, error: TRANSLATE_SPENT_MESSAGE, upgrade, reason: "translate" };
    }
    taken++;
    left = n;
  }

  if ((await s.consume(subject, "translate", policy.burst, "minute")) < 0) {
    await giveBack();
    return { ok: false, status: 429, error: TRANSLATE_BURST_MESSAGE, reason: "burst" };
  }
  if ((await s.consume(GLOBAL_SUBJECT, "translate", policy.global, "day")) < 0) {
    await giveBack();
    return { ok: false, status: 503, error: TRANSLATE_BUSY_MESSAGE, reason: "busy" };
  }

  let refunded = false;
  return {
    ok: true,
    remaining: left * unit,
    refund: async ({ unsent = false, delivered = 0 } = {}) => {
      if (refunded) return;
      // Whole blocks of what came back stay counted; a part block is given back.
      const keep = Math.min(taken, Math.floor(Math.max(0, delivered) / unit));
      if (keep >= taken) return;
      refunded = true;
      if (unsent && !delivered) await s.refund(GLOBAL_SUBJECT, "translate", "day");
      else if ((await s.consume(subject, "translate-unanswered", policy.unanswered, "day")) < 0) return;
      for (; taken > keep; taken--) await s.refund(subject, "translate", "day");
    },
  };
}

/** Characters left today, without spending any. */
export async function translationRemaining(
  subject: string,
  tier: Tier,
  unit: number,
  opts: { env?: NodeJS.ProcessEnv; store?: UsageStore } = {}
): Promise<number> {
  const s = opts.store ?? usageStore();
  const limit = Math.floor(translatePolicy(tier, opts.env).day / unit);
  return Math.max(0, limit - (await s.count(subject, "translate", "day"))) * unit;
}

/* ------------------------------------------------------------------ */
/* Daily allowances (media downloads, link imports)                    */
/* ------------------------------------------------------------------ */

/** Spends one of today's `bucket` allowance; uses left, or -1 when spent. */
export function consumeDaily(subject: string, bucket: string, limit: number, store: UsageStore = usageStore()): Promise<number> {
  return store.consume(subject, bucket, limit, "day");
}

/**
 * Gives back one of `bucket`'s allowance spent at `spentAt`, only on that
 * UTC day: after midnight that day's is gone anyway, and taking one off
 * today's would be a gift. True if it was given back.
 */
export async function refundDaily(
  subject: string,
  bucket: string,
  spentAt: number,
  store: UsageStore = usageStore(),
  now = Date.now()
): Promise<boolean> {
  if (periodStart("day", spentAt) !== periodStart("day", now)) return false;
  await store.refund(subject, bucket, "day");
  return true;
}

/** Uses of today's `bucket` allowance left, without spending one. */
export async function dailyLeft(subject: string, bucket: string, limit: number, store: UsageStore = usageStore()): Promise<number> {
  return Math.max(0, limit - (await store.count(subject, bucket, "day")));
}

/** Tries at a Google Slides export a minute, per person or guest IP. */
export const SLIDES_FETCHES_PER_MINUTE = 10;

/**
 * Counts one try at a Slides export (/api/slides/export), whatever Google
 * answers. Each makes the server call Google, up to six times with
 * redirects, and an import Google failed is given back, so without this the
 * same broken link could be retried without end and get the site's address
 * throttled by Google. False when this minute's tries are used up.
 */
export async function claimSlidesFetch(subject: string, store: UsageStore = usageStore()): Promise<boolean> {
  return (await store.consume(subject, "slides-fetch", SLIDES_FETCHES_PER_MINUTE, "minute")) >= 0;
}

/** Requests for a download's file a minute, per person or guest IP it was counted against. */
export const MEDIA_FILE_PER_MINUTE = 120;
export const MEDIA_FILE_MESSAGE = "Too many downloads at once. Try again in a minute.";

/**
 * Counts one request to /api/media/file, HEAD and Range ones too. Each makes
 * the server ask the platform's video CDN, and a grant lasts 30 minutes, so
 * without this one download could be fetched again and again without end.
 * False when this minute's are used up.
 */
export async function claimMediaFile(subject: string, store: UsageStore = usageStore()): Promise<boolean> {
  return (await store.consume(subject, "media-file", MEDIA_FILE_PER_MINUTE, "minute")) >= 0;
}

/** Link previews, playlist lists and download links a minute, per person or guest IP. */
export const MEDIA_LOOKUPS_PER_MINUTE = 20;
export const MEDIA_LOOKUP_MESSAGE = "Too many links at once. Try again in a minute.";

/**
 * Counts one link lookup (/api/media/info, /api/media/playlist, and an X,
 * TikTok or Instagram link at /api/media/link). Each makes the server call
 * X, TikTok, Instagram or the media worker, so without a limit anyone could
 * use the site as a free lookup service and get its address blocked. False
 * when this minute's lookups are used up.
 */
export async function claimMediaLookup(subject: string, store: UsageStore = usageStore()): Promise<boolean> {
  return (await store.consume(subject, "media-lookup", MEDIA_LOOKUPS_PER_MINUTE, "minute")) >= 0;
}

/** Word and Excel to PDF upload links a minute, per person or guest IP. */
export const OFFICE_LINKS_PER_MINUTE = 10;
export const OFFICE_BURST_MESSAGE = "Too many files at once. Try again in a minute.";

/**
 * Counts one ask for a conversion link (/api/convert/link), granted or not,
 * so a script can't make the route sign links (or count refusals) without
 * end. False when this minute's are used up.
 */
export async function claimOfficeLink(subject: string, store: UsageStore = usageStore()): Promise<boolean> {
  return (await store.consume(subject, "office-link", OFFICE_LINKS_PER_MINUTE, "minute")) >= 0;
}

/* ------------------------------------------------------------------ */
/* HTML to PDF (web pages, HTML files, pasted HTML)                    */
/* ------------------------------------------------------------------ */

export const WEB_PDF_BUCKET = "web-pdf";
/** Tries at a PDF link a minute, per person or guest IP. */
export const WEB_PDF_LINKS_PER_MINUTE = 6;
export const WEB_PDF_BURST_MESSAGE = "Too many pages at once. Try again in a minute.";
export const WEB_PDF_BUSY_MESSAGE = "Saving web pages is busy today. Try again tomorrow.";

/**
 * Counts one try at /api/render/link, whatever comes of it. Each can make
 * the server look a site's name up, and a link opens a browser on the media
 * worker, so without this one visitor could keep it busy. False when this
 * minute's are used up.
 */
export async function claimWebPdfLink(subject: string, store: UsageStore = usageStore()): Promise<boolean> {
  return (await store.consume(subject, "web-pdf-link", WEB_PDF_LINKS_PER_MINUTE, "minute")) >= 0;
}

/**
 * Spends one of the visitor's web pages today and one of the site's
 * (WEB_PDF_GLOBAL_DAILY_LIMIT, default 3000), which keeps many guest
 * addresses together from tying the worker up. Pages left today, or why not.
 */
export async function consumeWebPdf(
  subject: string,
  tier: Tier,
  opts: { env?: NodeJS.ProcessEnv; store?: UsageStore } = {}
): Promise<{ ok: true; remaining: number } | { ok: false; reason: "quota" | "busy" }> {
  const s = opts.store ?? usageStore();
  const left = await s.consume(subject, WEB_PDF_BUCKET, LIMITS[tier].webPdfsPerDay, "day");
  if (left < 0) return { ok: false, reason: "quota" };
  const site = envInt(opts.env ?? process.env, "WEB_PDF_GLOBAL_DAILY_LIMIT") ?? 3000;
  if ((await s.consume(GLOBAL_SUBJECT, WEB_PDF_BUCKET, site, "day")) < 0) {
    await s.refund(subject, WEB_PDF_BUCKET, "day");
    return { ok: false, reason: "busy" };
  }
  return { ok: true, remaining: left };
}

/**
 * Gives one web page back (and the site's count), once per grant (`ref`)
 * and at most `perDay` a day for the person. True if this call did.
 */
export async function refundWebPdf(store: UsageStore, subject: string, ref: string, perDay: number): Promise<boolean> {
  // The marker outlives the day, so a grant is never given back twice.
  if ((await store.consume(subject, `web-pdf-refund:${ref}`, 1, "month")) < 0) return false;
  if ((await store.consume(subject, "web-pdf-refunds", perDay, "day")) < 0) return false;
  await store.refund(subject, WEB_PDF_BUCKET, "day");
  await store.refund(GLOBAL_SUBJECT, WEB_PDF_BUCKET, "day");
  return true;
}

/* ------------------------------------------------------------------ */
/* Edits (Edit PDF, Sign PDF, Edit PPTX)                               */
/* ------------------------------------------------------------------ */

export interface EditClaim {
  allowed: boolean;
  /** Edits left today; null when unlimited. */
  remaining: number | null;
  /** Whether files from this edit carry the "Made with PDF Wizard" mark. */
  watermark: boolean;
}

export function isDocFingerprint(doc: unknown): doc is string {
  return typeof doc === "string" && /^[0-9a-f]{64}$/.test(doc);
}

/**
 * One edit = one distinct document (by content fingerprint) saved out per
 * day. The same unchanged document again the same day is free.
 */
export async function claimEdit(subject: string, tier: Tier, doc: string, store: UsageStore = usageStore()): Promise<EditClaim> {
  const { editsPerDay, watermark } = LIMITS[tier];
  if (!Number.isFinite(editsPerDay)) return { allowed: true, remaining: null, watermark };

  const docBucket = `edit-doc:${doc}`;
  if ((await store.consume(subject, docBucket, 1, "day")) < 0) {
    // Already paid for today.
    const used = await store.count(subject, "edit", "day");
    return { allowed: true, remaining: Math.max(0, editsPerDay - used), watermark };
  }
  const left = await store.consume(subject, "edit", editsPerDay, "day");
  if (left < 0) {
    await store.refund(subject, docBucket, "day");
    return { allowed: false, remaining: 0, watermark };
  }
  return { allowed: true, remaining: left, watermark };
}

/* ------------------------------------------------------------------ */
/* Sample Finder                                                       */
/* ------------------------------------------------------------------ */

/** Song searches (/api/samples/identify) a minute, per person or guest IP. */
export const SAMPLE_IDENTIFY_PER_MINUTE = 10;
export const SAMPLE_IDENTIFY_MESSAGE = "Too many searches at once. Try again in a minute.";
/** Requests to MusicBrainz a second from the whole site (it asks for about one a second per address). */
export const MUSICBRAINZ_PER_SECOND = 1;

/** Counts one song search. False when this minute's are used up. */
export async function claimSampleIdentify(subject: string, store: UsageStore = usageStore()): Promise<boolean> {
  return (await store.consume(subject, "samples-id", SAMPLE_IDENTIFY_PER_MINUTE, "minute")) >= 0;
}

/**
 * Takes this second's slot for one request to MusicBrainz, shared by every
 * server instance, so together they send about one a second however many
 * are running. False when another request has it: the caller tries the next
 * second, then answers with the hand-checked results. (One counter per
 * second, kept in the minute window so old ones are cleared within the hour.)
 */
export async function claimMusicBrainz(store: UsageStore = usageStore(), now: number = Date.now()): Promise<boolean> {
  return (await store.consume(GLOBAL_SUBJECT, `mb:${Math.floor(now / 1000)}`, MUSICBRAINZ_PER_SECOND, "minute")) >= 0;
}

export interface SampleClaim {
  allowed: boolean;
  /** Lookups left today. */
  remaining: number;
  /** Already paid for today (another pick for the same search, or the same song again). */
  free: boolean;
  /** Gives the lookup back when it failed. A no-op for free ones. */
  refund: () => Promise<void>;
}

/**
 * One song lookup = one distinct input per UTC day: the link or text a
 * search came from (so picking another match for it is free), or the song
 * itself when it was opened directly. The same input again is free.
 */
export async function claimSampleLookup(subject: string, tier: Tier, inputKey: string, store: UsageStore = usageStore()): Promise<SampleClaim> {
  const limit = LIMITS[tier].sampleLookupsPerDay;
  const paid = `samples-in:${createHash("sha256").update(inputKey).digest("hex").slice(0, 32)}`;
  const nothing = async () => {};
  if ((await store.consume(subject, paid, 1, "day")) < 0) {
    const used = await store.count(subject, "samples", "day");
    return { allowed: true, remaining: Math.max(0, limit - used), free: true, refund: nothing };
  }
  const left = await store.consume(subject, "samples", limit, "day");
  if (left < 0) {
    await store.refund(subject, paid, "day");
    return { allowed: false, remaining: 0, free: false, refund: nothing };
  }
  let refunded = false;
  return {
    allowed: true,
    remaining: left,
    free: false,
    refund: async () => {
      if (refunded) return;
      refunded = true;
      await store.refund(subject, "samples", "day");
      await store.refund(subject, paid, "day");
    },
  };
}

/** Lookups left today, without spending one. */
export async function sampleLookupsLeft(subject: string, tier: Tier, store: UsageStore = usageStore()): Promise<number> {
  return Math.max(0, LIMITS[tier].sampleLookupsPerDay - (await store.count(subject, "samples", "day")));
}
