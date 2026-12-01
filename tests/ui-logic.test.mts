import {
  cssEase,
  cssMs,
  DUR,
  EASE_IN,
  EASE_IN_OUT,
  EASE_OUT,
  ENTER,
  EXIT,
  HANDOFF,
  POP_IN,
  PROGRESS_HOLD_MS,
  PROGRESS_REST,
  PROGRESS_T,
  progressTranslate,
  SHAKE_T,
  SPRING,
  SPRING_LAYOUT,
  SPRING_POP,
  REVEAL_ABOVE_PX,
  RESTORE_HOLD_MS,
  revealPassed,
  STAGGER,
  STAGGER_CAP,
  staggerDelay,
  SUCCESS,
  SUCCESS_CARD_T,
} from "../components/motion/tokens.ts";
import {
  filterTools,
  groupOf,
  parsePill,
  pillLabel,
  rovingIndex,
  TOOL_GROUPS,
  TOOL_PILLS,
} from "../components/tool-filter.ts";
import { isNavActive } from "../components/nav-utils.ts";
import { needsScrollIntoView, reservedHeight, RESERVE_MAX, SETTLE_TOP, settleTarget } from "../components/motion/focus.ts";
import { safeRedirect } from "../components/auth-redirect.ts";
import { relatedTools, TOOLS } from "../lib/tools.tsx";

