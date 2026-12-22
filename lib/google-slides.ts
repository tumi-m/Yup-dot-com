/**
 * Import a Google Slides deck by its share link, as PDF or PPTX.
 *
 * Uses Google's public export endpoint
 * (docs.google.com/presentation/d/<id>/export/<format>), which works for any
 * deck shared as "Anyone with the link". Redirects are followed by hand and
 * only to Google's own hosts, so a link can never make the server fetch an
 * arbitrary address.
 */
import { z } from "zod";
import { limitsFor, type Tier } from "./limits";
import { answerWithin, passThrough, StalledError } from "./stall";

export type SlidesFormat = "pdf" | "pptx";

export const SLIDES_MIME: Record<SlidesFormat, string> = {
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/**
 * "unreachable": Google failed (5xx, or no answer). "bad-answer": Google
 * answered, but not with the file (another 4xx, a redirect off its hosts or
 * too many, the wrong type, headers too big to read), which says something
 * about the link.
 */
export type SlidesFailure = "invalid" | "published" | "private" | "not-found" | "rate-limited" | "unreachable" | "bad-answer";

export const SLIDES_FAILURE_MESSAGE: Record<SlidesFailure, string> = {
  invalid: "Paste a Google Slides link.",
  published: "That's a published-to-web link. Use the deck's Share link instead.",
  private: "This deck is private. In Google Slides choose Share → Anyone with the link, then try again.",
  "not-found": "That deck doesn't exist, or the link is wrong.",
  "rate-limited": "Google is busy. Try again in a few minutes.",
  unreachable: "Google Slides isn't responding. Try again in a minute.",
  // Not "try again": the same link fails the same way, and each try counts.
  "bad-answer": "Google didn't send this deck as a file. Check the link, or open it in Slides and use its Share link.",
};

export const SLIDES_FAILURE_STATUS: Record<SlidesFailure, number> = {
  invalid: 400,
  published: 400,
  private: 403,
  "not-found": 404,
  "rate-limited": 429,
  unreachable: 502,
  "bad-answer": 502,
};

/** Failures on Google's side, logged by the export route. */
const LOGGED: SlidesFailure[] = ["unreachable", "bad-answer", "rate-limited"];

export class SlidesError extends Error {
  /** `detail`: what Google sent, for the server log (a status, a type); never the deck. */
  constructor(
    public readonly kind: SlidesFailure,
    public readonly detail?: string
  ) {
    super(kind);
  }
}

const ID_RE = /^[A-Za-z0-9_-]{10,128}$/;

function toUrl(input: string): URL | null {
  const raw = input.trim();
  if (!raw || raw.length > 2000) return null;
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
}

/** Path segments after /presentation, without an optional /u/<n> prefix. */
function presentationPath(input: string): string[] | null {
  const u = toUrl(input);
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) return null;
  if (u.hostname.toLowerCase() !== "docs.google.com" || u.port || u.username || u.password) return null;
  let parts = u.pathname.split("/").filter(Boolean);
  if (parts[0] === "u" && /^\d+$/.test(parts[1] ?? "")) parts = parts.slice(2);
  if (parts[0] !== "presentation") return null;
  parts = parts.slice(1);
  if (parts[0] === "u" && /^\d+$/.test(parts[1] ?? "")) parts = parts.slice(2);
  return parts;
}

/**
 * The deck id from any link people paste: /edit, /view, /present, /pub,
 * ?usp=sharing, /u/0/ variants, with or without https://.
 */
export function parseSlidesUrl(input: string): { id: string } | null {
  const parts = presentationPath(input);
  if (!parts || parts[0] !== "d") return null;
  const id = parts[1] ?? "";
  if (id === "e" || !ID_RE.test(id)) return null;
  return { id };
}

/**
 * "Publish to the web" links (/d/e/2PACX-…) carry a different id that the
 * export endpoint doesn't accept, so they get their own message.
 */
export function isPublishedSlidesUrl(input: string): boolean {
  const parts = presentationPath(input);
  return !!parts && parts[0] === "d" && parts[1] === "e" && ID_RE.test(parts[2] ?? "");
}

