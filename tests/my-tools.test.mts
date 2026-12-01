// Recent and pinned tools are kept in this browser: a broken or old entry
// must never break a page, pins keep their order and have a limit, and
// storage that is blocked just means no lists.
import {
  EMPTY_MY_TOOLS,
  MAX_PINNED,
  MAX_RECENT,
  MY_TOOLS_KEY,
  isPinned,
  parseMyTools,
  readMyToolsRaw,
  withPinToggled,
  withRecent,
  withRecentCleared,
  writeMyTools,
  yourTools,
} from "../lib/my-tools.ts";
import { getTool } from "../lib/tools.tsx";

let pass = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra !== undefined ? `  → ${JSON.stringify(extra)}` : ""}`);
}

const known = (slug: string) => !!getTool(slug);

// Reading what is stored
check("nothing stored → empty", parseMyTools(null, known) === EMPTY_MY_TOOLS);
check("broken JSON → empty", parseMyTools("{oops", known) === EMPTY_MY_TOOLS);
check("not an object → empty", parseMyTools("42", known).recent.length === 0 && parseMyTools("null", known).pinned.length === 0);
{
  const s = parseMyTools(JSON.stringify({ recent: ["merge-pdf", "no-such-tool", 7, "merge-pdf", "compress-pdf"], pinned: "sign-pdf" }), known);
  check("unknown tools, non-strings and repeats are dropped", JSON.stringify(s.recent) === JSON.stringify(["merge-pdf", "compress-pdf"]), s);
  check("a pinned list that isn't a list reads as none", s.pinned.length === 0, s);
}
{
  const many = Array.from({ length: 20 }, () => "merge-pdf").concat(["compress-pdf", "split-pdf", "ocr-pdf", "sign-pdf", "edit-pdf", "jpg-to-pdf", "pdf-to-word"]);
  const s = parseMyTools(JSON.stringify({ recent: many }), known);
  check(`a long stored list is cut to ${MAX_RECENT}`, s.recent.length === MAX_RECENT, s);
}

// Recent tools
{
  let s = EMPTY_MY_TOOLS;
  s = withRecent(s, "merge-pdf");
  s = withRecent(s, "compress-pdf");
  s = withRecent(s, "merge-pdf");
  check("the latest goes first, without repeats", JSON.stringify(s.recent) === JSON.stringify(["merge-pdf", "compress-pdf"]), s);
  check("opening the same tool again changes nothing", withRecent(s, "merge-pdf") === s);
  for (const slug of ["split-pdf", "ocr-pdf", "sign-pdf", "edit-pdf", "jpg-to-pdf", "pdf-to-word"]) s = withRecent(s, slug);
  check(`the oldest falls off after ${MAX_RECENT}`, s.recent.length === MAX_RECENT && !s.recent.includes("compress-pdf") && s.recent[0] === "pdf-to-word", s);
  check("Clear recent empties only the recent list", withRecentCleared({ recent: ["merge-pdf"], pinned: ["sign-pdf"] }).recent.length === 0 &&
    withRecentCleared({ recent: ["merge-pdf"], pinned: ["sign-pdf"] }).pinned[0] === "sign-pdf");
}

// Pins
{
  let s = EMPTY_MY_TOOLS;
  s = withPinToggled(s, "sign-pdf").state;
  s = withPinToggled(s, "merge-pdf").state;
  check("pins keep the order they were made in", JSON.stringify(s.pinned) === JSON.stringify(["sign-pdf", "merge-pdf"]), s);
  check("isPinned", isPinned(s, "sign-pdf") && !isPinned(s, "ocr-pdf"));
  const off = withPinToggled(s, "sign-pdf");
  check("pinning again unpins", !isPinned(off.state, "sign-pdf") && !off.full);
  let full = EMPTY_MY_TOOLS;
  for (const slug of ["merge-pdf", "split-pdf", "compress-pdf", "ocr-pdf", "sign-pdf", "edit-pdf", "jpg-to-pdf", "pdf-to-word"]) full = withPinToggled(full, slug).state;
  check(`${MAX_PINNED} pins fill the list`, full.pinned.length === MAX_PINNED, full);
  const refused = withPinToggled(full, "protect-pdf");
  check("one more is refused, and no old pin is pushed out", refused.full && refused.state === full);
  check("unpinning still works when full", !withPinToggled(full, "merge-pdf").full && withPinToggled(full, "merge-pdf").state.pinned.length === MAX_PINNED - 1);
}

// The visitor's own list: pins first, then recent ones not pinned
{
  const list = yourTools({ pinned: ["sign-pdf", "merge-pdf"], recent: ["merge-pdf", "compress-pdf", "ocr-pdf"] });
  check(
    "pins first, then recent without the pinned",
    JSON.stringify(list) ===
      JSON.stringify([
        { slug: "sign-pdf", pinned: true },
        { slug: "merge-pdf", pinned: true },
        { slug: "compress-pdf", pinned: false },
        { slug: "ocr-pdf", pinned: false },
      ]),
    list
  );
  check("a limit cuts the list", yourTools({ pinned: ["sign-pdf"], recent: ["merge-pdf", "ocr-pdf"] }, 2).length === 2);
}

// Storage
{
  const map = new Map<string, string>();
  const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
  check("writes under its key", writeMyTools({ recent: ["merge-pdf"], pinned: [] }, store) && map.has(MY_TOOLS_KEY));
  check("reads back what it wrote", parseMyTools(readMyToolsRaw(store), known).recent[0] === "merge-pdf");
  check("the key is a site key", MY_TOOLS_KEY.startsWith("pdfw-"));
  const blocked = {
    getItem: () => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
    setItem: () => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    },
  };
  check("blocked storage: reads as nothing, no throw", readMyToolsRaw(blocked) === null);
  check("blocked storage: write says no, no throw", writeMyTools({ recent: ["merge-pdf"], pinned: [] }, blocked) === false);
  check("no storage at all: write says no", writeMyTools({ recent: [], pinned: [] }, null) === false);
}

console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