let pass = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra !== undefined ? `  → ${JSON.stringify(extra)}` : ""}`);
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// Motion tokens
check("stagger starts at 0", staggerDelay(0) === 0);
check("stagger steps by STAGGER", near(staggerDelay(3), 3 * STAGGER));
check("stagger caps at STAGGER_CAP", near(staggerDelay(40), STAGGER_CAP * STAGGER) && staggerDelay(40) === staggerDelay(STAGGER_CAP));
check("stagger custom step", near(staggerDelay(20, 0.025), STAGGER_CAP * 0.025));
check("stagger ignores negatives", staggerDelay(-2) === 0);
check("reveal: content already above the window shows without an entrance", revealPassed(-200) && revealPassed(0));
check("reveal: content in or below the window still drifts in", !revealPassed(1) && !revealPassed(640));
check("reveal: a jump past content is noticed however long the page", REVEAL_ABOVE_PX >= 50_000);
check("Back and Forward stay instant long enough to put the page back, and no longer than a second", RESTORE_HOLD_MS >= 300 && RESTORE_HOLD_MS <= 1000);
check("exits are never slower than entrances", DUR.fast <= DUR.base && DUR.tap < DUR.fast);
check("duration scale", DUR.tap === 0.1 && DUR.fast === 0.15 && DUR.base === 0.24 && DUR.slow === 0.4 && DUR.hero === 0.6, DUR);
check("a list's whole stagger fits in one entrance", staggerDelay(1000) <= DUR.base + 1e-9, staggerDelay(1000));
check("exits are at most 70% of their entrance", EXIT.transition.duration <= ENTER.animate.transition.duration * 0.7 && POP_IN.exit.transition.duration <= POP_IN.animate.transition.duration * 0.7);
check("a wait-mode swap (exit then enter) costs at most 0.4s", EXIT.transition.duration + ENTER.animate.transition.duration <= 0.4);
check("exits accelerate away (ease-in, no lingering)", EXIT.transition.ease === EASE_IN && EASE_IN[0] > 0 && EASE_IN[2] === 1 && EASE_IN[3] === 1);
check("entrances decelerate", ENTER.animate.transition.ease === EASE_OUT && EASE_OUT[1] === 1);
check("on-screen moves ease both ways", EASE_IN_OUT[1] === 0 && EASE_IN_OUT[3] === 1);
check("press and layout springs settle without bounce", SPRING.damping / (2 * Math.sqrt(SPRING.stiffness)) > 0.7 && SPRING_LAYOUT.damping / (2 * Math.sqrt(SPRING_LAYOUT.stiffness)) > 0.85);
check("the pop spring overshoots a little", SPRING_POP.damping / (2 * Math.sqrt(SPRING_POP.stiffness)) > 0.5 && SPRING_POP.damping / (2 * Math.sqrt(SPRING_POP.stiffness)) < 0.7);
check("error shake stays within 0.3-0.4s", SHAKE_T.duration >= 0.3 && SHAKE_T.duration <= 0.4 && SHAKE_T.ease === EASE_IN_OUT);
check("success: Download is interactive by 0.45s", SUCCESS.actions + DUR.base <= 0.45);
check("success: whole stagger under 0.5s before the upsell", Math.max(SUCCESS.title, SUCCESS.check, SUCCESS.stats, SUCCESS.actions, SUCCESS.next) < 0.5 && SUCCESS.upsell >= 0.6);
check("success card is a slow, page-level change", SUCCESS_CARD_T.duration === DUR.slow && SUCCESS_CARD_T.opacity.duration === DUR.base);
check("handoff: the progress waits until the button has gone", HANDOFF.in.animate.transition.delay >= HANDOFF.out.transition.duration && HANDOFF.track.animate.transition.delay >= HANDOFF.out.transition.duration);
check("handoff: the button leaves on the exit curve, the track arrives on the entrance curve", HANDOFF.out.transition.ease === EASE_IN && HANDOFF.track.animate.transition.ease === EASE_OUT);
check("handoff: the whole swap stays within a swap budget", HANDOFF.track.animate.transition.delay + HANDOFF.track.animate.transition.duration <= 0.4);
check("handoff: the track grows out of about a button's width", HANDOFF.track.initial.scaleX > 0.3 && HANDOFF.track.initial.scaleX < 0.6);
check("css ease", cssEase(EASE_OUT) === "cubic-bezier(0.22, 1, 0.36, 1)" && cssEase(EASE_IN) === "cubic-bezier(0.4, 0, 1, 1)");
check("css ms", cssMs(DUR.base) === "240ms" && cssMs(DUR.fast) === "150ms" && cssMs(0.1) === "100ms");
check("progress: full bar at 1", progressTranslate(1) === "translateX(0.00%)");
check("progress: half way", progressTranslate(0.5) === "translateX(-50.00%)");
check("progress: never quite empty", progressTranslate(0) === "translateX(-96.00%)" && progressTranslate(-1) === progressTranslate(0));
check("progress: the gradient counter-slides by the same amount", progressTranslate(0.3, -1) === "translateX(70.00%)" && progressTranslate(1, -1) === "translateX(0.00%)");
check("result in view: under the sticky header scrolls", needsScrollIntoView(40, 900) && needsScrollIntoView(-300, 900));
check("result in view: comfortably placed stays put", !needsScrollIntoView(120, 900) && !needsScrollIntoView(360, 900));
check("result in view: low on the screen scrolls", needsScrollIntoView(361, 900));
check("reserve: keeps the current height", reservedHeight(500, 900) === 500);
check("reserve: at least the floor", reservedHeight(300, 900, 0.7) === 630);
check("reserve: never more than most of a screen", reservedHeight(2000, 900) === Math.round(900 * RESERVE_MAX) && reservedHeight(100, 900, 1) === Math.round(900 * RESERVE_MAX));
check("progress: clamps and survives NaN", progressTranslate(7) === progressTranslate(1) && progressTranslate(NaN) === progressTranslate(0));
check("progress: a full bar is seen at rest before the result replaces it", PROGRESS_HOLD_MS >= (PROGRESS_T + 0.1) * 1000 && PROGRESS_REST >= 0.1, PROGRESS_HOLD_MS);
check("progress: the hold stays short", PROGRESS_HOLD_MS <= 450, PROGRESS_HOLD_MS);
check("settle: a slot above the screen comes down under the header", settleTarget(-86, 435, 900) === 435 - 86 - SETTLE_TOP);
check("settle: a slot low on the screen comes up", settleTarget(500, 0, 900) === 500 - SETTLE_TOP);
check("settle: a comfortably placed slot stays put", settleTarget(349, 0, 900) === null && settleTarget(120, 300, 900) === null);
check("settle: never above the top of the page", settleTarget(-50, 20, 900) === 0);
check("settle: lands clear of the 64px header", SETTLE_TOP > 64 + 16);

// Category pills: Optimize folds into Organize
check("8 pills, no optimize", TOOL_PILLS.length === 8 && !TOOL_PILLS.includes("optimize" as never), TOOL_PILLS);
check("optimize → organize", groupOf("optimize") === "organize");
check("every tool lands in a group", TOOLS.every((t) => TOOL_GROUPS.includes(groupOf(t.category))));
const organize = filterTools(TOOLS, "organize", "");
check("Compress PDF shows under Organize", organize.some((t) => t.slug === "compress-pdf"), organize.map((t) => t.slug));
check("every group has 2+ tools", TOOL_GROUPS.every((g) => filterTools(TOOLS, g, "").length >= 2));
check("groups partition all tools", TOOL_GROUPS.reduce((n, g) => n + filterTools(TOOLS, g, "").length, 0) === TOOLS.length);
check("all = everything", filterTools(TOOLS, "all", "  ").length === TOOLS.length);
check("search is case-insensitive", filterTools(TOOLS, "all", "MERGE").some((t) => t.slug === "merge-pdf"));
check("search within a category", filterTools(TOOLS, "media", "mp3").every((t) => groupOf(t.category) === "media") && filterTools(TOOLS, "media", "mp3").length > 0);
check("no match is empty", filterTools(TOOLS, "all", "zzzz").length === 0);
check("search keywords find the Sample Finder", ["sample", "interpolation", "covers", "remix"].every((q) => filterTools(TOOLS, "all", q).some((t) => t.slug === "sample-finder")));
check("no tool is found by a closed sample database's name", filterTools(TOOLS, "all", "whosampled").length === 0);
check("the Sample Finder is under Video & Audio, and stays while YouTube is paused", filterTools(TOOLS, "media", "").some((t) => t.slug === "sample-finder"));

// Search: every word counts, in any order, plurals and filler words don't
// matter. Each of these used to find nothing (the whole query had to appear
// as one piece of text).
const found = (q: string) => filterTools(TOOLS, "all", q).map((t) => t.slug);
const finds: [string, string][] = [
  ["merge pdfs", "merge-pdf"],
  ["png", "jpg-to-pdf"],
  ["png to pdf", "jpg-to-pdf"],
  ["image to pdf", "jpg-to-pdf"],
  ["jpeg", "pdf-to-jpg"],
  ["pdf word", "pdf-to-word"],
  ["shrink", "compress-pdf"],
  ["reduce size", "compress-pdf"],
  ["esign", "sign-pdf"],
  ["join", "merge-pdf"],
  ["remove password", "unlock-pdf"],
  ["encrypt", "protect-pdf"],
  ["split pages", "split-pdf"],
  ["organise", "merge-pdf"],
  ["organise pdf", "organize-pdf"],
  ["organiser", "organize-pdf"],
  ["ppt to pdf", "pptx-to-pdf"],
  ["twitter video", "x-to-mp4"],
  ["pdf-to-jpg", "pdf-to-jpg"],
  ["fill & sign", "sign-pdf"],
  ["merge pdf online free", "merge-pdf"],
];
for (const [q, slug] of finds) check(`search "${q}" finds ${slug}`, found(q).includes(slug), found(q));
// Translate PDF writes Word files too, so it may follow.
check("search: 'word' doesn't find the password tools", found("word")[0] === "pdf-to-word" && !found("word").some((s) => s === "protect-pdf" || s === "unlock-pdf"), found("word"));
check("search: 'remove password' is only Unlock PDF", found("remove password").join() === "unlock-pdf", found("remove password"));
// The tool a search names comes first; the others keep catalogue order.
check("search: 'sign' lists Fill & Sign PDF first", found("sign")[0] === "sign-pdf", found("sign"));
check("search: 'edit' lists the Edit tools first", found("edit").slice(0, 2).join() === "edit-pptx,edit-pdf", found("edit"));
check("search: 'ppt to pdf' lists PPTX to PDF before PDF to PPTX", found("ppt to pdf").join() === "pptx-to-pdf,pdf-to-pptx", found("ppt to pdf"));
check("search: 'pdf-to-jpg' lists PDF to JPG first", found("pdf-to-jpg")[0] === "pdf-to-jpg", found("pdf-to-jpg"));
// Into PDF or out of it: the search's direction wins, by a tool's name or another name it goes by.
for (const [q, first] of [
  ["text to pdf", "txt-to-pdf"],
  ["pdf to text", "pdf-to-text"],
  ["image to pdf", "jpg-to-pdf"],
  ["picture to pdf", "jpg-to-pdf"],
  ["photo to pdf", "jpg-to-pdf"],
  ["jpeg to pdf", "jpg-to-pdf"],
  ["pdf to image", "pdf-to-jpg"],
  ["png to pdf", "png-to-pdf"],
  ["log to pdf", "txt-to-pdf"],
  ["csv to pdf", "txt-to-pdf"],
  ["pdf to csv", "extract-tables"],
  ["md to pdf", "markdown-to-pdf"],
]) check(`search: '${q}' lists ${first} first`, found(q)[0] === first, found(q));
// "More tools": the next steps, not the first four of a crowded category.
const related = (slug: string) => relatedTools(slug).map((t) => t.slug);
check("related: TXT and Markdown point at each other", related("txt-to-pdf").includes("markdown-to-pdf") && related("markdown-to-pdf").includes("txt-to-pdf"), [related("txt-to-pdf"), related("markdown-to-pdf")]);
check("related: picture pages offer other pictures, not PDF to JPG", ["jpg-to-pdf", "png-to-pdf", "webp-to-pdf", "heic-to-pdf", "tiff-to-pdf", "svg-to-pdf"].every((s) => !related(s).includes("pdf-to-jpg") && related(s).some((r) => r.endsWith("-to-pdf"))));
check("related: Crop offers Resize", related("crop-pdf").includes("resize-pdf"), related("crop-pdf"));
check("related: always four others, never the tool itself", TOOLS.every((t) => { const r = related(t.slug); return r.length === 4 && !r.includes(t.slug) && new Set(r).size === 4; }));
check("search: the rest keep catalogue order", found("password").join() === "protect-pdf,unlock-pdf" && found("compress").join() === "compress-pdf,compress-video", [found("password"), found("compress")]);
check("search: only filler words means no filter", found("to").length === TOOLS.length && found(" the  ").length === TOOLS.length);
check("search: words start a word, not the middle of one", found("ompress").length === 0);
check("search: Compress PDF answers to its pill's name", found("organize").includes("compress-pdf"));
check("labels", pillLabel("all") === "All" && pillLabel("media") === "Video & Audio");

// ?c= deep links
check("?c=media", parsePill("media") === "media");
check("?c=optimize maps to organize", parsePill("optimize") === "organize");
check("unknown ?c= → all", parsePill("nope") === "all" && parsePill(null) === "all" && parsePill("") === "all");
check("?c=__proto__ → all", parsePill("__proto__") === "all");

// Roving focus
check("right wraps", rovingIndex("ArrowRight", 7, 8) === 0);
check("left wraps", rovingIndex("ArrowLeft", 0, 8) === 7);
check("down = next", rovingIndex("ArrowDown", 2, 8) === 3);
check("home / end", rovingIndex("Home", 5, 8) === 0 && rovingIndex("End", 1, 8) === 7);
check("other keys ignored", rovingIndex("Tab", 1, 8) === null && rovingIndex("a", 1, 8) === null);
check("empty group", rovingIndex("ArrowRight", 0, 0) === null);

// Nav active state
check("/tools active on /tools", isNavActive("/tools", "/tools"));
check("/tools active on a tool page", isNavActive("/tools/merge-pdf", "/tools"));
check("/tools not active on /toolsy", !isNavActive("/toolsy", "/tools"));
check("/pricing not active on /tools", !isNavActive("/tools", "/pricing"));
check("home only on /", isNavActive("/", "/") && !isNavActive("/tools", "/"));
check("null pathname", !isNavActive(null, "/tools"));

// Post-login redirect stays on this site
check("default", safeRedirect(null) === "/dashboard" && safeRedirect("") === "/dashboard");
check("same-site path kept", safeRedirect("/pricing") === "/pricing");
check("path with query kept", safeRedirect("/tools/merge-pdf?handoff=1") === "/tools/merge-pdf?handoff=1");
check("protocol-relative rejected", safeRedirect("//evil.com") === "/dashboard");
check("backslash trick rejected", safeRedirect("/\\evil.com") === "/dashboard");
check("absolute URL rejected", safeRedirect("https://evil.com/x") === "/dashboard");
check("javascript: rejected", safeRedirect("javascript:alert(1)") === "/dashboard");
check("tab trick rejected", safeRedirect("/\t/evil.com") === "/dashboard");
check("custom fallback", safeRedirect("nope", "/") === "/");

console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