/** Why a link can't be used, or null when it can. */
export function slidesLinkProblem(input: string): "invalid" | "published" | null {
  if (parseSlidesUrl(input)) return null;
  return isPublishedSlidesUrl(input) ? "published" : "invalid";
}

export function exportUrl(id: string, format: SlidesFormat): string {
  if (!ID_RE.test(id)) throw new SlidesError("invalid");
  return `https://docs.google.com/presentation/d/${id}/export/${format}`;
}

/** Only Google's document and download hosts, over https, on the default port. */
export function isAllowedSlidesHost(raw: string): boolean {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    return (
      u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      (host === "docs.google.com" || (host.endsWith(".googleusercontent.com") && host.length > ".googleusercontent.com".length))
    );
  } catch {
    return false;
  }
}

/** Google's "unusual traffic" check, which it redirects busy server IPs to. */
function isBotCheckUrl(u: URL): boolean {
  const host = u.hostname.toLowerCase();
  return (host === "www.google.com" || host === "google.com") && u.pathname.startsWith("/sorry");
}

function isSignInUrl(u: URL): boolean {
  const host = u.hostname.toLowerCase();
  return host === "accounts.google.com" || (host === "docs.google.com" && /ServiceLogin|\/accounts\//i.test(u.pathname));
}

const MAX_HOPS = 5;

/** Failures to reach Google at all, before any of its answer was read. */
const NO_ANSWER_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_SOCKET",
]);

/**
 * Why fetch threw. Only no answer is "unreachable" (and given back): fetch
 * also throws on an answer it can't read, such as headers over Node's 16 KB
 * limit, and a deck's owner can make those with a long title.
 */
function fetchFailure(err: unknown): SlidesFailure {
  const cause = (err as { cause?: { code?: unknown; errors?: { code?: unknown }[] } } | null)?.cause;
  const codes = [cause?.code, ...(Array.isArray(cause?.errors) ? cause.errors.map((e) => e?.code) : [])];
  return codes.some((c) => typeof c === "string" && NO_ANSWER_CODES.has(c)) ? "unreachable" : "bad-answer";
}

/**
 * How long Google may take to start sending a deck (it makes a big one
 * first, which takes a while), and to send nothing in the middle of it.
 */
export const SLIDES_WAIT = { answerMs: 120_000, idleMs: 45_000 };

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export interface SlidesFile {
  body: ReadableStream<Uint8Array>;
  contentType: string;
  /** Only when the upstream length is the real byte count (no content encoding). */
  contentLength: number | null;
  filename: string;
  /** Releases the upstream connection when the file won't be used. */
  cancel: () => Promise<void>;
}

async function discard(res: Response) {
  try {
    await res.body?.cancel();
  } catch {
    /* already closed */
  }
}

/** Fetches the export, following up to five redirects within Google. */
export async function fetchSlidesExport(
  id: string,
  format: SlidesFormat,
  fetcher: Fetcher = fetch,
  signal?: AbortSignal
): Promise<SlidesFile> {
  let url = exportUrl(id, format);
  for (let hop = 0; ; hop++) {
    let res: Response;
    try {
      const from = url;
      res = await answerWithin(SLIDES_WAIT.answerMs, signal, (within) =>
        fetcher(from, {
          redirect: "manual",
          signal: within,
          cache: "no-store",
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; PDFWizard/1.0)",
            Accept: `${SLIDES_MIME[format]}, */*;q=0.1`,
            "Accept-Encoding": "identity",
          },
        })
      );
    } catch (err) {
      if (err instanceof StalledError) throw new SlidesError("unreachable", err.message);
      const code = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
      throw new SlidesError(fetchFailure(err), typeof code === "string" ? code : err instanceof Error ? err.name : undefined);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await discard(res);
      if (!location) throw new SlidesError("bad-answer");
      let next: URL;
      try {
        next = new URL(location, url);
      } catch {
        throw new SlidesError("bad-answer");
      }
      if (isSignInUrl(next)) throw new SlidesError("private");
      if (isBotCheckUrl(next)) throw new SlidesError("rate-limited");
      if (!isAllowedSlidesHost(next.href) || hop + 1 > MAX_HOPS) throw new SlidesError("bad-answer");
      url = next.href;
      continue;
    }

    if (!res.ok) {
      await discard(res);
      if (res.status === 401 || res.status === 403) throw new SlidesError("private");
      if (res.status === 404 || res.status === 410) throw new SlidesError("not-found");
      if (res.status === 429) throw new SlidesError("rate-limited");
      throw new SlidesError(res.status >= 500 ? "unreachable" : "bad-answer", `HTTP ${res.status}`);
    }

    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (type !== SLIDES_MIME[format]) {
      await discard(res);
      // Google answers a private deck with its sign-in page.
      throw new SlidesError(type === "text/html" ? "private" : "bad-answer", `type ${type || "none"}`);
    }
    if (!res.body) throw new SlidesError("bad-answer");

    const encoding = (res.headers.get("content-encoding") ?? "identity").toLowerCase();
    const length = Number(res.headers.get("content-length"));
    const body = res.body;
    return {
      body,
      contentType: SLIDES_MIME[format],
      contentLength: encoding === "identity" && Number.isFinite(length) && length > 0 ? length : null,
      filename: slidesFilename(res.headers.get("content-disposition"), id, format),
      cancel: () => body.cancel().catch(() => {}),
    };
  }
}

