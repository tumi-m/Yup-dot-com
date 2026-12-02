// The quick tool search (Ctrl+K or ⌘K): what it offers before anything is
// typed, what typing finds, and how the keys move through it.
import { allMatchesHref, flatTools, isQuickFindShortcut, matchesBeyondList, MAX_RESULTS, moveActive, opensQuickFind, POPULAR, quickFindGroups, shortcutLabel } from "../components/quick-find.ts";
import { EMPTY_MY_TOOLS } from "../lib/my-tools.ts";
import { TOOLS, getTool } from "../lib/tools.tsx";

let pass = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra !== undefined ? `  → ${JSON.stringify(extra)}` : ""}`);
}
const slugs = (groups: ReturnType<typeof quickFindGroups>) => flatTools(groups).map((t) => t.slug);

check("every most-used tool is a real tool", POPULAR.every((s) => !!getTool(s)), POPULAR.filter((s) => !getTool(s)));

// Nothing typed
{
  const first = quickFindGroups("", TOOLS, EMPTY_MY_TOOLS);
  check("a first visit: only the most used", first.length === 1 && first[0].id === "popular" && first[0].label === "Most used", first.map((g) => g.id));
  check(`…up to ${MAX_RESULTS}`, flatTools(first).length === Math.min(MAX_RESULTS, POPULAR.length));

  const back = quickFindGroups("  ", TOOLS, { pinned: ["sign-pdf"], recent: ["compress-pdf", "ocr-pdf"] });
  check("a returning visitor: their tools first", back[0].id === "yours" && back[0].label === "Your tools", back.map((g) => g.id));
  check("…pinned before recent", JSON.stringify(back[0].tools.map((t) => t.slug)) === JSON.stringify(["sign-pdf", "compress-pdf", "ocr-pdf"]));
  const all = slugs(back);
  check("…and a tool is never listed twice", new Set(all).size === all.length, all);
  check("…the most used still follow", back[1]?.id === "popular" && back[1].tools.length >= 3, back[1]);
}

// Typing
{
  const merge = quickFindGroups("merge", TOOLS, EMPTY_MY_TOOLS);
  check("typing searches every tool", merge.length === 1 && merge[0].id === "results" && slugs(merge)[0] === "merge-pdf", slugs(merge));
  check("…the search's word order counts", slugs(quickFindGroups("pdf to word", TOOLS, EMPTY_MY_TOOLS))[0] === "pdf-to-word");
  check("…another name finds the tool", slugs(quickFindGroups("image to pdf", TOOLS, EMPTY_MY_TOOLS)).includes("jpg-to-pdf"), slugs(quickFindGroups("image to pdf", TOOLS, EMPTY_MY_TOOLS)));
  check(`…at most ${MAX_RESULTS} results`, slugs(quickFindGroups("pdf", TOOLS, EMPTY_MY_TOOLS)).length <= MAX_RESULTS);
  check("no match → no groups", quickFindGroups("zzzqqq", TOOLS, EMPTY_MY_TOOLS).length === 0);
}

// More matches than the list holds: it says how many and links to them all.
{
  const all = TOOLS.filter((t) => /pdf/i.test(t.name)).length;
  check("a search with more matches than fit says how many there are", all > MAX_RESULTS && matchesBeyondList("pdf", TOOLS) >= all, matchesBeyondList("pdf", TOOLS));
  check("…and nothing when they all fit, or nothing is typed", matchesBeyondList("merge", TOOLS) === 0 && matchesBeyondList("  ", TOOLS) === 0 && matchesBeyondList("zzzqqq", TOOLS) === 0);
  check("the link opens the tool list with the search", allMatchesHref(" pdf to ") === "/tools?q=pdf%20to");
}

// Keys
check("down moves on", moveActive("ArrowDown", 0, 5) === 1);
check("down wraps", moveActive("ArrowDown", 4, 5) === 0);
check("up wraps", moveActive("ArrowUp", 0, 5) === 4);
check("Home and End", moveActive("Home", 3, 5) === 0 && moveActive("End", 0, 5) === 4);
check("other keys do nothing", moveActive("a", 0, 5) === null && moveActive("Enter", 0, 5) === null);
check("empty list: nothing to move to", moveActive("ArrowDown", 0, 0) === null);

const key = (k: string, m: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...m,
});
check("Ctrl+K opens", isQuickFindShortcut(key("k", { ctrlKey: true })));
check("⌘K opens", isQuickFindShortcut(key("K", { metaKey: true })));
check("plain K is typing", !isQuickFindShortcut(key("k")));
check("Ctrl+Shift+K and Ctrl+Alt+K are left alone", !isQuickFindShortcut(key("k", { ctrlKey: true, shiftKey: true })) && !isQuickFindShortcut(key("k", { ctrlKey: true, altKey: true })));
// On a Mac, Ctrl+K in a text box deletes to the end of the line: only ⌘K opens the search there.
check("on a Mac ⌘K opens, Ctrl+K is left to the text box", isQuickFindShortcut(key("k", { metaKey: true }), "MacIntel") && !isQuickFindShortcut(key("k", { ctrlKey: true }), "MacIntel"));
check("on Windows and Linux Ctrl+K opens, the Windows key with K doesn't", isQuickFindShortcut(key("k", { ctrlKey: true }), "Win32") && !isQuickFindShortcut(key("k", { metaKey: true }), "Linux x86_64"));
check("the shortcut doesn't open the search over another dialog", !opensQuickFind(false, true) && opensQuickFind(false, false));
check("…but still closes it when it is the one open", opensQuickFind(true, false) && opensQuickFind(true, true));
{
  const { readFileSync } = await import("node:fs");
  const ui = readFileSync(new URL("../components/QuickFind.tsx", import.meta.url), "utf8");
  check("Enter while composing a word (IME) doesn't open a tool", /isComposing[^\n]*return;\s*if \(e\.key === "Enter"\)/.test(ui));
  check("the panel fits a short screen: its height leaves out the gap above it", ui.includes("max-h-[min(36rem,calc(100dvh-max(1rem,12vh)-1rem))]"));
}
check("the label says ⌘K on a Mac or iPhone", shortcutLabel("MacIntel") === "⌘K" && shortcutLabel("iPhone") === "⌘K");
check("…and Ctrl K elsewhere", shortcutLabel("Win32") === "Ctrl K" && shortcutLabel("Linux x86_64") === "Ctrl K");

console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