/** The file name from a Content-Disposition header, preferring RFC 5987 filename*. */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = header.match(/filename\*\s*=\s*([^;]+)/i);
  if (star) {
    const m = star[1].trim().match(/^([\w!#$%&+^`{}~-]+)'[^']*'(.+)$/);
    if (m) {
      try {
        const value = decodeURIComponent(m[2].replace(/^"|"$/g, ""));
        if (value.trim()) return value;
      } catch {
        /* fall back to filename= */
      }
    }
  }
  const quoted = header.match(/(?:^|;)\s*filename\s*=\s*"((?:\\.|[^"\\])*)"/i);
  if (quoted) return quoted[1].replace(/\\(.)/g, "$1") || null;
  const bare = header.match(/(?:^|;)\s*filename\s*=\s*([^;\s]+)/i);
  return bare ? bare[1] : null;
}

/** A safe download name ending in the right extension. */
export function slidesFilename(disposition: string | null, id: string, format: SlidesFormat): string {
  const raw = filenameFromDisposition(disposition) ?? "";
  let base = raw
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f<>:"|?*]+/g, " ")
    .replace(/\.(pdf|pptx)$/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "");
  if ([...base].length > 120) base = [...base].slice(0, 120).join("").trim();
  return `${base || `slides-${id}`}.${format}`;
}

/** attachment; filename="ascii"; filename*=UTF-8''utf8 */
export function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

// Built on first use: the importer imports this module, and a top-level
// schema would pull zod into the browser bundle.
let querySchema: z.ZodType<{ url: string; format: SlidesFormat }, unknown> | null = null;
function slidesQuerySchema() {
  return (querySchema ??= z.object({
    url: z.string().trim().min(4).max(2000),
    format: z.enum(["pdf", "pptx"]),
  }));
}

export interface SlidesExportDeps {
  fetcher?: Fetcher;
  resolveTier: () => Promise<{ user: { id: string } | null; tier: Tier }>;
  /** Spends one of today's allowance; uses left, or -1 when spent (lib/usage.ts). */
  consumeDaily: (subject: string, bucket: string, limit: number) => Promise<number> | number;
  /** Gives back one of the allowance spent at `spentAt`, on that UTC day only (lib/usage.ts). */
  refundDaily: (subject: string, bucket: string, spentAt: number) => Promise<unknown> | unknown;
  /** Counts one try at Google this minute; false when they're used up (lib/usage.ts claimSlidesFetch). */
  claimFetch: (subject: string) => Promise<boolean> | boolean;
  /** Who the request counts against (lib/usage.ts usageSubject). */
  usageSubject: (request: Request, user: { id: string } | null) => string;
}

const noStore = { "Cache-Control": "private, no-store" };

export const SLIDES_BURST_MESSAGE = "Too many links at once. Try again in a minute.";

/**
 * Failures on Google's side, given back: busy, 5xx or no answer. Anything
 * else Google says is about the link, and counts, as a wrong or private one does.
 */
const REFUNDED: readonly SlidesFailure[] = ["rate-limited", "unreachable"];

/** Day bucket of imports given back; at most a day's allowance of them. */
const REFUND_BUCKET = "slides-refund";

function fail(kind: SlidesFailure) {
  return Response.json({ error: SLIDES_FAILURE_MESSAGE[kind] }, { status: SLIDES_FAILURE_STATUS[kind], headers: noStore });
}

/**
 * GET /api/slides/export?url=<share link>&format=pdf|pptx. One of today's
 * imports is spent before Google is asked, so a visitor who has used them up
 * (or keeps trying made-up links) can't make the server fetch anything. It is
 * given back when Google was busy or didn't answer, up to a day's allowance
 * of times; every try still counts against a per-minute limit, so those
 * can't be repeated without end.
 */
export async function handleSlidesExport(request: Request, deps: SlidesExportDeps): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const parsed = slidesQuerySchema().safeParse({ url: params.get("url") ?? "", format: params.get("format") ?? "" });
  if (!parsed.success) {
    const badFormat = parsed.error.issues.some((i) => i.path[0] === "format");
    return badFormat
      ? Response.json({ error: "Choose PDF or PPTX." }, { status: 400, headers: noStore })
      : fail("invalid");
  }
  const problem = slidesLinkProblem(parsed.data.url);
  if (problem) return fail(problem);
  const { id } = parseSlidesUrl(parsed.data.url)!;
  const format = parsed.data.format;

  const { user, tier } = await deps.resolveTier();
  const subject = deps.usageSubject(request, user);

  // Taken just before it is spent: a refund after midnight would come off the next day's.
  const spentAt = Date.now();
  const limit = limitsFor(tier).linkImportsPerDay;
  const remaining = await deps.consumeDaily(subject, "slides", limit);
  if (remaining < 0) {
    return Response.json(
      { error: "You've used today's imports.", upgrade: tier !== "pro" && tier !== "team", reason: "quota" },
      { status: 429, headers: noStore }
    );
  }
  const giveBack = () => Promise.resolve(deps.refundDaily(subject, "slides", spentAt)).catch(() => {});
  let claimed: boolean;
  try {
    claimed = await deps.claimFetch(subject);
  } catch (err) {
    await giveBack();
    throw err;
  }
  if (!claimed) {
    await giveBack();
    return Response.json(
      { error: SLIDES_BURST_MESSAGE, reason: "burst" },
      { status: 429, headers: { ...noStore, "Retry-After": "60" } }
    );
  }

  /** For a failure on Google's side: given back a day's allowance of times, not at 10 a minute all day. */
  const googleFailed = async () => {
    const refundsLeft = await Promise.resolve(deps.consumeDaily(subject, REFUND_BUCKET, limit)).catch(() => -1);
    if (refundsLeft >= 0) await giveBack();
  };

  let file: SlidesFile;
  try {
    file = await fetchSlidesExport(id, format, deps.fetcher ?? fetch, request.signal);
  } catch (err) {
    const kind = err instanceof SlidesError ? err.kind : "bad-answer";
    // Google failing or changing its answer shows in the server log; a deck
    // that is private or gone is the visitor's to fix, and is not logged.
    if (LOGGED.includes(kind) && !request.signal.aborted) {
      console.warn(`slides export: ${kind}${err instanceof SlidesError && err.detail ? ` (${err.detail})` : ""}`);
    }
    // A visitor who cancelled gets nothing back: that was their doing.
    if (REFUNDED.includes(kind) && !request.signal.aborted) await googleFailed();
    return fail(kind);
  }

  const headers = new Headers({
    "Content-Type": file.contentType,
    "Content-Disposition": contentDisposition(file.filename),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Imports-Remaining": String(remaining),
  });
  if (file.contentLength) headers.set("Content-Length", String(file.contentLength));
  // A deck Google breaks off part way is as good as none.
  const body = passThrough(file.body, {
    idleMs: SLIDES_WAIT.idleMs,
    visitor: request.signal,
    onBreak: async () => {
      console.warn("slides export: broke off part way");
      await googleFailed();
    },
  });
  return new Response(body, { status: 200, headers });
}
